# Guardar y recuperar NocheViejaGame 2026

Antes de reinstalar Ubuntu, guarda dos copias del ZIP fuera de la VPS, apunta la contraseña en tu gestor de contraseñas y prueba la restauración de una de esas copias. Si algún paso falla, conserva la VPS.

## 1. Preparar la copia desde Windows

La instalación documentada el 31 de diciembre de 2026 estaba en IONOS, en `/vichentech/nochevieja`, con el proyecto Docker Compose `nochevieja`. Confirma la IP en el panel del proveedor. Usa tu cuenta SSH habitual con acceso a Docker y permisos de lectura de la aplicación. Si usas otra cuenta, cambia `root`. Si tu conexión requiere una clave específica, usa tu alias SSH o añade `-i RUTA_DE_LA_CLAVE` a ssh y scp.

En PowerShell, copia solo las tres herramientas a una carpeta privada nueva. No subas el proyecto local ni su `.env`.

```powershell
Set-Location D:\IA\NocheViejaGame2026\deployment
$vps = 'root@194.164.171.29'
$kit = ssh $vps 'mktemp -d nochevieja-kit.XXXXXXXX'
if ($LASTEXITCODE -ne 0 -or $kit -notmatch '^nochevieja-kit\.[A-Za-z0-9]{8}$') { throw 'Revisa la conexión SSH' }
scp .\backup-fin-de-ano.sh .\restaurar-fin-de-ano.sh .\GUIA-BACKUP.md "${vps}:$kit/"
if ($LASTEXITCODE -ne 0) { throw 'No se han copiado los tres archivos' }
ssh -t $vps "cd $kit && sed -i 's/\r$//' *.sh && bash backup-fin-de-ano.sh plan"
```

El plan no detiene el juego. Revisa las cuatro imágenes, los volúmenes y el espacio disponible. Si falta 7-Zip, instala en la VPS el paquete disponible para tu versión de Ubuntu y repite el plan. Por ejemplo, como administrador, ejecuta `apt update` y `apt install 7zip` o usa `apt install p7zip-full` si tu distribución ofrece ese paquete. No continúes con errores.

## 2. Cerrar el juego y crear el ZIP

Hazlo una vez que hayan terminado las partidas y las subidas. No actualices la aplicación ni modifiques MongoDB mientras dure el proceso. El script presupone que el único escritor es el backend. En la misma sesión de PowerShell ejecuta lo siguiente.

```powershell
ssh -t $vps "cd $kit && bash backup-fin-de-ano.sh crear"
```

El script detiene el backend y mantiene MongoDB en marcha. Usa una contraseña larga, única y no vacía cuando 7-Zip la pida. Te la volverá a pedir para probar el archivo. Mantén abierta la terminal. Al finalizar correctamente, el backend queda parado para que el estado guardado no cambie. El script intenta arrancarlo si falla. Ante una desconexión, comprueba los contenedores y repite la copia si hubo escrituras. Para reabrir el juego, en la VPS ejecuta lo siguiente.

```bash
cd /vichentech/nochevieja
selector=compose.imagenes.yaml
if [ -f compose.release.yaml ]; then selector=compose.release.yaml; fi
docker compose -p nochevieja -f docker-compose.vps.yml -f "$selector" start backend
```

## 3. Descargar y verificar fuera del servidor

En la misma sesión de PowerShell, introduce la carpeta mostrada al final del paso anterior, por ejemplo `/root/nochevieja-backup.ABC12345`. Usa un disco privado con espacio suficiente. La carpeta de destino queda fuera del repositorio.

```powershell
$origen = Read-Host 'Ruta de la carpeta remota, sin el nombre del ZIP'
$destino = Join-Path $HOME ("NocheVieja-2026-" + (Get-Date -Format yyyyMMdd-HHmmss))
New-Item -ItemType Directory -Path $destino -ErrorAction Stop | Out-Null
scp "${vps}:$origen/nochevieja.zip" "${vps}:$origen/nochevieja.zip.sha256" "$destino"
if ($LASTEXITCODE -ne 0) { throw 'Descarga incompleta' }
Set-Location $destino
$esperado = ((Get-Content .\nochevieja.zip.sha256 -Raw) -split '\s+')[0]
if ((Get-FileHash .\nochevieja.zip -Algorithm SHA256).Hash -ne $esperado) { throw 'El ZIP no coincide con el de la VPS' }
Write-Host "SHA-256 correcto en $destino"
& "$env:ProgramFiles\7-Zip\7z.exe" t .\nochevieja.zip
if ($LASTEXITCODE -ne 0) { throw 'Revisa la contraseña y la integridad del ZIP' }
```

