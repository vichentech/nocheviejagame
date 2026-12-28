# Despliegue en una VPS compartida

Esta configuración deja libre los puertos públicos 80 y 443. La aplicación escucha únicamente en `127.0.0.1:8086`; un proxy HTTPS existente debe dirigir el subdominio a ese puerto. Cambia `NOCHEVIEJA_PORT` en `.env` si ya está ocupado.

1. Copia `.env.example` a `.env` y establece valores únicos y seguros para `JWT_SECRET`, `ADMIN_USER` y `ADMIN_PASS`. No publiques ese archivo.
   El acceso del administrador general se configura con `ADMIN_USER` y `ADMIN_PASS`. Las contraseñas de las familias y jugadores se guardan como hashes: el administrador puede cambiarlas, pero no ver las originales.
2. Ejecuta `docker compose -f docker-compose.vps.yml up -d --build`.
3. Configura el proxy existente para enviar el subdominio por HTTP a `127.0.0.1:8086`, conservar la cabecera Host y pasar `X-Forwarded-Proto`. Habilita HTTPS en el proxy. La instalación PWA requiere HTTPS salvo en localhost.
4. Comprueba `/api/health`, el acceso, la subida de archivos y el audio desde el dispositivo que se usará en la cena.

La base de datos y los archivos subidos usan volúmenes Docker separados; haz copias de seguridad de ambos. Esta configuración crea volúmenes nuevos y no migra automáticamente los datos de instalaciones anteriores. El MongoDB no se expone a la red pública y solo es accesible en la red interna de Docker.

## Pantalla de TV

El administrador familiar puede generar un enlace desde la pantalla de juego. Ábrelo en el navegador de la TV o utiliza el código QR en otro dispositivo conectado a la pantalla. El enlace permite ver la partida durante 12 horas: compártelo solo con las personas que deban verla. La voz y los sonidos se reproducen en el dispositivo del anfitrión; la TV muestra la información visual y se actualiza cada dos segundos. Si la conexión se interrumpe, la pantalla conserva la última información recibida hasta reconectar.
