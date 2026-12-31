# Despliegue en una VPS compartida

La aplicación puede instalarse en cualquier proveedor de VPS compatible con Docker Compose. Hostinger es solo un ejemplo; también pueden utilizarse IONOS u otros proveedores. La instalación actual está en IONOS; su inventario y comprobaciones se recogen en [Estado del despliegue](VPS_Proxy/ESTADO_MIGRACION.md).

Una **actualización** modifica la versión de una instalación existente y conserva sus datos. Una **migración** copia la aplicación y sus datos a otra instalación o servidor. Para esta última utiliza el [procedimiento de migración](VPS_Proxy/MIGRACION.md); no es necesario migrar para actualizar la instancia que ya funciona.

## Instalación actual

En la comprobación del 31 de diciembre de 2026, el juego estaba en `/vichentech/nochevieja`, con proyecto Compose `nochevieja`, usando `docker-compose.vps.yml` y el archivo adicional del servidor `compose.imagenes.yaml`. El proxy compartido Caddy atiende el subdominio [nocheviejagame.vichentech.es](https://nocheviejagame.vichentech.es) y reenvía al gateway del juego. Consulta [VPS_Proxy](VPS_Proxy/README.md) antes de modificar el proxy compartido.

Para revisar esa instalación por SSH, desde su directorio y sin mostrar secretos:

```bash
cd /vichentech/nochevieja
selector=compose.imagenes.yaml
if [ -f compose.release.yaml ]; then selector=compose.release.yaml; fi
docker compose -p nochevieja -f docker-compose.vps.yml -f "$selector" ps
docker compose -p nochevieja -f docker-compose.vps.yml -f "$selector" logs --tail=80 backend gateway
curl -fsS http://127.0.0.1:8086/api/health
```

`/api/health` comprueba la respuesta del backend, no la integridad de MongoDB ni la reproducción multimedia. Antes de actualizar, identifica el código y las imágenes que se desplegarán y haz copias verificadas de MongoDB, de las subidas y de la configuración privada. El archivo `compose.imagenes.yaml` selecciona imágenes: no presupongas que reconstruir solo el Compose base actualiza la instancia en uso. Mantén el nombre del proyecto, los volúmenes y los dos archivos Compose necesarios para la versión desplegada.

### Actualizar frontend y backend desde un mismo commit

La actualización es **manual**; no hay publicación automática. La VPS no necesita Git. Revisa primero los cambios locales, crea el commit que quieras publicar y comprueba que incluya `deployment/`, los Dockerfile y ambos archivos `package-lock.json`. El paquete se genera solo a partir de ese commit: no incluye cambios sin confirmar. Ambas imágenes se etiquetan con su mismo SHA de commit; esto identifica la versión de código, aunque las imágenes base y dependencias externas pueden variar entre construcciones.

El repositorio contiene actualmente archivos ya rastreados en `backend/uploads`, un respaldo de Mongo y `nginx/certs/privkey.pem`. Las reglas nuevas de `.gitignore` no los eliminan del historial ni dejan de rastrearlos. El empaquetador utiliza una lista positiva de rutas y **no los incorpora al paquete**. No reescribas el historial ni borres esos archivos sin autorización; comprueba si la clave corresponde a un certificado activo y, si procede, revócala y sustitúyela.

En PowerShell, desde la raíz del repositorio en tu PC, crea una carpeta vacía y empaqueta el commit revisado:

```powershell
$salida = Join-Path $env:TEMP ('nochevieja-paquete-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $salida | Out-Null
powershell -NoProfile -ExecutionPolicy Bypass -File .\deployment\package-release.ps1 -Revision HEAD -OutputDirectory $salida
```

Anota el **commit**, la ruta del `.tar` y su **SHA-256** que muestra el comando. Copia ese `.tar` a la carpeta privada del usuario SSH de la VPS mediante `scp`. No envíes `.env`, `backend/uploads`, certificados ni respaldos junto al paquete. En el servidor, comprueba que `sha256sum` coincide antes de extraer o ejecutar nada.

En la VPS, sustituye los valores de ejemplo por la ruta del paquete y el SHA-256 anotado. La revisión inicial no cambia la aplicación:

```bash
paquete=/ruta/privada/nochevieja-COMMIT.tar
sha256=SHA256_DEL_PAQUETE
printf '%s  %s\n' "$sha256" "$paquete" | sha256sum -c - &&
  actualizador=$(mktemp "${TMPDIR:-/tmp}/nochevieja-actualizar.XXXXXXXX") &&
  tar -xOf "$paquete" deployment/apply-release.sh > "$actualizador" &&
  bash "$actualizador" plan "$paquete" "$sha256"
```

Revisa el commit, imágenes activas, volúmenes y rutas diferentes que muestra el plan. La comparación señala diferencias de archivos del paquete, incluidos posibles finales de línea; no demuestra que esas fuentes sean las que produjeron las imágenes activas. Detente ante cambios que no comprendas. Si todo es correcto y aceptas una interrupción breve, copia el token mostrado y ejecuta:

```bash
token=TOKEN_DEL_PLAN
bash "$actualizador" apply "$paquete" "$sha256" "$token"
```

El aplicador vuelve a comprobar el estado, construye o reutiliza dos imágenes etiquetadas con el commit y verifica que Compose mantenga los volúmenes de Mongo y subidas. Antes de recrear servicios, etiqueta las imágenes anteriores, detiene brevemente el backend y guarda un respaldo privado de MongoDB, subidas, `.env` y configuración en una carpeta `~/nochevieja-actualizacion.*` cuya ruta muestra al terminar. Actualiza solo frontend y backend con `-p nochevieja`, conserva las imágenes y contenedores de Mongo y gateway y recarga nginx del gateway; no modifica Caddy. Si falla durante la activación, intenta recuperar automáticamente las imágenes anteriores y comunica el resultado. Una repetición del mismo commit activo no vuelve a recrear los servicios.

Tras una actualización correcta, usa `docker-compose.vps.yml` **junto con `compose.release.yaml`**, generado por el aplicador; no uses el antiguo `compose.imagenes.yaml` para administrar el release nuevo. Comprueba la página HTTPS, `/api/health`, el acceso a la familia, una prueba y la TV. La prueba de salud no demuestra que Mongo ni todos los archivos multimedia funcionen. Copia el respaldo cifrado fuera de la VPS y verifica la restauración en un entorno aislado. No ejecutes `docker compose down -v`.

Si necesitas volver a las imágenes anteriores después de una actualización correcta, usa el `rollback.yaml` guardado en la carpeta de respaldo como selector con el mismo `-p nochevieja`, recrea **solo** frontend y backend con `up -d --no-deps --no-build`, recarga nginx del gateway y verifica el servicio; después conserva el selector de reversión como `compose.release.yaml`. Esto no restaura automáticamente la base de datos: si hubo cambios de esquema o nuevas partidas, analiza su compatibilidad y conserva una copia reciente antes de cualquier restauración de datos.

## Nueva instalación

1. Identifica el proxy HTTPS existente, los servicios y volúmenes del servidor. Reserva un nombre de proyecto y un puerto local libres; no reutilices una base de datos ni sobrescribas una instalación sin comprobar su contenido.
2. Prepara `.env` de forma privada a partir de `.env.example`. Configura valores únicos para `JWT_SECRET`, `ADMIN_USER` y `ADMIN_PASS`; no publiques el archivo. Las contraseñas de jugadores y familias se guardan como hashes: se pueden restablecer, no consultar en texto.
3. Usa `docker-compose.vps.yml` con el nombre de proyecto elegido. Publica el gateway solo en loopback, normalmente `127.0.0.1:8086`; modifica `NOCHEVIEJA_PORT` si ese puerto está ocupado. La base MongoDB permanece en la red interna y no se publica al exterior.
4. Configura únicamente el sitio de este subdominio en el proxy existente. Si el proxy corre en un contenedor, `127.0.0.1` es ese contenedor, no el host: elige una red compartida o la red del host según su configuración. `docker-compose.vps-proxy.yml` es un ejemplo de integración con una red Docker externa y debe adaptarse al nombre real de esa red; no es necesario para la configuración Caddy actual en red del host.
5. Habilita HTTPS y comprueba la página, la API, el acceso, las subidas y el audio. La PWA y la grabación de cámara/micrófono requieren HTTPS, salvo en `localhost`.

Los volúmenes de MongoDB y de archivos subidos son distintos; ambos forman parte de las copias de seguridad. Una instalación nueva no recupera automáticamente las familias anteriores. No uses `docker compose down -v` para detener el juego: elimina volúmenes del proyecto.

## Pantalla de TV

1. Abre `https://nocheviejagame.vichentech.es/tv` en la televisión, o la ruta `/tv` del dominio de otra instalación. Pulsa **Activar sonido y pantalla completa**.
2. En el móvil del administrador familiar, abre **Jugar → Conectar pantalla de TV** e introduce el código que muestra la tele. El código es de un solo uso y se renueva mientras espera.
3. Elige **TV** o **Móvil** para el sonido y mantén abierta la pantalla **Jugar** en el móvil para dirigir la partida. Si la TV no admite la voz o el formato de la grabación, usa el sonido del móvil o un ordenador conectado por HDMI.
4. Desvincula la pantalla al terminar. También se puede generar un enlace privado o QR; quien lo tenga podrá ver la partida mientras siga vigente.
