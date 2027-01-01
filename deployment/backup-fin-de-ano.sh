#!/usr/bin/env bash
set -euo pipefail
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }
mode=${1:-plan}
if [[ $# -gt 1 || ( $mode != plan && $mode != crear ) ]]; then
  printf 'Uso: bash backup-fin-de-ano.sh [plan|crear]\n' >&2
  exit 2
fi

for tool in docker tar gzip sha256sum df du python3 flock; do
  command -v "$tool" >/dev/null || fail "Falta $tool en la VPS."
done
if command -v 7zz >/dev/null; then
  zip=7zz
elif command -v 7z >/dev/null; then
  zip=7z
else
  fail 'Falta 7zz o 7z. Instala el paquete 7zip o p7zip-full disponible en Ubuntu.'
fi

app_dir=$(cd -P -- "${NOCHEVIEJA_APP_DIR:-/vichentech/nochevieja}" && pwd) || fail 'No se encontró el directorio de la aplicación.'
home_dir=$(cd -P -- "$HOME" && pwd) || fail 'No se puede acceder a HOME.'
script_dir=$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ "$mode" == crear ]]; then
  [[ -t 0 && -t 1 ]] || fail 'Ejecuta crear desde una terminal interactiva para introducir la contraseña del ZIP.'
  exec 9<"$app_dir"
  flock -n 9 || fail 'Ya hay otro respaldo de esta aplicación en curso.'
fi
case "$home_dir/" in "$app_dir/"*) fail 'HOME debe quedar fuera del directorio de la aplicación.';; esac
[[ -w "$home_dir" ]] || fail 'HOME no admite escritura.'
for file in .env docker-compose.vps.yml nginx/vps.conf; do
  [[ -f "$app_dir/$file" && -r "$app_dir/$file" && ! -L "$app_dir/$file" ]] || fail "$file debe ser un archivo local legible."
done
for file in restaurar-fin-de-ano.sh GUIA-BACKUP.md; do
  [[ -f "$script_dir/$file" && -r "$script_dir/$file" ]] || fail "Falta $file junto a este script."
done
selector=compose.release.yaml
[[ -f "$app_dir/$selector" ]] || selector=compose.imagenes.yaml
[[ -f "$app_dir/$selector" && ! -L "$app_dir/$selector" ]] || fail 'No se encontró un selector de imágenes local.'
compose() {
  docker compose --project-directory "$app_dir" -p nochevieja \
    -f "$app_dir/docker-compose.vps.yml" -f "$app_dir/$selector" "$@"
}

mounts=$(compose config --format json | python3 -c '
import json, sys
config = json.load(sys.stdin)
for service, target in [("backend", "/app/uploads"), ("mongo", "/data/db")]:
    sources = [m["source"] for m in config["services"][service]["volumes"]
               if m["type"] == "volume" and m["target"] == target]
    if len(sources) != 1:
        sys.exit(f"Montaje no válido en {service}:{target}")
    print(config["volumes"][sources[0]]["name"])
')
mapfile -t volumes <<< "$mounts"
services=(backend frontend mongo gateway)
declare -A containers images
image_bytes=0
printf 'Aplicación %s · proyecto nochevieja · selector %s\n' "$app_dir" "$selector"
for service in "${services[@]}"; do
  container=$(compose ps -q "$service")
  [[ "$container" =~ ^[0-9a-f]{12,64}$ ]] || fail "Debe haber un contenedor activo de $service."
  [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]] || fail "$service no está activo."
  containers[$service]=$container
  image=$(docker inspect --format '{{.Image}}' "$container")
  [[ "$image" =~ ^sha256:[0-9a-f]{64}$ ]] || fail "No se pudo identificar la imagen exacta de $service."
  images[$service]=$image
  size=$(docker image inspect --format '{{.Size}}' "$image")
  [[ "$size" =~ ^[0-9]+$ ]] || fail "No se pudo medir la imagen de $service."
  image_bytes=$((image_bytes + size))
  printf '%s %s\n' "$service" "$image"
