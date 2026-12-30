# Despliegue en una VPS compartida

Para el proxy HTTPS compartido de IONOS y el traslado de partidas desde Hostinger, consulta [VPS_Proxy](VPS_Proxy/README.md) y el [procedimiento de migración](VPS_Proxy/MIGRACION.md).

Esta configuración deja libre los puertos públicos 80 y 443. La aplicación escucha únicamente en `127.0.0.1:8086`; un proxy HTTPS existente debe dirigir el subdominio a ese puerto. Cambia `NOCHEVIEJA_PORT` en `.env` si ya está ocupado.

1. Copia `.env.example` a `.env` y establece valores únicos y seguros para `JWT_SECRET`, `ADMIN_USER` y `ADMIN_PASS`. No publiques ese archivo.
   El acceso del administrador general se configura con `ADMIN_USER` y `ADMIN_PASS`. Las contraseñas de las familias y jugadores se guardan como hashes: el administrador puede cambiarlas, pero no ver las originales.
2. Ejecuta `docker compose -f docker-compose.vps.yml up -d --build`.
3. Configura el proxy existente para enviar el subdominio por HTTP a `127.0.0.1:8086`, conservar la cabecera Host y pasar `X-Forwarded-Proto`. Habilita HTTPS en el proxy. La instalación PWA requiere HTTPS salvo en localhost.
4. Comprueba `/api/health`, el acceso, la subida de archivos y el audio desde el dispositivo que se usará en la cena.

La base de datos y los archivos subidos usan volúmenes Docker separados; haz copias de seguridad de ambos. Esta configuración crea volúmenes nuevos y no migra automáticamente los datos de instalaciones anteriores. El MongoDB no se expone a la red pública y solo es accesible en la red interna de Docker.

## Pantalla de TV

1. Abre `https://nocheviejagame.vichentech.es/tv` en el navegador de la televisión. En otro servidor usa su dominio seguido de `/tv`. Con el mando pulsa **Activar sonido y pantalla completa**.
2. En el móvil del administrador de la familia, abre **Jugar → Conectar pantalla de TV**. Introduce las seis cifras que muestra la tele y pulsa **Vincular**. El código es de un solo uso y cambia cada cinco minutos mientras espera.
3. Elige **TV** o **Móvil** para el sonido. Si la televisión no admite la voz o el formato de la grabación, elige el móvil. También puedes abrir la vista de TV en un portátil conectado por HDMI.
4. Mantén **Jugar** abierto en el móvil para dirigir la partida. La tele muestra tiempos, pruebas y marcador. En el móvil usa **Finalizar prueba** cuando corresponda y **Marcar perdedores** para guardar cada resultado. También puedes cerrar una prueba sin perdedores.
5. La vinculación dura hasta 12 horas. La misma pestaña de TV puede recargarse y reintenta la conexión si se corta la red. Usa **Desvincular** al acabar o antes de cambiar de pantalla. Si se ha cerrado la pestaña, desvincula desde el móvil y usa el nuevo código.

También se puede generar un enlace privado o QR desde el móvil. Cualquier persona con el enlace puede ver esa partida mientras siga vigente.
