# Migrar NocheViejaGame a otra VPS

Este procedimiento es una referencia para un traslado **futuro** entre proveedores o servidores. Sirve con cualquier VPS compatible; Hostinger es solo un ejemplo de proveedor. El servicio actual ya está en IONOS, como refleja el [estado comprobado](ESTADO_MIGRACION.md). Para actualizar el código, utiliza [VPS.md](../VPS.md#actualizar-frontend-y-backend-desde-un-mismo-commit); no hagas una migración ni restaures la base para una actualización normal.

## Qué hay que conservar

- Un volcado consistente de MongoDB `nochevieja`, incluidas partidas, usuarios, pruebas e índices.
- El contenido completo de `/app/uploads`: audios, vídeos, imágenes, documentos y conversiones de audio. Los datos de MongoDB contienen referencias a esos archivos; la base por sí sola no los recupera.
- El archivo `.env`, los archivos Compose efectivos, la configuración del gateway y las imágenes o el código de la versión desplegada. Gestiona `.env`, las credenciales y las claves de forma privada fuera de Git. Mantener el `JWT_SECRET` conserva las sesiones firmadas; cambiarlo las invalida.
- La configuración, los certificados y el estado del proxy si también se traslada. Consulta el [respaldo del proxy](README.md#respaldo-y-restauración-del-proxy).

Guarda respaldos cifrados fuera de ambas VPS y verifica su restauración en un entorno aislado antes de cambiar tráfico. Nunca sustituyas volúmenes o datos existentes sin identificar su contenido y tener una copia recuperable.

## 1. Preparar e inventariar

Identifica el origen, el destino, el dominio y sus registros DNS actuales, la versión y los nombres reales de las imágenes, el proyecto y los archivos Compose, los volúmenes y otros servicios que compartan la máquina. Comprueba capacidad, Docker y compatibilidad de MongoDB en el destino. Reserva un directorio, un nombre de proyecto, volúmenes y puertos separados para la prueba; no arranques otro proxy en los puertos públicos ocupados.

La instalación actual se revisa desde `/vichentech/nochevieja` con `docker compose -p nochevieja -f docker-compose.vps.yml -f compose.imagenes.yaml ps`. Después de la primera actualización coordinada, utiliza `compose.release.yaml` como segundo archivo. Comprueba de nuevo los nombres antes de ejecutar nada: pueden cambiar con el tiempo. Si el proxy corre en un contenedor, elige una red compartida o la red del host apropiada; `localhost` dentro del proxy no siempre es el host.

## 2. Capturar una copia consistente

Acuerda una ventana de mantenimiento. Detén el backend y cualquier otro escritor de esa aplicación; deja MongoDB disponible para `mongodump`. Conserva un solo origen escribible. En la instalación actual, los siguientes comandos generan una copia privada; solo debes ejecutarlos cuando hayas confirmado la interrupción y la ruta de respaldo:

```bash
(
  set -eu
  cd /vichentech/nochevieja
  umask 077
  backup=$(mktemp -d "${TMPDIR:-/tmp}/nochevieja-respaldo.XXXXXXXX")
  selector=compose.imagenes.yaml
  if [ -f compose.release.yaml ]; then selector=compose.release.yaml; fi
  app() { docker compose -p nochevieja -f docker-compose.vps.yml -f "$selector" "$@"; }
  app stop backend
  complete=0
  trap 'if [ "$complete" -eq 0 ]; then app start backend; fi' EXIT
  app exec -T mongo mongodump --db nochevieja --archive --gzip > "$backup/mongo.archive.gz"
  app cp backend:/app/uploads "$backup/uploads"
  cp .env "$backup/env.privado"
  chmod 600 "$backup/env.privado"
  cp -p docker-compose.vps.yml "$backup/"
  cp -p "$selector" "$backup/selector-anterior.yaml"
  mkdir "$backup/nginx"
  cp -p nginx/vps.conf "$backup/nginx/"
  test -s "$backup/mongo.archive.gz"
  tar -czf "$backup/uploads.tar.gz" -C "$backup" uploads
  (cd "$backup" && sha256sum mongo.archive.gz uploads.tar.gz > SHA256SUMS)
  complete=1
  printf 'Respaldo privado: %s\n' "$backup"
)
```

El directorio creado puede ser temporal: transfiere una copia cifrada a almacenamiento seguro externo y verifica las sumas. Los archivos contienen datos personales y credenciales; limita sus permisos y acceso. Si falla un comando después de detener el backend, el bloque intenta volver a arrancarlo; comprueba el estado antes de continuar. Si termina correctamente, el backend permanece detenido para mantener una copia coherente. Si no se procede al corte, reanúdalo con `docker compose -p nochevieja -f docker-compose.vps.yml -f SELECTOR_ACTUAL start backend`, sustituyendo `SELECTOR_ACTUAL` por el selector utilizado. Mientras preparas el corte, evita aceptar escrituras simultáneas en origen y destino. Guarda por separado el código o las imágenes desplegadas; el bloque anterior no las incluye.

## 3. Restaurar en un entorno aislado

Prepara una base y un volumen de subidas **vacíos y separados**, con una versión de MongoDB compatible. Restaura allí el volcado y el contenido de `uploads`, sin `--drop` sobre una base existente. Configura la aplicación de prueba con su propio proyecto y puerto, conserva el `.env` de forma privada y no apuntes el dominio público a ella todavía.

Compara familias, usuarios, pruebas, audios e índices con el origen y verifica sumas y rutas de los archivos. Prueba inicio de sesión, acceso de administrador, reproducción y una partida. La respuesta de `/api/health` sola no valida los datos ni los archivos. Mantén intactas las copias del origen y prueba también la recuperación de la configuración del proxy si se va a trasladar.

## 4. Corte y posible reversión

Cuando el destino y su respaldo estén validados y se haya autorizado el corte, vuelve a capturar cualquier cambio producido desde la prueba con las escrituras detenidas. Confirma cuál es la única instancia que podrá escribir; configura el proxy del subdominio, verifica HTTPS y modifica solo los registros DNS correspondientes. Guarda los valores DNS anteriores y contempla su TTL.

Conserva el origen y sus respaldos durante la ventana de reversión acordada. Si el destino ya ha aceptado cambios, pausarlo y trasladar una copia actualizada es necesario antes de volver a activar el origen; no mantengas dos bases aceptando escrituras independientes. No retires contenedores, volúmenes, proxies ni certificados compartidos sin identificar exactamente sus dependencias y contar con autorización para esa retirada.
