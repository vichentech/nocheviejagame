# Migración Hostinger → IONOS

## Estado a 30 de diciembre de 2026

**Proxy preparado y validado localmente; migración pendiente de acceso SSH a IONOS. La aplicación sigue sirviéndose desde Hostinger. No se ha migrado ni borrado ningún dato.**

- Origen comprobado por SSH: `root@191.45.20.183`, servidor `srv2315898`, `/opt/nochevieja`.
- Destino solicitado: `194.164.171.29`. SSH responde, pero las claves locales existentes no permiten entrar como `root`. Su sistema operativo, capacidad y servicios están pendientes de inspección.
- Dominio: `nocheviejagame.vichentech.es`. Registro A observado: `191.45.20.183`, TTL 3600 segundos.
- El usuario hará el cambio DNS cuando se le avise después de validar la restauración.
- El usuario ha autorizado expresamente limpiar los contenedores, volúmenes y demás recursos obsoletos de IONOS antes del traslado. Inventariar el destino e identificar los recursos antes de ejecutar la limpieza.
- API del origen comprobada: `/api/health` devuelve `status: ok`.
- Configuración local comprobada con `docker compose config --quiet` y `caddy validate` usando Caddy `2.11.9` en un contenedor aislado sin red. Script de alta de clave comprobado con ShellCheck. Estas comprobaciones no sustituyen la validación del despliegue y de los datos restaurados.

## Inventario del origen

MongoDB `7.0.50`, arquitectura `x86_64`. Recuentos orientativos de la aplicación activa: hay que repetirlos durante la copia final con las escrituras detenidas.

| Colección | Documentos |
| --- | ---: |
| games | 2 |
| users | 3 |
| challenges | 8 |
| audios | 4 |
| tvsessions | 0 |

- Archivos subidos: 39, aproximadamente 21 MiB.
- Base de datos: volumen `nochevieja_nochevieja_mongo`.
- Subidas: volumen `nochevieja_nochevieja_uploads`, montado en `/app/uploads`.
- Configuración y código desplegado: `/opt/nochevieja`, aproximadamente 732 KiB. `.env` contiene los accesos y la clave de firma que deben conservarse.
- Proxy actual: `nochevieja-caddy`, Caddy `2.11.9`, red del host, configuración `/opt/nochevieja/Caddyfile`.
- Certificados y estado del proxy: `nochevieja_caddy_data` y `nochevieja_caddy_config`.
- Gateway del juego: `127.0.0.1:8086`.
- El backend desplegado usa Node 22; el Dockerfile local usa Node 18. Migrar las imágenes reales y la configuración del origen para conservar la versión en funcionamiento.

Imágenes observadas en los contenedores del origen:

| Servicio | ID de imagen |
| --- | --- |
| backend | `sha256:2329933997d1f4819b73131cb503a80a26baa3fc6b4327c2b364b578aeb1b14e` |
| frontend | `sha256:1eea398cb4b1646173ccdc08a9b3b1aa96671c8904a4dfd02449db7ca5555f9d` |
| gateway | `sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8` |
| mongo | `sha256:2e7d41a1f44c2298ee549ab9be485f1e09fc80864b39d55b2a738d7bd8651208` |
| caddy | `sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0` |

## Acceso pendiente

Se ha creado una clave dedicada en este PC: `C:\Users\vichen\.ssh\vps_ionos_ed25519`. Su archivo privado no está en este proyecto ni debe copiarse al servidor.

El archivo [acceso-ionos.sh](acceso-ionos.sh) contiene únicamente la clave **pública**. Pegar su contenido en una consola de IONOS abierta como `root` en `194.164.171.29` añade el acceso sin sustituir las claves existentes.

Huella SSH ED25519 observada del servidor: `SHA256:S48Nr3eL6TVt+7g6vAlS6UbYU03solupfMUzOHckSj4`. El script muestra la huella desde la consola para poder contrastarla.

Comprobación posterior desde PowerShell:

```powershell
ssh -i "$env:USERPROFILE\.ssh\vps_ionos_ed25519" -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=yes root@194.164.171.29 hostname
```

## Trabajo pendiente para completar la migración

1. Acceder a IONOS, inventariar servicios, puertos y recursos, limpiar los recursos obsoletos autorizados y preparar Docker y el proxy compartido.
2. Transferir las imágenes desplegadas y configurar la aplicación conservando `.env`.
3. Detener las escrituras en Hostinger; guardar copia consistente de MongoDB, subidas, código/configuración y certificados, también fuera de esa VPS.
4. Restaurar en IONOS y comparar documentos, índices y hashes de archivos. Comprobar HTTPS, acceso y recursos del juego antes de habilitar tráfico público.
5. Cambiar únicamente el DNS de este subdominio. Mantener una única base escribible; el proxy de Hostinger puede reenviar temporalmente a IONOS durante la propagación.
6. Verificar el dominio desde fuera, asegurar la copia de recuperación y retirar de Hostinger los recursos de esta aplicación. La limpieza y la migración todavía **no se han ejecutado**.

Referencias: [Caddy reverse_proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy), [MongoDB mongodump](https://www.mongodb.com/docs/database-tools/mongodump/), [IONOS: modificar A/AAAA](https://www.ionos.es/ayuda/dominios/configurar-la-direccion-ip/conectar-el-dominio-con-una-direccion-ip-estatica/).