Si tienes 7-Zip en otra ruta, usa su opción **Probar** sobre el ZIP descargado. Guarda también el archivo `.sha256` junto a cada copia y verifica la segunda copia. Evita subir el contenido extraído a Git o a una carpeta pública. El ZIP contiene datos personales y credenciales. Los nombres de los ficheros del ZIP son visibles.

## 4. Ensayar la recuperación antes de borrar la VPS

Usa una máquina virtual Ubuntu independiente, de la misma arquitectura que la VPS, con Docker Engine local, Compose v2 o posterior, curl, Bash, GNU tar y 7-Zip. Comprueba que Docker apunta a esa máquina y que el puerto local 8086 está libre. No ejecutes la prueba sobre producción. Copia allí los dos archivos descargados del PC y abre una terminal en su carpeta.

```bash
(
  set -eu
  umask 077
  sha256sum -c nochevieja.zip.sha256
  dir=$(mktemp -d "$HOME/nochevieja-prueba.XXXXXXXX")
  echo "Directorio privado $dir"
  z=$(command -v 7zz || command -v 7z)
  "$z" x nochevieja.zip -o"$dir"
  cd "$dir"
  sha256sum -c SHA256SUMS
  bash restaurar-fin-de-ano.sh restaurar
)
```

El script carga las imágenes locales y crea un proyecto independiente con volúmenes nuevos. Restaura los archivos y los compara con el TAR. Restaura MongoDB antes de arrancar la aplicación y compara el número de documentos e índices por colección. Si falla, revisa la causa y usa una extracción nueva. No borra proyectos anteriores. El directorio privado contiene credenciales en claro.

Abre `http://127.0.0.1:8086/` en la máquina de prueba. Si usas una máquina remota, abre un túnel desde el PC con `ssh -N -L 18086:127.0.0.1:8086 USUARIO@MAQUINA_DE_PRUEBA` y visita `http://localhost:18086/`. Usa una ventana privada para evitar la caché de la aplicación. Comprueba el acceso de administrador y de una familia, una partida conocida, sus pruebas, una foto o vídeo y la reproducción de audio. Revisa que los recuentos en `conteos.json` sean plausibles. Prueba los archivos que más te importe conservar.

Antes de reinstalar, revisa además `docker compose ls -a`, `docker ps -a`, `docker volume ls` y los demás servicios y directorios de la VPS. Este ZIP cubre el juego. Si necesitas el resto de sitios, certificados o volúmenes del Caddy compartido, haz un respaldo independiente siguiendo la sección de respaldo de `VPS_Proxy/README.md` del repositorio. También puedes conservar una instantánea del proveedor si sobrevive a la reinstalación.

## 5. Volver a desplegar

Repite el paso 4 en un Ubuntu limpio con los archivos originales. Conserva el directorio de recuperación en una ubicación privada permanente. Para gestionar los servicios, entra en `recuperacion/` y usa `docker compose -f recuperado.yaml ps`, `stop` o `start`. Si tu entorno define `COMPOSE_PROJECT_NAME`, utiliza también `-p` con el nombre que imprimió el script. Revisa actualizaciones de seguridad antes de abrir el servicio a Internet.

El ZIP incluye el volcado de la base `nochevieja`, las subidas, la carpeta de la aplicación con su configuración, las cuatro imágenes, los recuentos, las sumas y las instrucciones. Las imágenes conservan el software de los contenedores. Los cambios manuales en sus capas de escritura fuera de los volúmenes y los datos exclusivos de los navegadores quedan fuera. Guarda también tu repositorio de desarrollo si quieres modificar el código el próximo año.

Revisa `sitio.caddy` si está en el ZIP. Para recuperar el dominio original con Caddy en la red del host, incorpora el siguiente sitio a tu configuración y revisa el DNS y HTTPS. No sobrescribas otros sitios existentes.

```caddyfile
nocheviejagame.vichentech.es {
    reverse_proxy 127.0.0.1:8086
}
```

Prueba el dominio, el micrófono, la cámara y la pantalla de TV antes del evento. Conserva intacto el ZIP original.