done
uploads=$(docker inspect --format '{{range .Mounts}}{{if and (eq .Destination "/app/uploads") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "${containers[backend]}")
database=$(docker inspect --format '{{range .Mounts}}{{if and (eq .Destination "/data/db") (eq .Type "volume")}}{{.Name}}{{end}}{{end}}' "${containers[mongo]}")
gateway=$(docker inspect --format '{{range .Mounts}}{{if and (eq .Destination "/etc/nginx/conf.d/default.conf") (eq .Type "bind") (not .RW)}}{{.Source}}{{end}}{{end}}' "${containers[gateway]}")
[[ -n "$uploads" && "$uploads" == "${volumes[0]}" && -n "$database" && "$database" == "${volumes[1]}" ]] || fail 'Los volúmenes activos no coinciden con el Compose.'
[[ "$gateway" == "$app_dir/nginx/vps.conf" ]] || fail 'El montaje de configuración del gateway no coincide con la ruta esperada.'
printf 'Montajes verificados · subidas %s · MongoDB %s · gateway %s\n' "$uploads" "$database" "$gateway"

docker exec "${containers[backend]}" node -e 'process.exit(process.env.MONGO_URI === "mongodb://mongo:27017/nochevieja" ? 0 : 1)' || fail 'El backend no usa la base de datos MongoDB prevista.'
docker exec "${containers[mongo]}" sh -c 'command -v mongodump >/dev/null && command -v mongosh >/dev/null' || fail 'Faltan mongodump o mongosh en el contenedor de MongoDB.'
app_size=$(du -sk -- "$app_dir")
uploads_size=$(docker exec -u 0 "${containers[backend]}" du -sk /app/uploads)
database_size=$(docker exec -u 0 "${containers[mongo]}" du -sk /data/db)
for size in "$app_size" "$uploads_size" "$database_size"; do
  [[ "${size%%[[:space:]]*}" =~ ^[0-9]+$ ]] || fail 'No se pudo estimar el tamaño de los datos.'
done
required=$((2 * ((image_bytes + 1023) / 1024 + ${app_size%%[[:space:]]*} + ${uploads_size%%[[:space:]]*} + ${database_size%%[[:space:]]*}) + 524288))
available=$(df -k --output=avail -- "$home_dir" | tail -n 1)
read -r available <<< "$available"
[[ "$available" =~ ^[0-9]+$ ]] || fail 'No se pudo medir el espacio libre.'
printf 'Espacio disponible en %s · %s MiB · mínimo estimado %s MiB\n' "$home_dir" "$((available / 1024))" "$(((required + 1023) / 1024))"
(( available >= required )) || fail 'Espacio insuficiente para el ZIP y sus archivos temporales.'
if [[ "$mode" == plan ]]; then
  printf 'Plan correcto. El modo crear detiene el backend y lo deja parado si la copia termina correctamente.\n'
  exit 0
fi
backup=$(mktemp -d "$home_dir/nochevieja-backup.XXXXXXXX")
stage="$backup/temporal"
restart_backend=0
completed=0
cleanup() {
  local status=$?
  trap - EXIT HUP INT TERM
  set +e
  if (( restart_backend )); then
    printf 'La copia se interrumpió. Intentando reactivar el backend.\n' >&2
    docker start "${containers[backend]}" >/dev/null || printf 'No se pudo reactivar el backend (%s). Revisa Docker.\n' "${containers[backend]}" >&2
  fi
  rm -rf -- "$stage" || printf 'No se pudo eliminar la carpeta temporal privada %s.\n' "$stage" >&2
  if (( ! completed )); then
    rm -f -- "$backup/nochevieja.zip" "$backup/nochevieja.zip.sha256"
    rmdir -- "$backup"
  fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM
mkdir -- "$stage"

files=(mongo.archive.gz uploads.tar.gz app.tar.gz imagenes.tar imagenes.txt conteos.json restaurar-fin-de-ano.sh GUIA-BACKUP.md)
cp -- "$script_dir/restaurar-fin-de-ano.sh" "$script_dir/GUIA-BACKUP.md" "$stage/"
for service in "${services[@]}"; do
  printf '%s %s\n' "$service" "${images[$service]}"
done > "$stage/imagenes.txt"

printf 'Deteniendo el backend para fijar el estado de MongoDB y las subidas.\n'
restart_backend=1
docker stop "${containers[backend]}" >/dev/null
docker exec "${containers[mongo]}" mongodump --db nochevieja --archive --gzip > "$stage/mongo.archive.gz"
docker exec "${containers[mongo]}" mongosh --quiet nochevieja --eval 'print(JSON.stringify(db.getCollectionNames().sort().map(n=>[n,db.getCollection(n).countDocuments({}),db.getCollection(n).getIndexes().length])))' > "$stage/conteos.json"
docker run --rm --pull never --network none --user 0:0 \
  --mount "type=volume,source=$uploads,target=/app/uploads,readonly" \
  --entrypoint tar "${images[backend]}" -czf - -C /app/uploads . > "$stage/uploads.tar.gz"
tar -czf "$stage/app.tar.gz" -C "$app_dir" .
docker image save "${images[backend]}" "${images[frontend]}" "${images[mongo]}" "${images[gateway]}" > "$stage/imagenes.tar"

if caddy=$(docker ps -q --filter label=com.docker.compose.project=vps-proxy --filter label=com.docker.compose.service=caddy) &&
    [[ "$caddy" =~ ^[0-9a-f]{12,64}$ ]] &&
    docker cp "$caddy:/etc/caddy/sites/nocheviejagame.caddy" "$stage/sitio.caddy" 2>/dev/null &&
    [[ -s "$stage/sitio.caddy" && ! -L "$stage/sitio.caddy" ]]; then
  files+=(sitio.caddy)
else
  printf 'No se localizó el fichero de sitio del juego en el Caddy compartido.\n'
fi

(
  cd -- "$stage"
  gzip -t mongo.archive.gz
  python3 -c 'import json, sys
rows = json.load(sys.stdin)
if not isinstance(rows, list) or not any(count > 0 for _, count, _ in rows):
    sys.exit("MongoDB no contiene los documentos esperados de la aplicación.")' < conteos.json
  tar -tzf uploads.tar.gz >/dev/null
  tar -tzf app.tar.gz >/dev/null
  tar -tf imagenes.tar >/dev/null
  sha256sum -- "${files[@]}" > SHA256SUMS
  sha256sum -c SHA256SUMS
  printf 'Introduce la contraseña del respaldo cuando la solicite 7-Zip.\n'
  "$zip" a -tzip -mem=AES256 -mx=1 -p nochevieja.zip "${files[@]}" SHA256SUMS
  "$zip" l -slt nochevieja.zip | python3 -c 'import sys
methods = [line.partition(" = ")[2] for line in sys.stdin if line.startswith("Method = ")]
if len(methods) != int(sys.argv[1]) or not all("AES-256" in method for method in methods):
    sys.exit("El ZIP no cifra todos los archivos con AES-256.")' "$((${#files[@]} + 1))"
  if "$zip" t -p nochevieja.zip GUIA-BACKUP.md </dev/null >/dev/null 2>&1; then
    fail 'El ZIP admite una contraseña vacía. Repite la copia con una contraseña no vacía.'
  fi
  printf 'Vuelve a introducir la contraseña para probar el ZIP.\n'
  "$zip" t nochevieja.zip
  sha256sum nochevieja.zip > nochevieja.zip.sha256
  sha256sum -c nochevieja.zip.sha256
)
mv -- "$stage/nochevieja.zip" "$stage/nochevieja.zip.sha256" "$backup/"
rm -rf -- "$stage"
completed=1 restart_backend=0
printf 'Copia cifrada y verificada. El backend sigue parado.\n%s\n%s\n' "$backup/nochevieja.zip" "$backup/nochevieja.zip.sha256"
