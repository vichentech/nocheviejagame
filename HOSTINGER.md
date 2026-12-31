# Ejemplo: instalación en una VPS

El nombre de este archivo se conserva para no romper enlaces anteriores. **Hostinger es solo un ejemplo**: NocheViejaGame puede instalarse en cualquier proveedor con una VPS Linux compatible con Docker Compose y un dominio configurado. La instalación actual está en IONOS; consulta su [estado comprobado](VPS_Proxy/ESTADO_MIGRACION.md) y la [guía principal de VPS](VPS.md). No sigas una instalación desde cero para actualizar el sitio ya existente.

## Preparar una instalación nueva

1. Accede por SSH al servidor elegido con la cuenta y la clave autorizadas por su administrador. Comprueba el sistema operativo, Docker y Compose, espacio disponible y requisitos de MongoDB 7. Conserva el acceso SSH antes de cambiar reglas de red.
2. Identifica las aplicaciones, el proxy y los puertos que ya están en uso. Elige un directorio, un nombre de proyecto Compose, volúmenes y un puerto local libres. Si la VPS ya tiene un proxy en 80/443, reutilízalo en vez de iniciar otro en esos puertos.
3. Lleva al servidor los archivos de aplicación necesarios, revisando su procedencia y contenido. Configura `.env` de forma privada a partir de `.env.example`, con un `JWT_SECRET` aleatorio y credenciales de administrador únicas. No publiques `.env`, claves privadas, copias de seguridad ni archivos subidos por jugadores.
4. Utiliza el [Compose de VPS](docker-compose.vps.yml). El gateway se publica normalmente en `127.0.0.1:8086`; configura el proxy HTTPS existente para el subdominio elegido. Un proxy en un contenedor necesita una ruta de red adecuada: su `localhost` no es el del host salvo que use la red del host. La [guía del proxy compartido](VPS_Proxy/README.md) explica el ejemplo de Caddy.
5. Si hay partidas previas, copia MongoDB y los archivos subidos juntos siguiendo la [guía de migración](VPS_Proxy/MIGRACION.md). El volumen nuevo no recupera los datos automáticamente.
6. Valida la aplicación por HTTPS desde un dispositivo externo: acceso a la familia, pruebas, audio, subidas y TV. Comprueba los registros DNS del subdominio sin alterar los de otras aplicaciones. La grabación de cámara/micrófono y la PWA requieren HTTPS fuera de `localhost`.

## Seguridad de datos y actualizaciones

Conserva copias verificadas y cifradas fuera de la VPS de MongoDB, de las subidas y de la configuración privada; ensaya la restauración en un entorno aislado. No publiques MongoDB ni elimines volúmenes al detener la aplicación. La configuración de Caddy, sus certificados y su estado también requieren un respaldo independiente; consulta [respaldo del proxy](VPS_Proxy/README.md#respaldo-y-restauración-del-proxy).

Para actualizar la instalación existente de IONOS, usa las instrucciones concretas de [VPS.md](VPS.md#actualizar-frontend-y-backend-desde-un-mismo-commit): preservan los datos y distinguen una actualización de una migración completa. Comprueba siempre que el código que vas a construir sea la versión elegida y que exista una vía de reversión.
