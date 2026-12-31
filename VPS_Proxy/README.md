# Proxy HTTPS compartido

Caddy puede servir HTTPS para varias aplicaciones en cualquier proveedor de VPS. La instalación comprobada actualmente está en IONOS y usa `nocheviejagame.vichentech.es`; su gateway escucha en `127.0.0.1:8086`. La configuración de este directorio usa la red del host Linux para que Caddy pueda alcanzar ese puerto. Cada dominio tiene su propio archivo en `config/sites/`. [Red del host de Docker](https://docs.docker.com/engine/network/drivers/host/).

Para trasladar el juego a otra VPS en el futuro, consulta el [procedimiento de migración](MIGRACION.md). Hostinger es solo un ejemplo de proveedor; una actualización de la instalación existente no requiere migrar datos.

El [estado del despliegue](ESTADO_MIGRACION.md) recoge las comprobaciones realizadas de la instalación actual. Antes de cambiar el proxy compartido, identifica todos los sitios que dependen de él.

## Arranque en una nueva instalación Linux

Estos pasos son para un proxy nuevo; la instalación actual ya tiene Caddy activo. En una VPS compartida, inspecciona el proxy existente y conserva sus sitios; no arranques otro proxy que compita por los mismos puertos.

1. En el servidor elegido, instala esta carpeta en un directorio apropiado y asigna los permisos a la cuenta administradora. Comprueba con `ss -lntup` que TCP 80, 443 y 2019 están libres antes de crear un proxy nuevo. Permite TCP 80 y 443 en los cortafuegos que correspondan, conservando el acceso SSH. Puedes permitir UDP 443 para HTTP/3. La administración de Caddy escucha en `127.0.0.1:2019`. Mantén los puertos de aplicación en loopback.
2. Desde el directorio que contiene `compose.yaml`, crea los dos volúmenes externos, valida e inicia el proxy. Los nombres fijos permiten conservar los certificados y el estado de Caddy cuando se recrea el contenedor. Antes de usar nombres ya existentes, identifica su contenido y verifica que pertenezcan al proxy adecuado. [Volúmenes externos de Compose](https://docs.docker.com/reference/compose-file/volumes/).

   ```bash
   docker volume create vps_proxy_caddy_data
   docker volume create vps_proxy_caddy_config
   docker compose config --quiet
   docker compose run --rm --no-deps caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
   docker compose up -d
   docker compose ps
   docker compose logs --tail=80 caddy
   ```

3. Para un sitio nuevo, publica el registro A, comprueba los registros AAAA y prueba el acceso desde fuera de la VPS. Caddy obtiene y renueva los certificados y redirige HTTP a HTTPS. [HTTPS automático de Caddy](https://caddyserver.com/docs/automatic-https/).

   ```bash
   curl -fsSI http://nocheviejagame.vichentech.es/
   curl -fsS https://nocheviejagame.vichentech.es/api/health
   ```

## Añadir o editar un sitio

Copia `sitio.caddy.example` a `config/sites/tu-app.caddy`. Cambia el dominio y asigna a la aplicación un puerto local libre, publicado como `127.0.0.1:PUERTO`. Comprueba que responde por ese puerto desde la VPS. El puerto de cada aplicación debe ser distinto y su Docker Compose vive en su propio directorio. Mantén los ejemplos y copias fuera de `config/sites/*.caddy`. [Importaciones de Caddy](https://caddyserver.com/docs/caddyfile/directives/import).

Configura en la aplicación o en su gateway el límite de subida que necesite. El gateway de NocheViejaGame tiene un límite de cuerpo de 50 MiB y la aplicación aplica sus propios límites a cada tipo de archivo. El proxy compartido deja pasar el `Host` y añade `X-Forwarded-Proto` al reenviar a los gateways HTTP. [Proxy inverso de Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

Desde el directorio del proyecto del proxy, valida y recarga la configuración sin reiniciar Caddy. Conserva una copia del archivo anterior fuera del directorio de sitios hasta comprobar el cambio. [Recarga de Caddy](https://caddyserver.com/docs/command-line#caddy-reload).

```bash
docker compose exec -T caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile &&
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile
docker compose logs --tail=40 caddy
```

## Respaldo y restauración del proxy

Guarda `compose.yaml`, `config/` y los dos volúmenes. El volumen `vps_proxy_caddy_data` contiene las claves privadas de TLS y el estado de ACME. Cifra el respaldo antes de almacenarlo fuera de la VPS y restringe su acceso. Haz la copia cuando Caddy termine cualquier emisión o renovación en curso.

```bash
(
  set -eu
  umask 077
  # Ejecuta desde el directorio que contiene compose.yaml y config/.
  backup=$(mktemp -d "${TMPDIR:-/tmp}/vps-proxy.XXXXXXXX")
  tar -czf "$backup/proxy.tgz" compose.yaml config
  for volume in vps_proxy_caddy_data vps_proxy_caddy_config; do
    docker volume inspect "$volume" >/dev/null
    docker run --rm --network none \
      --mount "type=volume,source=$volume,target=/backup,readonly" \
      --entrypoint tar caddy:2.11.9-alpine -czf - -C /backup . > "$backup/$volume.tgz"
  done
  (cd "$backup" && sha256sum ./*.tgz > SHA256SUMS)
  printf '%s\n' "$backup"
)
```

Para recuperar el proxy en otro servidor, verifica `sha256sum -c SHA256SUMS` desde el directorio de la copia. Extrae `proxy.tgz` en un directorio vacío y crea los dos volúmenes allí. Antes de arrancar Caddy, extrae cada archivo de volumen en el volumen correspondiente con el siguiente bloque. Si hay un proxy activo, prepara la restauración en otro servidor o usa volúmenes nuevos con otros nombres y ajusta `compose.yaml` para la prueba. El comando de restauración exige un volumen vacío y no borra archivos existentes.

```bash
(
  set -eu
  # Ejecuta desde el directorio con las copias ya verificadas.
  for volume in vps_proxy_caddy_data vps_proxy_caddy_config; do
    docker volume inspect "$volume" >/dev/null
    docker run --rm -i --network none \
      --mount "type=volume,source=$volume,target=/backup" \
      --entrypoint sh caddy:2.11.9-alpine \
      -ec 'test -z "$(ls -A /backup)"; tar -xzf - -C /backup' < "$volume.tgz"
  done
)
```

Valida la configuración antes de arrancar el proxy recuperado. Después prueba HTTPS y el acceso a cada aplicación.
