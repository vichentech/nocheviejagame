#!/usr/bin/env bash
set -euo pipefail
# All files and the Docker simulation live inside a disposable test container.
work=$(mktemp -d)
mkdir -p "$work/bin" "$work/app" "$work/home" "$work/content/backend" "$work/content/frontend/src" "$work/content/deployment"
cp /test/tests/mock-apply-docker.sh "$work/bin/docker"
chmod +x "$work/bin/docker"
printf '#!/bin/sh\nexit 0\n' > "$work/bin/curl"
chmod +x "$work/bin/curl"
export PATH="$work/bin:$PATH" HOME="$work/home" NOCHEVIEJA_APP_DIR="$work/app"
export MOCK_WORK="$work" MOCK_LOG="$work/docker.log" MOCK_EVENTS="$work/events" MOCK_MUTATION="$work/unexpected"
export MOCK_ACTIVE_FILE="$work/active" MOCK_REV=0000000000000000000000000000000000000000
printf 'test\n' > "$work/app/.env"
printf 'services: {}\n' > "$work/app/docker-compose.vps.yml"
printf 'services: {}\n' > "$work/app/compose.imagenes.yaml"
printf '%040d\n' 0 > "$work/content/REVISION.txt"
for path in backend/Dockerfile backend/.dockerignore backend/package.json backend/package-lock.json backend/server.js frontend/Dockerfile frontend/.dockerignore frontend/package.json frontend/package-lock.json frontend/index.html frontend/src/main.jsx deployment/apply-release.sh; do printf 'fixture\n' > "$work/content/$path"; done
tar -cf "$work/release.tar" -C "$work/content" REVISION.txt backend frontend deployment
hash=$(sha256sum "$work/release.tar" | cut -c1-64)
plan=$(bash /test/apply-release.sh plan "$work/release.tar" "$hash")
token=$(printf '%s\n' "$plan" | sed -n 's/^Token del plan: //p')
if [[ ${1:-} == rollback ]]; then
  if MOCK_FAIL_UP=1 bash /test/apply-release.sh apply "$work/release.tar" "$hash" "$token" > "$work/failure.log" 2>&1; then
    echo 'La activación fallida no devolvió error.' >&2; exit 1
  fi
  grep -q '^activation$' "$MOCK_EVENTS"
  grep -q '^rollback$' "$MOCK_EVENTS"
  grep -q '^reload$' "$MOCK_EVENTS"
  [[ ! -e "$work/app/compose.release.yaml" ]]
  find "$HOME" -name mongo.archive.gz | grep -q .
  find "$HOME" -name uploads.tar.gz | grep -q .
  echo 'PASS: fallo de activación conserva la copia y reactiva las imágenes anteriores'
  exit 0
fi
bash /test/apply-release.sh apply "$work/release.tar" "$hash" "$token" > "$work/success.log"
grep -q 'Versión activa:' "$work/success.log"
grep -q 'nochevieja/frontend:' "$work/app/compose.release.yaml"
grep -q 'nochevieja/backend:' "$work/app/compose.release.yaml"
grep -q 'image: mongo:7' "$work/app/compose.release.yaml"
grep -q 'image: nginx:alpine' "$work/app/compose.release.yaml"
grep -q '^activation$' "$MOCK_EVENTS"
grep -q '^reload$' "$MOCK_EVENTS"
if grep ' up ' "$MOCK_LOG" | grep -Eq ' (mongo|gateway)( |$)'; then echo 'Se intentó recrear Mongo o gateway.' >&2; exit 1; fi
plan=$(bash /test/apply-release.sh plan "$work/release.tar" "$hash")
token=$(printf '%s\n' "$plan" | sed -n 's/^Token del plan: //p')
bash /test/apply-release.sh apply "$work/release.tar" "$hash" "$token" > "$work/repeat.log"
grep -q 'ya está activa' "$work/repeat.log"
[[ $(grep -c '^activation$' "$MOCK_EVENTS") -eq 1 ]]
echo 'PASS: activación usa dos servicios, conserva imágenes y volúmenes, recarga gateway y es idempotente'
