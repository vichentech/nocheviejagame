# NocheViejaGame en un VPS Ubuntu de Hostinger

Para trasladar esta instalación a `194.164.171.29` conservando los datos, sigue el [procedimiento de migración a IONOS](VPS_Proxy/MIGRACION.md). El proxy compartido de destino se configura en [VPS_Proxy](VPS_Proxy/README.md).

## Instalación realizada el 29 de diciembre de 2026

El juego ya está instalado en `srv2315898` (`191.45.20.183`) en
`/opt/nochevieja`, con Ubuntu 24.04, Docker y Compose. Se inició con la
base de datos vacía. **No repitas la instalación ni crees un segundo proxy.**

Para entrar desde PowerShell con la clave dedicada y revisar el despliegue

```powershell
ssh -i "$HOME\.ssh\nochevieja_hostinger_ed25519" -o IdentitiesOnly=yes root@191.45.20.183
```

En Ubuntu, comprueba los cuatro servicios, el proxy y la API

```bash
cd /opt/nochevieja
docker compose -f docker-compose.vps.yml ps
docker logs --tail=20 nochevieja-caddy
curl -fsS http://127.0.0.1:8086/api/health
```

Las variables de acceso son `ADMIN_USER` y `ADMIN_PASS`. La clave
`JWT_SECRET` firma los accesos del juego. Para HS256 usa al menos 32 bytes
aleatorios y evita los valores de `.env.example`. Cambiar la clave invalida
las sesiones de usuario firmadas con la anterior. Para revocar el acceso de la TV, desvincúlala desde el juego. Los cambios en el
PC no se sincronizan automáticamente. Para ver el acceso en el VPS, ejecuta
`grep '^ADMIN_' /opt/nochevieja/.env`. En el juego pulsa el escudo inferior
izquierdo de la pantalla de acceso. Para probarlo antes del cambio de DNS
usa el túnel descrito en el paso 5.

