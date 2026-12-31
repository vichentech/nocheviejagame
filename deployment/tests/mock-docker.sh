#!/usr/bin/env bash
set -eu
if [[ "$1" == compose ]]; then
  case " $* " in
    *' config --quiet '*) exit 0;;
    *' config --format json '*)
      json='{"services":{"frontend":{"image":"old-frontend:tag"},"backend":{"image":"old-backend:tag","volumes":[{"type":"volume","source":"nochevieja_uploads","target":"/app/uploads"}]},"mongo":{"image":"mongo:7","volumes":[{"type":"volume","source":"nochevieja_mongo","target":"/data/db"}]},"gateway":{"image":"nginx:alpine"}},"volumes":{"nochevieja_uploads":{"name":"nochevieja_nochevieja_uploads"},"nochevieja_mongo":{"name":"nochevieja_nochevieja_mongo"}}}'
      if [[ ${MOCK_BAD_VOLUME:-0} == 1 ]]; then json=${json//nochevieja_nochevieja_uploads/otro_volumen}; fi
      if [[ ${MOCK_BAD_IMAGE:-0} == 1 ]]; then json=${json//old-frontend:tag/otra-imagen:tag}; fi
      if [[ -n ${MOCK_ACTIVE_FILE:-} && -f $MOCK_ACTIVE_FILE ]]; then
        json=${json//old-frontend:tag/nochevieja\/frontend:$MOCK_REV}
        json=${json//old-backend:tag/nochevieja\/backend:$MOCK_REV}
      fi
      printf '%s\n' "$json"
      exit 0;;
    *' ps -q frontend '*) echo cid-frontend; exit 0;;
    *' ps -q backend '*) echo cid-backend; exit 0;;
    *' ps -q mongo '*) echo cid-mongo; exit 0;;
    *' ps -q gateway '*) echo cid-gateway; exit 0;;
  esac
elif [[ "$1" == inspect ]]; then
  case "$3:$4" in
    *'/app/uploads'*:cid-backend) echo nochevieja_nochevieja_uploads; exit 0;;
    *'/data/db'*:cid-mongo) echo nochevieja_nochevieja_mongo; exit 0;;
    *'.Config.Image'*:cid-frontend) if [[ -n ${MOCK_ACTIVE_FILE:-} && -f $MOCK_ACTIVE_FILE ]]; then echo "nochevieja/frontend:$MOCK_REV"; else echo old-frontend:tag; fi; exit 0;;
    *'.Config.Image'*:cid-backend) if [[ -n ${MOCK_ACTIVE_FILE:-} && -f $MOCK_ACTIVE_FILE ]]; then echo "nochevieja/backend:$MOCK_REV"; else echo old-backend:tag; fi; exit 0;;
    *'.Config.Image'*:cid-mongo) echo mongo:7; exit 0;;
    *'.Config.Image'*:cid-gateway) echo nginx:alpine; exit 0;;
    *'.Image'*:cid-frontend) if [[ -n ${MOCK_ACTIVE_FILE:-} && -f $MOCK_ACTIVE_FILE ]]; then echo sha256:newfrontend; else echo sha256:oldfrontend; fi; exit 0;;
    *'.Image'*:cid-backend) if [[ -n ${MOCK_ACTIVE_FILE:-} && -f $MOCK_ACTIVE_FILE ]]; then echo sha256:newbackend; else echo sha256:oldbackend; fi; exit 0;;
    *'.Image'*:cid-mongo) echo sha256:oldmongo; exit 0;;
    *'.Image'*:cid-gateway) echo sha256:oldgateway; exit 0;;
  esac
fi
echo "Operación Docker inesperada: $*" >&2
touch "$MOCK_MUTATION"
exit 9
