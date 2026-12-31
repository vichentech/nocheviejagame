#!/usr/bin/env bash
set -euo pipefail
# Run inside a disposable container; no real Docker daemon or application data.
work=$(mktemp -d)
mkdir -p "$work/bin" "$work/app" "$work/content/backend" "$work/content/frontend/src" "$work/content/deployment"
cp /test/tests/mock-docker.sh "$work/bin/docker"
chmod +x "$work/bin/docker"
printf '#!/bin/sh\nexit 0\n' > "$work/bin/curl"
chmod +x "$work/bin/curl"
export PATH="$work/bin:$PATH" MOCK_MUTATION="$work/unexpected" NOCHEVIEJA_APP_DIR="$work/app"
printf 'test\n' > "$work/app/.env"
printf 'services: {}\n' > "$work/app/docker-compose.vps.yml"
printf 'services: {}\n' > "$work/app/compose.imagenes.yaml"
printf '%040d\n' 0 > "$work/content/REVISION.txt"
for path in backend/Dockerfile backend/.dockerignore backend/package.json backend/package-lock.json backend/server.js frontend/Dockerfile frontend/.dockerignore frontend/package.json frontend/package-lock.json frontend/index.html frontend/src/main.jsx deployment/apply-release.sh; do
  printf 'fixture\n' > "$work/content/$path"
done
tar -cf "$work/release.tar" -C "$work/content" REVISION.txt backend frontend deployment
hash=$(sha256sum "$work/release.tar" | cut -c1-64)
plan=$(bash /test/apply-release.sh plan "$work/release.tar" "$hash")
token=$(printf '%s\n' "$plan" | sed -n 's/^Token del plan: //p')
[[ "$token" =~ ^[0-9a-f]{64}$ ]]
if MOCK_BAD_VOLUME=1 bash /test/apply-release.sh plan "$work/release.tar" "$hash" >/dev/null 2>&1; then
  echo 'Un volumen distinto no fue rechazado.' >&2; exit 1
fi
if MOCK_BAD_IMAGE=1 bash /test/apply-release.sh plan "$work/release.tar" "$hash" >/dev/null 2>&1; then
  echo 'Una imagen distinta de Compose no fue rechazada.' >&2; exit 1
fi
if bash /test/apply-release.sh apply "$work/release.tar" "$hash" incorrecto >/dev/null 2>&1; then
  echo 'Un token incorrecto no fue rechazado.' >&2; exit 1
fi
mkdir -p "$work/app/frontend/src"
printf 'modificado\n' > "$work/app/frontend/src/main.jsx"
if bash /test/apply-release.sh apply "$work/release.tar" "$hash" "$token" >/dev/null 2>&1; then
  echo 'El cambio posterior al plan no fue rechazado.' >&2; exit 1
fi
[[ ! -e "$MOCK_MUTATION" ]] || { echo 'El plan intentó modificar Docker.' >&2; exit 1; }
mkdir -p "$work/content/backend/uploads"
printf 'privado\n' > "$work/content/backend/uploads/dato.mp3"
tar -cf "$work/prohibido.tar" -C "$work/content" REVISION.txt backend frontend deployment
bad_hash=$(sha256sum "$work/prohibido.tar" | cut -c1-64)
if bash /test/apply-release.sh plan "$work/prohibido.tar" "$bad_hash" >/dev/null 2>&1; then
  echo 'Un paquete con subidas no fue rechazado.' >&2; exit 1
fi
ln -s /etc/passwd "$work/content/frontend/src/enlace"
tar -cf "$work/enlace.tar" -C "$work/content" REVISION.txt frontend
link_hash=$(sha256sum "$work/enlace.tar" | cut -c1-64)
if bash /test/apply-release.sh plan "$work/enlace.tar" "$link_hash" >/dev/null 2>&1; then
  echo 'Un enlace simbólico no fue rechazado.' >&2; exit 1
fi
echo 'PASS: plan sin escrituras, token y estado, volúmenes, imágenes, exclusión y enlaces'
