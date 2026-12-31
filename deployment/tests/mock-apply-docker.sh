#!/usr/bin/env bash
set -eu
printf '%s\n' "$*" >> "$MOCK_LOG"
if [[ "$1" == compose ]]; then
  case " $* " in
    *' config --quiet '*|*' config --format json '*|*' ps -q '*) exec bash /test/tests/mock-docker.sh "$@";;
    *' stop backend '*) echo stopped >> "$MOCK_EVENTS"; exit 0;;
    *' start backend '*) echo restarted >> "$MOCK_EVENTS"; exit 0;;
    *' exec -T mongo mongodump '*) printf 'mock mongodump'; exit 0;;
    *' up -d --no-deps --no-build frontend backend '*)
      if [[ " $* " == *rollback.yaml* ]]; then echo rollback >> "$MOCK_EVENTS"; exit 0; fi
      echo activation >> "$MOCK_EVENTS"
      [[ ${MOCK_FAIL_UP:-0} != 1 ]] || exit 1
      touch "$MOCK_ACTIVE_FILE"
      exit 0;;
  esac
elif [[ "$1" == inspect ]]; then
  exec bash /test/tests/mock-docker.sh "$@"
elif [[ "$1" == build ]]; then
  case " $* " in *' -t nochevieja/frontend:'*) service=frontend;; *' -t nochevieja/backend:'*) service=backend;; *) exit 9;; esac
  for item in "$@"; do case "$item" in nochevieja.context.sha256=*) printf '%s' "${item#*=}" > "$MOCK_WORK/$service-digest";; esac; done
  touch "$MOCK_WORK/$service-built"
  exit 0
elif [[ "$1" == image && "$2" == inspect ]]; then
  case " $* " in
    *nochevieja/frontend:*) service=frontend;;
    *nochevieja/backend:*) service=backend;;
    *) exit 1;;
  esac
  [[ -e "$MOCK_WORK/$service-built" ]] || exit 1
  case " $* " in *org.opencontainers.image.revision*) echo "$MOCK_REV";; *nochevieja.context.sha256*) cat "$MOCK_WORK/$service-digest";; *) echo "sha256:new$service";; esac
  exit 0
elif [[ "$1" == tag ]]; then
  exit 0
elif [[ "$1" == cp ]]; then
  mkdir "$3"
  printf 'fixture' > "$3/archivo.txt"
  exit 0
elif [[ "$1" == exec && "$2" == cid-gateway ]]; then
  if [[ "$3" == nginx ]]; then echo reload >> "$MOCK_EVENTS"; exit 0; fi
  if [[ "$3" == wget && "$*" == *'/api/health'* ]]; then echo '{"status":"ok"}'; exit 0; fi
  if [[ "$3" == wget ]]; then echo '<html></html>'; exit 0; fi
fi
echo "Operación Docker inesperada: $*" >&2
exit 9
