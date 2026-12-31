# Estado del despliegue

## Comprobación del 31 de diciembre de 2026

La instalación actual de NocheViejaGame está en la VPS de **IONOS**, en `194.164.171.29`. El dominio `nocheviejagame.vichentech.es` resolvía a esa dirección al hacer la comprobación.

- Directorio de la aplicación: `/vichentech/nochevieja`.
- Proyecto Compose: `nochevieja`, con `docker-compose.vps.yml` y el archivo adicional del servidor `compose.imagenes.yaml`.
- Servicios frontend, backend, MongoDB y gateway: activos en la comprobación.
- Proxy compartido Caddy (`vps-proxy`): activo en la comprobación.
- API: `/api/health` respondió correctamente.
- La imagen frontend seleccionada en ese momento era `nochevieja-migracion/frontend:origen`. El archivo de imágenes solo selecciona las imágenes; el Compose base define el contexto de construcción `./frontend`.

Estas comprobaciones son una instantánea del servicio y del DNS, no una prueba de todas las partidas, archivos o funciones en cada dispositivo. No implican que cambios posteriores del repositorio se hayan desplegado automáticamente.

La aplicación ya se sirve desde IONOS; **no hace falta repetir una migración para actualizarla**. [VPS.md](../VPS.md#actualizar-frontend-y-backend-desde-un-mismo-commit) detalla cómo preparar una actualización coordinada y conservar las imágenes anteriores. Para trasladar datos a otro servidor en el futuro, consulta [MIGRACION.md](MIGRACION.md).

El proyecto no depende de un proveedor concreto: Hostinger es solo un ejemplo de VPS. Antes de cualquier cambio de proveedor, proxy, DNS o datos, verifica el estado actual y guarda copias verificadas y privadas de la base de datos, las subidas y la configuración. Los comandos de limpieza o cambios de infraestructura requieren identificar primero sus objetivos y su uso actual.
