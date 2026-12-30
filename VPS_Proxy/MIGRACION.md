# Migrar NocheViejaGame de Hostinger a IONOS

El origen es `191.45.20.183` y el destino es `194.164.171.29`. La aplicación vive en `/opt/nochevieja` en Hostinger y en `/vichentech/nochevieja` en IONOS. El usuario `vichentech` administra la aplicación y el proxy compartido desde `/vichentech`. El dominio es `nocheviejagame.vichentech.es` y el gateway escucha en `127.0.0.1:8086`.

## Preparar el destino y capturar la versión desplegada

Verifica el acceso SSH, espacio libre, CPU compatible con MongoDB 7 y Docker Compose en IONOS. Antes de ejecutar la limpieza autorizada de IONOS, inventaría los servicios, contenedores, proyectos Compose, volúmenes y directorios. Comprueba qué usa cada recurso y verifica la ruta absoluta de cualquier directorio antes de quitarlo. Si quedan datos de uso incierto, respáldalos y prepara volúmenes nuevos para el traslado. Comprueba que queden libres los puertos de la [guía del proxy](README.md), el proyecto `nochevieja` y sus volúmenes de destino.

En IONOS DNS, guarda los valores de los registros A y AAAA actuales. El TTL anterior era de 3600 segundos. Si reduces el TTL, deja transcurrir el TTL anterior antes del corte. El titular del dominio hará el cambio cuando se haya validado el servicio en IONOS.

La copia que corre en Hostinger tiene diferencias con el repositorio. Antes de pausar el juego, guarda en Hostinger todo `/opt/nochevieja`, incluido el código desplegado, `.env`, la configuración y los scripts, junto con las imágenes exactas de los contenedores en ejecución. Arranca en IONOS con esas imágenes. Transfiere los archivos por SSH, conserva `.env` con permiso `0600` y mantén privado el directorio de respaldo.

```bash
set -euo pipefail
umask 077
cd /opt/nochevieja
app() { docker compose -p nochevieja -f docker-compose.vps.yml "$@"; }
backup=$(mktemp -d /root/nochevieja-migracion.XXXXXXXX)
tar -czf "$backup/deploy.tgz" -C /opt/nochevieja .

for service in mongo backend frontend gateway; do
  container=$(app ps -q "$service")
  image=$(docker inspect --format '{{.Image}}' "$container")
  docker image tag "$image" "nochevieja-migracion/$service:origen"
  printf '%s %s\n' "$service" "$image" >> "$backup/image-ids.txt"
done

docker image save -o "$backup/images.tar" \
  nochevieja-migracion/mongo:origen nochevieja-migracion/backend:origen \
  nochevieja-migracion/frontend:origen nochevieja-migracion/gateway:origen
printf '%s\n' "$backup"
```

Puedes transferir y cargar `images.tar` en IONOS antes del corte para acortar la pausa. Comprueba su suma SHA-256 en ambos extremos. Prepara también una copia privada de `nochevieja_caddy_data` con el método de la [guía de respaldo](README.md), cambiando el nombre del volumen de origen. Restaura ese archivo de datos en el volumen vacío `vps_proxy_caddy_data` de IONOS con el método de la misma guía. Conserva el nombre nuevo del volumen y usa la configuración de IONOS. Esto permite validar el certificado vigente por IP en el destino mientras el DNS siga apuntando a Hostinger. Mantén preparado el proxy de IONOS y arráncalo después de verificar la aplicación restaurada.

## Pausar y copiar los datos

En Hostinger, usa la misma sesión de captura. Si la reabres, vuelve a definir `app` y `backup` con el directorio que imprimió el paso anterior. Detén el backend y cualquier otro escritor. Deja MongoDB activo para el volcado y conserva el backend detenido después de la copia.

