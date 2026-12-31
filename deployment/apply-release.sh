#!/usr/bin/env bash
# Runs on the VPS. The release was produced by package-release.ps1 from one Git commit.
set -Eeuo pipefail

usage() {
  echo 'Uso: bash apply-release.sh plan PAQUETE.tar SHA256'
  echo '     bash apply-release.sh apply PAQUETE.tar SHA256 TOKEN_DEL_PLAN'
  exit 2
}
[[ $# -ge 3 && $# -le 4 ]] || usage
mode=$1
archive=$2
expected_hash=$3
confirmation=${4:-}
[[ "$mode" == plan || "$mode" == apply ]] || usage
[[ "$expected_hash" =~ ^[0-9a-f]{64}$ ]] || { echo 'SHA-256 no válido.' >&2; exit 1; }
[[ -f "$archive" ]] || { echo 'No existe el paquete.' >&2; exit 1; }
for executable in docker sha256sum tar python3 curl; do
  command -v "$executable" >/dev/null || { echo "Falta $executable." >&2; exit 1; }
done
actual_hash=$(sha256sum "$archive" | cut -c1-64)
[[ "$actual_hash" == "$expected_hash" ]] || { echo 'El SHA-256 del paquete no coincide.' >&2; exit 1; }
tar -tf "$archive" >/dev/null
tar -tvf "$archive" >/dev/null
revision=$(tar -xOf "$archive" REVISION.txt | tr -d '\r\n')
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || { echo 'Revisión del paquete no válida.' >&2; exit 1; }

# Only ordinary files/directories and expected source roots are accepted.
while IFS= read -r entry; do
  [[ "$entry" =~ ^[a-zA-Z0-9._/-]+$ ]] || { echo 'Ruta no válida en el paquete.' >&2; exit 1; }
  case "$entry" in /*|..|../*|*/../*|*/..|.|./*|*/./*|*/.|*//*) echo 'Ruta insegura en el paquete.' >&2; exit 1;; esac
  case "$entry" in REVISION.txt|backend/|backend/*|frontend/|frontend/*|deployment/|deployment/apply-release.sh) ;;
    *) echo "Ruta ajena al release: $entry" >&2; exit 1;; esac
  case "/$entry/" in */uploads/*|*/node_modules/*|*/dist/*|*/certs/*|*/mongo_data/*|*/.git/*|*/.env*/*)
    echo "Datos o credenciales excluidos: $entry" >&2; exit 1;; esac
  case "$entry" in *.pem|*.key|*.archive|*.tar|*.tar.gz|*backup*|*respaldo*) echo "Archivo privado excluido: $entry" >&2; exit 1;; esac
done < <(tar -tf "$archive")
while IFS= read -r entry; do
  case "$entry" in -*) ;; d*) ;; *) echo 'El paquete contiene enlaces o archivos especiales.' >&2; exit 1;; esac
done < <(tar -tvf "$archive")

app_dir=${NOCHEVIEJA_APP_DIR:-/vichentech/nochevieja}
app_dir=$(cd -P -- "$app_dir" && pwd -P)
base="$app_dir/docker-compose.vps.yml"
release_selector="$app_dir/compose.release.yaml"
[[ -f "$base" && -f "$app_dir/.env" ]] || { echo 'Faltan el Compose base o .env.' >&2; exit 1; }
if [[ -f "$release_selector" ]]; then
  grep -q '^# Gestionado por NocheViejaGame release' "$release_selector" || { echo 'El selector existente no está gestionado por este procedimiento.' >&2; exit 1; }
  overlay=$release_selector
elif [[ -f "$app_dir/compose.imagenes.yaml" ]]; then
  overlay="$app_dir/compose.imagenes.yaml"
else
  echo 'No se encontró el selector de imágenes actual.' >&2; exit 1
fi
project=nochevieja
compose() { docker compose --project-directory "$app_dir" -p "$project" -f "$base" -f "$overlay" "$@"; }
compose config --quiet

stage=$(mktemp -d "${TMPDIR:-/tmp}/nochevieja-release.XXXXXXXX")
tar -xf "$archive" -C "$stage" --no-same-owner
for required in backend/Dockerfile backend/.dockerignore backend/package.json backend/package-lock.json backend/server.js frontend/Dockerfile frontend/.dockerignore frontend/package.json frontend/package-lock.json frontend/index.html frontend/src/main.jsx deployment/apply-release.sh; do
  [[ -f "$stage/$required" ]] || { echo "Falta $required en el paquete." >&2; exit 1; }
done

# Compose resolves named volumes using both the project name and the base file's directory.
# Read its JSON privately; never print its environment or .env contents.
check_mounts() {
  local selector=$1 upload=$2 database=$3
  docker compose --project-directory "$app_dir" -p "$project" -f "$base" -f "$selector" config --format json |
    python3 -c 'import json,sys
d=json.load(sys.stdin)
def volume(service,target):
    matches=[m for m in d["services"][service].get("volumes",[]) if m.get("target")==target and m.get("type")=="volume"]
    if len(matches)!=1: raise ValueError("El volumen esperado no está definido una sola vez")
    return d["volumes"][matches[0]["source"]]["name"]
if volume("backend","/app/uploads")!=sys.argv[1] or volume("mongo","/data/db")!=sys.argv[2]:
    raise SystemExit("Los volúmenes del Compose no coinciden con los contenedores actuales")' "$upload" "$database"
}

refresh_state() {
  frontend_id=$(compose ps -q frontend); backend_id=$(compose ps -q backend)
  mongo_id=$(compose ps -q mongo); gateway_id=$(compose ps -q gateway)
  [[ -n "$frontend_id" && -n "$backend_id" && -n "$mongo_id" && -n "$gateway_id" ]] || { echo 'Los cuatro servicios deben estar activos.' >&2; exit 1; }
  frontend_image=$(docker inspect --format '{{.Image}}' "$frontend_id")
  backend_image=$(docker inspect --format '{{.Image}}' "$backend_id")
  frontend_ref=$(docker inspect --format '{{.Config.Image}}' "$frontend_id")
  backend_ref=$(docker inspect --format '{{.Config.Image}}' "$backend_id")
  mongo_image=$(docker inspect --format '{{.Config.Image}}' "$mongo_id")
  gateway_image=$(docker inspect --format '{{.Config.Image}}' "$gateway_id")
  mongo_image_id=$(docker inspect --format '{{.Image}}' "$mongo_id")
  gateway_image_id=$(docker inspect --format '{{.Image}}' "$gateway_id")
  upload_volume=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/app/uploads"}}{{.Name}}{{end}}{{end}}' "$backend_id")
  mongo_volume=$(docker inspect --format '{{range .Mounts}}{{if eq .Destination "/data/db"}}{{.Name}}{{end}}{{end}}' "$mongo_id")
  [[ "$mongo_image" =~ ^[a-zA-Z0-9][a-zA-Z0-9._/@:-]*$ && "$gateway_image" =~ ^[a-zA-Z0-9][a-zA-Z0-9._/@:-]*$ && -n "$upload_volume" && -n "$mongo_volume" ]] || { echo 'No se pudieron identificar imágenes o volúmenes.' >&2; exit 1; }
  check_mounts "$overlay" "$upload_volume" "$mongo_volume"
  mapfile -t configured_images < <(compose config --format json | python3 -c 'import json,sys; d=json.load(sys.stdin); [print(d["services"][s]["image"]) for s in ("frontend","backend","mongo","gateway")]')
  [[ ${#configured_images[@]} -eq 4 && "${configured_images[0]}" == "$frontend_ref" && "${configured_images[1]}" == "$backend_ref" && "${configured_images[2]}" == "$mongo_image" && "${configured_images[3]}" == "$gateway_image" ]] || { echo 'Las imágenes activas no coinciden con el selector Compose; revisa la divergencia antes de continuar.' >&2; exit 1; }
  base_hash=$(sha256sum "$base" | cut -c1-64)
  overlay_hash=$(sha256sum "$overlay" | cut -c1-64)
  env_hash=$(sha256sum "$app_dir/.env" | cut -c1-64)
  source_hash=$(
    while IFS= read -r path; do
      case "$path" in backend/*|frontend/*) ;; *) continue;; esac
      [[ -f "$stage/$path" ]] || continue
      if [[ -f "$app_dir/$path" ]]; then sha256sum "$app_dir/$path"; else printf 'AUSENTE %s\n' "$path"; fi
    done < <(tar -tf "$archive") | sha256sum | cut -c1-64
  )
  token=$(printf '%s\n' "$actual_hash" "$revision" "$base_hash" "$overlay_hash" "$env_hash" "$frontend_id" "$backend_id" "$mongo_id" "$gateway_id" "$frontend_image" "$backend_image" "$mongo_image_id" "$gateway_image_id" "$mongo_image" "$gateway_image" "$upload_volume" "$mongo_volume" "$source_hash" | sha256sum | cut -c1-64)
}

refresh_state
echo "Commit: $revision"
echo "Frontend activo: $frontend_image"
echo "Backend activo: $backend_image"
echo "Mongo: $mongo_image; volumen: $mongo_volume"
echo "Gateway: $gateway_image; subidas: $upload_volume"
echo 'Diferencias entre el paquete y el árbol del servidor (pueden incluir finales de línea):'
while IFS= read -r path; do
  case "$path" in backend/*|frontend/*) ;; *) continue;; esac
  [[ -f "$stage/$path" ]] || continue
  if [[ ! -f "$app_dir/$path" ]] || ! cmp -s "$stage/$path" "$app_dir/$path"; then echo "  $path"; fi
done < <(tar -tf "$archive")
echo 'La comparación no inspecciona archivos adicionales ni demuestra qué fuentes compilaron las imágenes activas.'
echo "Token del plan: $token"
if [[ "$mode" == plan ]]; then
  echo "Vista previa: no se ha cambiado la aplicación. Copia temporal de inspección: $stage"
  exit 0
fi
[[ "$confirmation" == "$token" ]] || { echo 'El token no coincide o el estado cambió; vuelve a generar el plan.' >&2; exit 1; }

context_hash() { (cd "$stage" && find "$1" -type f -print0 | sort -z | xargs -0 sha256sum) | sha256sum | cut -c1-64; }
frontend_tag="nochevieja/frontend:$revision"
backend_tag="nochevieja/backend:$revision"
build_image() {
  local tag=$1 path=$2 digest=$3 present_revision present_digest
  if docker image inspect "$tag" >/dev/null 2>&1; then
    present_revision=$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$tag")
    present_digest=$(docker image inspect --format '{{index .Config.Labels "nochevieja.context.sha256"}}' "$tag")
    [[ "$present_revision" == "$revision" && "$present_digest" == "$digest" ]] || { echo "La etiqueta $tag ya existe con otro contenido." >&2; exit 1; }
  else
    docker build --label "org.opencontainers.image.revision=$revision" --label "nochevieja.context.sha256=$digest" -t "$tag" "$stage/$path"
  fi
}
build_image "$frontend_tag" frontend "$(context_hash frontend)"
build_image "$backend_tag" backend "$(context_hash backend)"
refresh_state
[[ "$confirmation" == "$token" ]] || { echo 'El estado cambió durante la construcción; vuelve a generar el plan.' >&2; exit 1; }
if [[ "$frontend_image" == "$(docker image inspect --format '{{.Id}}' "$frontend_tag")" && "$backend_image" == "$(docker image inspect --format '{{.Id}}' "$backend_tag")" ]]; then
  echo 'Esta versión ya está activa en ambos servicios; no se han recreado.'
  exit 0
fi

umask 077
backup=$(mktemp -d "$HOME/nochevieja-actualizacion.XXXXXXXX")
stopped=0
activation=0
recover() {
  local result=${1:-$?}
  trap - ERR INT TERM
  set +e
  if [[ $activation -eq 1 ]]; then
    echo 'La actualización falló; intentando recuperar las imágenes anteriores.' >&2
    if docker compose --project-directory "$app_dir" -p "$project" -f "$base" -f "$backup/rollback.yaml" up -d --no-deps --no-build frontend backend && docker exec "$gateway_id" nginx -s reload; then
      echo 'Imágenes anteriores reactivadas; comprueba la página y la API.' >&2
    else
      echo 'La recuperación automática no terminó. Revisa los contenedores y rollback.yaml antes de continuar.' >&2
    fi
  elif [[ $stopped -eq 1 ]]; then
    compose start backend
  fi
  echo "Respaldo y diagnóstico: $backup" >&2
  exit "$result"
}
trap recover ERR
trap 'recover 130' INT
trap 'recover 143' TERM

# Tag exact currently-running images so a later image prune cannot remove the rollback.
suffix=${backup##*.}
rollback_frontend="nochevieja/rollback-frontend:$suffix"
rollback_backend="nochevieja/rollback-backend:$suffix"
if docker image inspect "$rollback_frontend" >/dev/null 2>&1 || docker image inspect "$rollback_backend" >/dev/null 2>&1; then
  echo 'Una etiqueta de reversión ya existe; no se sobrescribirá.' >&2; false
fi
docker tag "$frontend_image" "$rollback_frontend"
docker tag "$backend_image" "$rollback_backend"
cp -p "$base" "$backup/docker-compose.vps.yml"
cp -p "$overlay" "$backup/selector-anterior.yaml"
cp "$app_dir/.env" "$backup/env.privado"
chmod 600 "$backup/env.privado"
compose stop backend
stopped=1
compose exec -T mongo mongodump --db nochevieja --archive --gzip > "$backup/mongo.archive.gz"
test -s "$backup/mongo.archive.gz"
docker cp "$backend_id:/app/uploads" "$backup/uploads"
tar -czf "$backup/uploads.tar.gz" -C "$backup" uploads
tar -tzf "$backup/uploads.tar.gz" >/dev/null
(cd "$backup" && sha256sum mongo.archive.gz uploads.tar.gz > SHA256SUMS && sha256sum -c SHA256SUMS)

selector() {
  printf '# Gestionado por NocheViejaGame release\nservices:\n  frontend:\n    image: %s\n  backend:\n    image: %s\n  mongo:\n    image: %s\n  gateway:\n    image: %s\n' "$1" "$2" "$mongo_image" "$gateway_image" > "$3"
}
selector "$rollback_frontend" "$rollback_backend" "$backup/rollback.yaml"
selector "$frontend_tag" "$backend_tag" "$backup/release.yaml"
docker compose --project-directory "$app_dir" -p "$project" -f "$base" -f "$backup/release.yaml" config --quiet
check_mounts "$backup/release.yaml" "$upload_volume" "$mongo_volume"
refresh_selector_hash=$(sha256sum "$overlay" | cut -c1-64)
[[ "$refresh_selector_hash" == "$overlay_hash" && "$(sha256sum "$base" | cut -c1-64)" == "$base_hash" && "$(sha256sum "$app_dir/.env" | cut -c1-64)" == "$env_hash" ]] || { echo 'Cambió el Compose o .env durante la actualización.' >&2; false; }
activation=1
docker compose --project-directory "$app_dir" -p "$project" -f "$base" -f "$backup/release.yaml" up -d --no-deps --no-build frontend backend
docker exec "$gateway_id" nginx -s reload
healthy=0
for _ in {1..15}; do
  if docker exec "$gateway_id" wget -qO- http://127.0.0.1/api/health | grep -q '"status":"ok"' && docker exec "$gateway_id" wget -qO- http://127.0.0.1/ | grep -qi '<html'; then healthy=1; break; fi
  sleep 1
done
[[ "$healthy" -eq 1 ]] || { echo 'La página o la API no respondieron; se revertirá.' >&2; false; }
# Publish the selector only after the new services pass health checks.
temporary_selector=$(mktemp "$app_dir/.compose.release.XXXXXXXX")
cp "$backup/release.yaml" "$temporary_selector"
mv -f "$temporary_selector" "$release_selector"
activation=0
stopped=0
trap - ERR INT TERM
echo "Versión activa: $revision"
echo "Selector futuro: $release_selector"
echo "Respaldo privado y selector de reversión: $backup"
echo 'Conserva una copia cifrada fuera de la VPS y prueba la restauración de datos en un entorno aislado.'
