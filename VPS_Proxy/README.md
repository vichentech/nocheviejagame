# Proxy compartido de la VPS de IONOS

Caddy sirve HTTPS para las aplicaciones de `194.164.171.29`. Cada dominio tiene su propio archivo en `config/sites/`. NocheViejaGame usa `nocheviejagame.vichentech.es` y su gateway sigue escuchando en `127.0.0.1:8086` con el Compose de la aplicación. La red del host Linux permite que Caddy alcance ese puerto. [Red del host de Docker](https://docs.docker.com/engine/network/drivers/host/).

Si el juego está activo en Hostinger, sigue el [procedimiento de migración](MIGRACION.md) para conservar partidas, cuentas, archivos y sesiones. El procedimiento indica cuándo arrancar Caddy y cambiar el DNS.

El [estado de la migración](ESTADO_MIGRACION.md) recoge las comprobaciones realizadas y el paso pendiente para habilitar el acceso de IONOS con [acceso-ionos.sh](acceso-ionos.sh).

## Arranque en Linux

1. En IONOS, instala esta carpeta en `/vichentech/VPS_Proxy` con `vichentech` como propietario. Comprueba con `ss -lntup` que TCP 80, 443 y 2019 están libres. Si la VPS ya tiene un proxy público, identifica sus sitios antes de activar este proyecto. Permite TCP 80 y 443 en el cortafuegos de IONOS y en el del sistema, conservando el acceso SSH. Puedes permitir UDP 443 para HTTP/3. La administración de Caddy escucha en `127.0.0.1:2019`. Mantén los puertos de aplicación en loopback.
2. Desde `/vichentech/VPS_Proxy`, crea los dos volúmenes externos, valida e inicia el proxy como `vichentech`. Los nombres fijos permiten conservar los certificados y el estado de Caddy cuando se recrea el contenedor. [Volúmenes externos de Compose](https://docs.docker.com/reference/compose-file/volumes/).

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

Desde `/vichentech/VPS_Proxy`, valida y recarga la configuración sin reiniciar Caddy. Conserva una copia del archivo anterior fuera del directorio de sitios hasta comprobar el cambio. [Recarga de Caddy](https://caddyserver.com/docs/command-line#caddy-reload).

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
  cd /vichentech/VPS_Proxy
  install -d -m 0700 /vichentech/backups
  backup=$(mktemp -d /vichentech/backups/vps-proxy.XXXXXXXX)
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