```bash
uploads_volume=$(docker inspect --format \
  '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' \
  "$(app ps -q backend)")
docker volume inspect "$uploads_volume" >/dev/null
app stop backend

app exec -T mongo mongodump --db nochevieja --archive --gzip > "$backup/mongo.gz"
test -s "$backup/mongo.gz"

cat > "$backup/inventario-mongo.js" <<'EOF'
const database = db.getSiblingDB('nochevieja');
const collections = database.getCollectionNames().sort().map(name => {
    const collection = database.getCollection(name);
    return {
        name,
        count: collection.countDocuments({}),
        indexes: collection.getIndexes().sort((a, b) => a.name.localeCompare(b.name))
    };
});
print(EJSON.stringify(collections));
EOF
app exec -T mongo mongosh --quiet --norc --file /dev/stdin \
  < "$backup/inventario-mongo.js" > "$backup/mongo-inventory.json"

docker run --rm --network none \
  --mount "type=volume,source=$uploads_volume,target=/uploads,readonly" \
  --entrypoint tar nochevieja-migracion/gateway:origen \
  -czf - -C /uploads . > "$backup/uploads.tgz"
docker run --rm --network none \
  --mount "type=volume,source=$uploads_volume,target=/uploads,readonly" \
  --entrypoint sh nochevieja-migracion/gateway:origen \
  -ec 'cd /uploads; set -o pipefail; find . -type f -print0 | sort -z | xargs -0 -r sha256sum' \
  > "$backup/uploads.sha256"

(cd "$backup" && sha256sum deploy.tgz \
  images.tar image-ids.txt mongo.gz inventario-mongo.js mongo-inventory.json \
  uploads.tgz uploads.sha256 > SHA256SUMS)
```

Transfiere el respaldo por SSH. Si ya transferiste `images.tar`, usa esa misma copia al verificar `SHA256SUMS` en IONOS. Conserva el respaldo y los volúmenes de Hostinger hasta completar la verificación y el periodo de reversión.

## Restaurar y verificar en IONOS

En IONOS, abre una sesión Bash como `vichentech` y entra en el directorio privado que contiene el respaldo. El siguiente bloque exige que `/vichentech/nochevieja` sea nuevo. Si preparaste ese directorio en el paso anterior, comprueba su contenido y adapta únicamente la creación del directorio.

```bash
set -euo pipefail
umask 077
backup=$PWD
sha256sum -c SHA256SUMS
docker image load -i images.tar
while read -r service image; do
  test "$(docker image inspect --format '{{.Id}}' "nochevieja-migracion/$service:origen")" = "$image"
done < image-ids.txt

mkdir /vichentech/nochevieja
tar -xzf "$backup/deploy.tgz" -C /vichentech/nochevieja
chmod 600 /vichentech/nochevieja/.env
cd /vichentech/nochevieja
cat > compose.imagenes.yaml <<'EOF'
services:
  mongo:
    image: nochevieja-migracion/mongo:origen
  backend:
    image: nochevieja-migracion/backend:origen
  frontend:
    image: nochevieja-migracion/frontend:origen
  gateway:
    image: nochevieja-migracion/gateway:origen
EOF
app() { docker compose -p nochevieja -f docker-compose.vps.yml -f compose.imagenes.yaml "$@"; }
app config --quiet
app up -d --no-build --pull never mongo
app create --no-build --pull never backend
```

