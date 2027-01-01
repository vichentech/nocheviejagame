#!/usr/bin/env bash
# Ejecutar únicamente en un Docker local de prueba o en una máquina nueva.
set -Eeuo pipefail
umask 077
die() { echo "ERROR. $*" >&2; exit 1; }
[[ $# == 1 && $1 == restaurar ]] || die 'Uso: bash restaurar-fin-de-ano.sh restaurar'
cd -- "$(dirname -- "$0")"
for cmd in docker tar sha256sum curl cmp; do command -v "$cmd" >/dev/null || die "Falta $cmd"; done
sha256sum -c SHA256SUMS
docker compose version
docker info >/dev/null
[[ ! -e recuperacion && ! -L recuperacion ]] || die 'Ya existe recuperacion. Usa una extracción nueva.'
mkdir recuperacion
tar -xzf app.tar.gz -C recuperacion
[[ -s recuperacion/.env && -s recuperacion/nginx/vps.conf ]] || die 'Faltan .env o nginx/vps.conf.'

# Proyecto nuevo, con los cuatro IDs guardados y sin descargas ni compilaciones.
project="nvrec-$(cut -c1-12 /proc/sys/kernel/random/uuid)"
echo "Proyecto de recuperación: $project en $PWD/recuperacion"
declare -A ids=()
while read -r service id extra; do
  [[ $service =~ ^(frontend|backend|gateway|mongo)$ && $id =~ ^sha256:[0-9a-f]{64}$ && -z $extra ]] || die 'Inventario no válido.'
  [[ -z ${ids[$service]:-} ]] || die 'Servicio repetido.'
  ids[$service]=$id
done < imagenes.txt
[[ ${#ids[@]} == 4 ]] || die 'Faltan imágenes.'
docker image load -i imagenes.tar
for service in frontend backend gateway mongo; do
  docker image tag "${ids[$service]}" "$project/$service:guardada"
done

# Topología de docker-compose.vps.yml. Solo el gateway escucha en el host.
cd recuperacion
[[ ! -e recuperado.yaml && ! -L recuperado.yaml ]] || die 'Ya existe recuperado.yaml.'
cat > recuperado.yaml <<EOF
name: $project
services:
  mongo:
    image: $project/mongo:guardada
    restart: unless-stopped
    volumes: ["datos:/data/db"]
    networks: [privada]
  backend:
    image: $project/backend:guardada
    restart: unless-stopped
    env_file: .env
    environment:
      MONGO_URI: mongodb://mongo:27017/nochevieja
    depends_on: [mongo]
    volumes:
      - type: volume
        source: subidas
        target: /app/uploads
        volume:
          nocopy: true
    networks: [privada]
  frontend:
    image: $project/frontend:guardada
    restart: unless-stopped
    networks: [privada]
  gateway:
    image: $project/gateway:guardada
    restart: unless-stopped
    depends_on: [frontend, backend]
    ports: ["127.0.0.1:8086:80"]
    volumes: ["./nginx/vps.conf:/etc/nginx/conf.d/default.conf:ro"]
    networks: [privada, local]
volumes:
  datos: {}
  subidas: {}
networks:
  privada:
    internal: true
  local: {}
EOF
app() { docker compose -p "$project" -f recuperado.yaml "$@"; }
app config --quiet
existing=$(docker volume ls -q --filter "name=^${project}_")
[[ -z $existing ]] || die 'Ya existen volúmenes para ese proyecto.'
app create --pull never --no-build
uploads() {
  docker run --rm -i --network none --mount "type=volume,source=${project}_subidas,target=/archivos" \
    --entrypoint sh "$project/mongo:guardada" -ec "$1"
}
# La expansión se hace en el contenedor auxiliar.
# shellcheck disable=SC2016
uploads 'cd /archivos && test -z "$(ls -A)" && tar --same-permissions -xzf -' < ../uploads.tar.gz
uploads 'cd /archivos && tar --compare -zf -' < ../uploads.tar.gz
app start mongo
mongo() { app exec -T mongo "$@"; }
for _ in {1..60}; do
  if mongo mongosh --quiet nochevieja --eval 'db.runCommand({ping:1}).ok' >/dev/null 2>&1; then break; fi
  sleep 1
done
mongo mongosh --quiet nochevieja --eval 'if (db.getCollectionNames().length) quit(1)' || die 'Mongo no responde o la base ya contiene datos.'
mongo mongorestore --stopOnError --archive --gzip --nsInclude='nochevieja.*' < ../mongo.archive.gz
mongo mongosh --quiet nochevieja --eval 'print(JSON.stringify(db.getCollectionNames().sort().map(n=>[n,db.getCollection(n).countDocuments({}),db.getCollection(n).getIndexes().length])))' > ../conteos-restaurados.json
cmp ../conteos.json ../conteos-restaurados.json || die 'Difieren las colecciones, documentos o índices. Revisa ambos JSON.'
app start backend frontend gateway
curl -fsS --retry 12 --retry-delay 2 --retry-connrefused http://127.0.0.1:8086/api/health
curl -fsS http://127.0.0.1:8086/ >/dev/null
printf '\nVerificados los recuentos y archivos. Prueba el juego en http://127.0.0.1:8086/\n'
printf 'Para detener esta copia desde %s ejecuta docker compose -p %s -f recuperado.yaml stop\n' "$PWD" "$project"