El dominio elegido es [nocheviejagame.vichentech.es](https://nocheviejagame.vichentech.es).
En [IONOS](https://www.ionos.es/ayuda/dominios/configurar-la-direccion-ip/conectar-el-dominio-con-una-direccion-ip-estatica/),
en **Dominios y SSL → vichentech.es → DNS**, el registro A de
`nocheviejagame` ya apunta a `191.45.20.183` (antes `212.227.168.95`).
No cambies los demás registros. El TTL inicial era de 3600 segundos.

El contenedor independiente `nochevieja-caddy` usa la red del host y los
volúmenes `nochevieja_caddy_data` y `nochevieja_caddy_config`. Al arrancar,
`/opt/nochevieja/iniciar-https.sh` ejecuta Caddy con
`/opt/nochevieja/Caddyfile`. Tras verificar el DNS se retiró la espera
inicial. Caddy obtuvo el certificado de Let's Encrypt y gestiona su renovación.
Si se modifica el fichero, aplica los cambios con
`docker restart nochevieja-caddy`. Para comprobar DNS y HTTPS desde Windows

```powershell
Resolve-DnsName nocheviejagame.vichentech.es -Type A
curl.exe -fsS https://nocheviejagame.vichentech.es/api/health
```

Comprueba que devuelve la nueva IP y un JSON con `"status":"ok"`. Si la IP
ya cambió y el certificado falla, consulta los registros de Caddy y revisa
los puertos TCP 80 y 443 en el cortafuegos de Hostinger.

### Si todavía aparece SCADA Web

Abre [actualizar el juego](https://nocheviejagame.vichentech.es/runtime-shell/actualizar.html)
en el perfil de navegador afectado. Luego cierra las pestañas antiguas y vuelve
a abrir la dirección habitual. Repite en cada dispositivo afectado.

La aplicación anterior servía su portada desde la caché mediante un
*service worker* registrado en el mismo dominio. La ruta `/runtime-shell/`
estaba excluida de esa regla. La página de recuperación usa esa ruta para
activar el *service worker* del juego sin borrar el almacenamiento del sitio.
Conserva `frontend/public/runtime-shell/actualizar.html` al actualizar.

## Referencia para una instalación desde cero

Esta guía instala una copia vacía en `/opt/nochevieja`. El paquete está en
`$HOME\Downloads\nochevieja-hostinger.tar.gz` en el PC de Windows. La instalación
local permanece intacta. Si ya hay partidas en otro servidor, haz la migración
antes de cambiar el DNS o empezar a utilizar la nueva copia.

## 1. Verificar el acceso

En PowerShell, copia la **clave pública Ed25519** preparada en este PC

```powershell
Set-Clipboard -Value (Get-Content -Raw "$HOME\.ssh\nochevieja_hostinger_ed25519.pub").Trim()
```

En [Hostinger, VPS → Ajustes → Claves SSH](https://www.hostinger.com/support/4792364-how-to-use-ssh-keys-at-hostinger-vps/)
pulsa **Añadir clave SSH**, sustituye el contenido del campo por la línea
completa que empieza por `ssh-ed25519` y pulsa **Guardar**. No toques las
otras claves. Hostinger ya no admite añadir claves RSA o DSA.

Esta clave es exclusiva del despliegue. El archivo sin `.pub` es privado,
está protegido mediante permisos de Windows y no tiene frase de contraseña.
Al terminar, comprueba que conservas otro acceso al VPS y retira la clave
`nochevieja-hostinger` de Hostinger si no la necesitas. No caduca sola.

En hPanel, abre el VPS y su [terminal web](https://www.hostinger.com/support/how-to-use-the-web-console-in-hostinger/).
Comprueba que la IP de la máquina es la de destino. Ejecuta en la terminal web

```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

En PowerShell, ejecuta

```powershell
ssh -i "$HOME\.ssh\nochevieja_hostinger_ed25519" -o IdentitiesOnly=yes -o HostKeyAlgorithms=ssh-ed25519 -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no root@191.45.20.183 whoami
```

Escribe `yes` solo si la huella SHA256 coincide exactamente con la de la terminal
web. El comando debe devolver `root` y cerrar la conexión. Si falla, revisa
que hayas guardado la clave en el VPS correcto.
No compartas la contraseña, la clave privada ni el contenido de `.env`.

Para abrir una sesión interactiva desde PowerShell, ejecuta

```powershell
ssh -i "$HOME\.ssh\nochevieja_hostinger_ed25519" -o IdentitiesOnly=yes root@191.45.20.183
```

## 2. Revisar Ubuntu y los servicios que ya funcionan

En la sesión SSH de Ubuntu como root, ejecuta

```bash
cat /etc/os-release
uname -m
df -h /
free -h
ss -lntp | grep -E ':(80|443|8086)\b' || true
docker --version
docker compose version
docker ps --format 'table {{.Names}}\t{{.Ports}}'
docker compose ls
docker volume ls --filter name=nochevieja
ls -ld /opt/nochevieja
```

Si existe el directorio, el proyecto Docker `nochevieja` o sus volúmenes,
identifica la instalación y haz una copia antes de seguir. Si el directorio
no existe, el error de `ls` es normal. Si 8086 está ocupado, elige otro puerto
libre y cambia el valor en el entorno, el túnel y el proxy del host.
En x86_64, `grep -m1 -w avx /proc/cpuinfo` debe mostrar una línea para
[MongoDB 7](https://www.mongodb.com/docs/v7.0/administration/production-notes/).

Si Docker y Compose funcionan, salta al paso 3. En Ubuntu limpio, sin otros
paquetes de Docker o containerd instalados, usa el
[repositorio oficial de Docker](https://docs.docker.com/engine/install/ubuntu/).
En una máquina compartida, revisa los paquetes existentes antes de instalar
otro motor o reiniciar servicios.

```bash
apt-get update
apt-get install -y ca-certificates curl openssl
install -d -m 0755 /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
. /etc/os-release
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${UBUNTU_CODENAME:-$VERSION_CODENAME} stable" > /etc/apt/sources.list.d/docker.list
apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
systemctl enable --now docker
docker compose version
```

## 3. Subir el paquete

Desde PowerShell, en una segunda ventana de Windows

```powershell
$paquete = "$HOME\Downloads\nochevieja-hostinger.tar.gz"
Get-FileHash $paquete -Algorithm SHA256
scp -i "$HOME\.ssh\nochevieja_hostinger_ed25519" -o IdentitiesOnly=yes $paquete root@191.45.20.183:/root/nochevieja-hostinger.tar.gz
```

En Ubuntu, comprueba que la suma coincide con la del PC antes de extraer

```bash
sha256sum /root/nochevieja-hostinger.tar.gz
tar -tzf /root/nochevieja-hostinger.tar.gz
```

Usa solo el paquete de despliegue. El repositorio incluye claves privadas,
datos de MongoDB y archivos de jugadores. No copies el proyecto completo
ni uses `git archive` sobre todo el árbol. Si una clave privada llegó a un
repositorio compartido, sustituye la clave y reemite el certificado afectado.

## 4. Configurar y arrancar

En Ubuntu, para una **primera instalación**, ejecuta el bloque completo.
Se detiene si ya existe el directorio para evitar sobrescribir la configuración.

```bash
(
  set -eu
  umask 077
  command -v openssl >/dev/null
  mkdir /opt/nochevieja
  cd /opt/nochevieja
  tar --no-same-owner -xzf /root/nochevieja-hostinger.tar.gz
  jwt=$(openssl rand -hex 48)
  pass=$(openssl rand -hex 20)
  printf '%s\n' PORT=5000 NODE_ENV=production NOCHEVIEJA_PORT=8086 \
    "JWT_SECRET=$jwt" ADMIN_USER=administrador "ADMIN_PASS=$pass" > .env
  chmod 600 .env
  docker compose -f docker-compose.vps.yml config --quiet
  docker compose -f docker-compose.vps.yml up -d --build
)
```

El Compose de VPS configura `MONGO_URI` internamente. El puerto del backend
debe seguir en 5000. El fichero `docker-compose.yml` de desarrollo publica
otros puertos y `docker-compose.vps-proxy.yml` presupone la red de otro servidor.
Usa siempre `-f docker-compose.vps.yml` en esta instalación.

En tu terminal privada, recupera el acceso del juego y guárdalo en tu gestor
de contraseñas con `grep '^ADMIN_' /opt/nochevieja/.env`. No lo envíes al chat.

## 5. Probar sin cambiar el DNS

En Ubuntu, espera unos segundos y ejecuta

```bash
cd /opt/nochevieja
docker compose -f docker-compose.vps.yml ps
docker compose -f docker-compose.vps.yml logs --tail=40 backend
docker compose -f docker-compose.vps.yml exec -T mongo mongosh --quiet --eval 'db.adminCommand({ping:1}).ok'
curl -fsS http://127.0.0.1:8086/api/health
curl -fsSI http://127.0.0.1:8086/
```

Busca cuatro servicios en marcha, `MongoDB connected`, un `1` para el ping y
`"status":"ok"` en la API. La ruta de salud por sí sola no comprueba MongoDB.
Si falla, consulta `docker compose -f docker-compose.vps.yml logs --tail=80`.

Desde otra ventana de PowerShell, abre un túnel y déjalo conectado

```powershell
ssh -i "$HOME\.ssh\nochevieja_hostinger_ed25519" -o IdentitiesOnly=yes -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18086:127.0.0.1:8086 root@191.45.20.183
```

Abre <http://localhost:18086> en el PC. El puerto local 8086 ya lo usa la
instalación de desarrollo. Pulsa el escudo inferior izquierdo para el acceso
general. Prueba una familia, una partida y una subida. Cierra el túnel con
Ctrl+C. No abras 8086, 5000 ni 27017 en el cortafuegos.

## 6. Publicar con HTTPS cuando hayas validado la copia

En la comprobación inicial, `nocheviejagame.vichentech.es` resolvía a
`212.227.168.95`. El otro fichero de Nginx menciona un dominio acabado en
`.net`. Confirma el nombre que quieres usar y quién depende del destino
anterior. Guarda los registros DNS anteriores para poder volver atrás.

1. Si quieres conservar partidas, migra la base y los archivos juntos antes
   de cambiar el DNS. Mantén el origen sin escrituras durante la copia final.
2. En la zona DNS que gestiona el dominio, crea o actualiza el registro A del
   subdominio elegido a `191.45.20.183`. Revisa CNAME y AAAA anteriores. Un
   AAAA debe apuntar a la IPv6 del mismo VPS si se usa IPv6.
3. En los cortafuegos de Hostinger y Ubuntu permite TCP 80 y 443 conservando
   el acceso SSH. No actives un cortafuegos sin haber permitido antes SSH.
4. Comprueba el destino con `Resolve-DnsName juego.ejemplo.com` en PowerShell,
   sustituyendo el ejemplo por el dominio real. Si usas un CDN con proxy,
   comprueba también el origen en su panel.

### Si ya existe un proxy en 80 o 443

Reutilízalo y habilita su certificado HTTPS para ese nombre. Si es Nginx
instalado en Ubuntu, incluye este bloque dentro del `server` HTTPS del
subdominio. No edites los sitios de otras aplicaciones.

```nginx
client_max_body_size 50m;
location / {
    proxy_pass http://127.0.0.1:8086;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
```

Valida con `nginx -t && systemctl reload nginx`. Si el proxy corre dentro
de Docker, `127.0.0.1` pertenece al propio contenedor. Conecta solo el
servicio `gateway` a la red del proxy con un alias único y configura el
destino como `http://nochevieja-gateway:80` si usas ese alias. Comprueba el
nombre real de la red antes de adaptar el ejemplo `docker-compose.vps-proxy.yml`.

### Si los puertos 80 y 443 están libres y no hay proxy

Puedes usar [Caddy con HTTPS automático](https://caddyserver.com/docs/automatic-https/).
En Ubuntu, reemplaza `juego.ejemplo.com` por el nombre elegido. Esta opción
usa la red del host Linux para llegar al puerto local 8086. El volumen
conserva los certificados al recrear el contenedor.

```bash
cd /opt/nochevieja
cat > Caddyfile <<'EOF'
juego.ejemplo.com {
    reverse_proxy 127.0.0.1:8086
}
EOF
docker run -d --name nochevieja-caddy --restart unless-stopped \
  --network host -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -v nochevieja_caddy_data:/data -v nochevieja_caddy_config:/config caddy:2-alpine
docker logs --tail=40 nochevieja-caddy
curl -fsS https://juego.ejemplo.com/api/health
```

Prueba desde un móvil con datos móviles. Comprueba el inicio de sesión, el
micrófono, la subida de un archivo, el sonido y el enlace de TV. El registro
de familias es público y quien tenga la URL de un archivo subido puede
descargarlo. Si el juego es privado, limita el acceso en el proxy antes de
compartirlo. Para revertir una publicación, restaura el DNS anterior y
detén únicamente el nuevo proxy o retira el sitio nuevo del proxy compartido.

## 7. Copias de seguridad

Antes de actualizar, en Ubuntu, detén temporalmente las escrituras. Este
bloque detiene solo el backend durante la copia y vuelve a arrancarlo al
salir. Usa una sesión privada porque el respaldo incluye secretos.

```bash
(
  set -eu
  cd /opt/nochevieja
  umask 077
  destino="/root/nochevieja-$(date +%Y%m%d-%H%M%S)"
  mkdir "$destino"
  cp .env "$destino/"
  docker compose -f docker-compose.vps.yml stop backend
  trap 'docker compose -f docker-compose.vps.yml start backend' EXIT
  docker compose -f docker-compose.vps.yml exec -T mongo \
    mongodump --db nochevieja --archive --gzip > "$destino/mongo.gz"
  docker compose -f docker-compose.vps.yml cp backend:/app/uploads "$destino/uploads"
  test -s "$destino/mongo.gz"
  echo "$destino"
)
```

Guarda una copia cifrada fuera del VPS y prueba la restauración en un entorno
aislado. Evita `docker compose down -v`, que elimina los volúmenes del proyecto.
Para una actualización conserva el directorio, el nombre del proyecto y
`.env`. Tras sustituir los archivos de aplicación, ejecuta
`docker compose -f docker-compose.vps.yml up -d --build` y
`docker compose -f docker-compose.vps.yml restart gateway` para que Nginx
resuelva de nuevo las direcciones de los contenedores. Repite el paso 5.

## Diferencias del paquete preparado

Solo contiene el Compose de VPS, `nginx/vps.conf` y los ficheros de construcción
y código de ambos servicios. Excluye certificados, credenciales, base de datos,
copias, subidas, dependencias locales y compilaciones previas.

En la copia de despliegue, el backend usa [Node.js 22](https://nodejs.org/en/about/previous-releases)
porque la versión 18 está fuera de soporte. Se actualizaron los dos archivos
de bloqueo de npm y Multer a 2.5.0. El repositorio original conserva sus
versiones. No regeneres el paquete desde el repositorio sin revisar esas
diferencias.

El análisis de npm sigue marcando dos entradas críticas, `mongodb` y
`mongoose`, por [el mismo aviso sobre DNS SRV](https://github.com/advisories/GHSA-qmhq-mh7j-xr7c).
Esta configuración usa `mongodb://mongo:27017/nochevieja` sin SRV. La
actualización propuesta cambia Mongoose de 7 a 9 y requiere probar la
compatibilidad de la aplicación. No se ha aplicado de forma forzada.

## Pantalla de TV

1. Abre `https://nocheviejagame.vichentech.es/tv` en el navegador de la televisión. En otro servidor usa su dominio seguido de `/tv`. Con el mando pulsa **Activar sonido y pantalla completa**.
2. En el móvil del administrador de la familia, abre **Jugar → Conectar pantalla de TV**. Introduce las seis cifras que muestra la tele y pulsa **Vincular**. El código es de un solo uso y cambia cada cinco minutos mientras espera.
3. Elige **TV** o **Móvil** para el sonido. Si la televisión no admite la voz o el formato de la grabación, elige el móvil. También puedes abrir la vista de TV en un portátil conectado por HDMI.
4. Mantén **Jugar** abierto en el móvil para dirigir la partida. La tele muestra tiempos, pruebas y marcador. En el móvil usa **Finalizar prueba** cuando corresponda y **Marcar perdedores** para guardar cada resultado. También puedes cerrar una prueba sin perdedores.
5. La vinculación dura hasta 12 horas. La misma pestaña de TV puede recargarse y reintenta la conexión si se corta la red. Usa **Desvincular** al acabar o antes de cambiar de pantalla. Si se ha cerrado la pestaña, desvincula desde el móvil y usa el nuevo código.

También se puede generar un enlace privado o QR desde el móvil. Cualquier persona con el enlace puede ver esa partida mientras siga vigente.