Espera a que `app exec -T mongo mongosh --quiet --eval 'db.adminCommand({ping:1}).ok'` devuelva `1`. A continuación verifica que la base está vacía y restaura el mismo espacio de nombres. El modo `--stopOnError` detiene la restauración ante errores de inserción. Si falla, conserva la evidencia, investiga y repite en volúmenes de destino nuevos. [Restauración de MongoDB](https://www.mongodb.com/docs/database-tools/mongorestore/).

```bash
test "$(app exec -T mongo mongosh --quiet --eval 'db.getSiblingDB("nochevieja").getCollectionNames().length')" = 0
app exec -T mongo mongorestore --archive --gzip --nsInclude='nochevieja.*' \
  --stopOnError < "$backup/mongo.gz"
app exec -T mongo mongosh --quiet --norc --file /dev/stdin \
  < "$backup/inventario-mongo.js" | diff -u "$backup/mongo-inventory.json" -

uploads_volume=$(docker inspect --format \
  '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' \
  "$(app ps -aq backend)")
docker volume inspect "$uploads_volume" >/dev/null
docker run --rm -i --network none \
  --mount "type=volume,source=$uploads_volume,target=/uploads" \
  --entrypoint sh nochevieja-migracion/gateway:origen \
  -ec 'test -z "$(ls -A /uploads)"; tar -xzf - -C /uploads' < "$backup/uploads.tgz"
docker run --rm --network none \
  --mount "type=volume,source=$uploads_volume,target=/uploads,readonly" \
  --entrypoint sh nochevieja-migracion/gateway:origen \
  -ec 'cd /uploads; set -o pipefail; find . -type f -print0 | sort -z | xargs -0 -r sha256sum' \
  | diff -u "$backup/uploads.sha256" -

app up -d --no-build --pull never
app ps
curl -fsS http://127.0.0.1:8086/api/health
curl -fsSI http://127.0.0.1:8086/
```

Comprueba que los recuentos por colección, los índices y las sumas de los archivos coinciden. Verifica los cuatro servicios, la conexión del backend a MongoDB, el acceso de administrador y familia con las credenciales existentes, una partida guardada y la reproducción de audio. Puedes abrir el juego con un túnel SSH a `127.0.0.1:8086` en IONOS o comprobarlo sobre HTTPS por IP en el siguiente paso. Usa siempre ambos archivos Compose para arrancar esta versión y conserva el respaldo original de imágenes para futuras recreaciones.

## Cambiar el tráfico sin reabrir el origen

Arranca Caddy en IONOS siguiendo su [guía](README.md). Desde un equipo externo, verifica `/api/health` en la IP nueva con el nombre TLS real. Este comando valida el certificado aunque el DNS todavía apunte a Hostinger.

```bash
curl -fsS --resolve nocheviejagame.vichentech.es:443:194.164.171.29 \
  https://nocheviejagame.vichentech.es/api/health
```

Guarda el Caddyfile original de Hostinger fuera del archivo montado. Durante el periodo de caché DNS, cambia el sitio existente de Hostinger para que reenvíe a IONOS por HTTPS. La IP fija evita un bucle mientras ambos servidores resuelvan el mismo dominio. El `Host` dirige la petición al sitio correcto y `tls_server_name` hace que Caddy verifique el certificado presentado por IONOS para ese nombre. [Cabeceras y TLS de upstream en Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

```caddyfile
{
	admin off
}

nocheviejagame.vichentech.es {
	reverse_proxy https://194.164.171.29 {
		header_up Host nocheviejagame.vichentech.es
		transport http {
			tls_server_name nocheviejagame.vichentech.es
		}
	}
}
```

Guarda el bloque como `/root/nochevieja-relay.Caddyfile` en Hostinger. Valida la copia temporal antes de escribir en el archivo montado. El Caddy de Hostinger tiene `admin off`, así que aplica el cambio reiniciando solo ese contenedor. Comprueba HTTPS también forzando `191.45.20.183` con `curl --resolve`.

```bash
docker cp /root/nochevieja-relay.Caddyfile nochevieja-caddy:/tmp/relay.Caddyfile
docker exec nochevieja-caddy caddy validate --config /tmp/relay.Caddyfile --adapter caddyfile &&
  cat /root/nochevieja-relay.Caddyfile > /opt/nochevieja/Caddyfile &&
  docker restart nochevieja-caddy
```

Cambia únicamente el registro A de `nocheviejagame` a `194.164.171.29` en IONOS. Si existe un AAAA, actualízalo a la IPv6 verificada del mismo destino o retíralo si el destino carece de IPv6 pública para el sitio. Confirma los registros desde resolutores externos y prueba HTTPS sin `--resolve`. Mantén el proxy de Hostinger mientras puedan quedar cachés del destino anterior, como mínimo durante el TTL previo de 3600 segundos tras el cambio. Ambos accesos deben llegar a la misma aplicación en IONOS. [Registros de IP en IONOS](https://www.ionos.es/ayuda/dominios/configurar-la-direccion-ip/conectar-el-dominio-con-una-direccion-ip-estatica/).

## Volver atrás o retirar Hostinger

Si el destino falla antes de admitir escrituras, deja su backend detenido, recupera el Caddyfile original de Hostinger, vuelve a activar el backend de origen, comprueba el servicio y restaura los registros DNS previos si cambiaron. Si quedan clientes con la IP de IONOS en caché, un relay temporal desde IONOS hacia el Hostinger ya restaurado puede mantener su acceso. Evita configurar relays en ambas direcciones al mismo tiempo.

Si IONOS ya aceptó nuevas partidas, cuentas o subidas, pausa allí las escrituras y traslada una copia actualizada de MongoDB y uploads de vuelta a un destino limpio antes de reactivar Hostinger. Haz la misma comparación de recuentos, índices y sumas y conserva los dos respaldos. Mantén siempre un solo backend autorizado a escribir.

Tras verificar acceso, datos y funcionamiento desde el DNS público, confirma que terminó la ventana de reversión y que tienes una copia cifrada fuera de ambos VPS con restauración comprobada. Entonces retira de Hostinger el relay, la aplicación y sus volúmenes exclusivos, tras identificar cada recurso y verificar qué otros servicios siguen usando la máquina. Conserva el respaldo para recuperar los datos si fuera necesario.
