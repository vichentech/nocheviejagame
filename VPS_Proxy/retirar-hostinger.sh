#!/usr/bin/env bash
set -euo pipefail
umask 077

relay=nochevieja-forwarder
relay_label=nochevieja-hostinger-ionos
relay_dir=/opt/nochevieja-forwarder
caddyfile="$relay_dir/Caddyfile"
data_volume=nochevieja_caddy_data
config_volume=nochevieja_caddy_config
marker=/root/nochevieja-forwarder-verificado
domain=nocheviejagame.vichentech.es
target=194.164.171.29

fail() {
    printf 'Retirada de Hostinger interrumpida. %s\n' "$1" >&2
    exit 1
}

[[ $EUID -eq 0 ]] || fail 'Ejecuta como root.'
for tool in curl dig docker flock python3; do
    command -v "$tool" >/dev/null || fail "Falta el comando $tool."
done

exec 9>/run/lock/nochevieja-retirar-forwarder.lock
flock -n 9 || fail 'Ya hay una retirada en curso.'

[[ -f $marker && ! -L $marker ]] || fail 'Falta el marcador de respaldo y DNS verificados.'
[[ $(stat -c '%u:%a:%h' -- "$marker") == 0:600:1 ]] || fail 'El marcador debe pertenecer a root y tener permisos 0600.'
relay_id=$(<"$marker")
[[ $relay_id =~ ^[0-9a-f]{64}$ ]] || fail 'El marcador debe contener el ID completo del reenviador.'
marked_at=$(stat -c '%Y' -- "$marker")
(( $(date +%s) - marked_at >= 3600 )) || fail 'El marcador tiene menos de 3600 segundos de antigüedad.'

dns_records() {
    local resolver=$1 record_type=$2 answer
    answer=$(dig "@$resolver" "$domain." "$record_type" +time=4 +tries=2 +noall +comments +answer) || return 1
    grep -Eq '^;; ->>HEADER<<- .*status: NOERROR,' <<< "$answer" || return 1
    awk -v owner="$domain." -v type="$record_type" '$1 == owner && $4 == type {print $5}' <<< "$answer" | sort -u
}

for resolver in 1.1.1.1 8.8.8.8; do
    addresses=$(dns_records "$resolver" A) || fail "No se pudo consultar el registro A en $resolver."
    [[ $addresses == "$target" ]] || fail "El registro A en $resolver todavía difiere de $target."
    addresses=$(dns_records "$resolver" AAAA) || fail "No se pudo consultar el registro AAAA en $resolver."
    [[ -z $addresses ]] || fail "Hay un registro AAAA en $resolver."
done

curl --silent --show-error --fail --noproxy '*' --proto '=https' \
    --connect-timeout 5 --max-time 12 --resolve "$domain:443:$target" \
    "https://$domain/api/health" |
    python3 -c 'import json, sys; data = json.load(sys.stdin); sys.exit(0 if isinstance(data, dict) and data.get("status") == "ok" else 1)' \
    || fail 'La comprobación HTTPS directa del destino falló.'

identity=$(docker inspect --type container \
    --format '{{.Id}} {{.Name}} {{index .Config.Labels "es.vichentech.migration"}}' "$relay") \
    || fail 'No se encontró el reenviador.'
[[ $identity == "$relay_id /$relay $relay_label" ]] || fail 'La identidad o la etiqueta del reenviador ha cambiado.'

mounts=$(docker inspect --type container --format \
    '{{range .Mounts}}{{if eq .Type "volume"}}{{printf "volume|%s|%s\n" .Name .Destination}}{{else}}{{printf "%s|%s|%s|%t\n" .Type .Source .Destination .RW}}{{end}}{{end}}' \
    "$relay_id" | sort) || fail 'No se pudieron comprobar los montajes del reenviador.'
expected_mounts=$(printf '%s\n' "bind|$caddyfile|/etc/caddy/Caddyfile|false" \
    "volume|$data_volume|/data" "volume|$config_volume|/config" | sort)
[[ $mounts == "$expected_mounts" ]] || fail 'Los montajes del reenviador difieren de los previstos.'
[[ -d $relay_dir && ! -L $relay_dir && $(realpath -e -- "$relay_dir") == "$relay_dir" ]] \
    || fail 'El directorio del reenviador difiere de la ruta prevista.'
[[ -f $caddyfile && ! -L $caddyfile && $(realpath -e -- "$caddyfile") == "$caddyfile" ]] \
    || fail 'El Caddyfile del reenviador difiere de la ruta prevista.'

for volume in "$data_volume" "$config_volume"; do
    driver=$(docker volume inspect --format '{{.Driver}}' "$volume") || fail "Falta el volumen $volume."
    [[ $driver == local ]] || fail "El volumen $volume usa un driver distinto de local."
    users=$(docker container ls --all --quiet --no-trunc --filter "volume=$volume") \
        || fail "No se pudo comprobar el uso del volumen $volume."
    [[ $users == "$relay_id" ]] || fail "El volumen $volume tiene otros consumidores o no coincide con el reenviador."
done

containers=$(docker container ls --all --quiet --no-trunc) || fail 'No se pudieron inventariar los contenedores.'
mapfile -t all_ids <<< "$containers"
bind_users=$(docker container inspect --format \
    '{{ $id := .Id }}{{range .Mounts}}{{if eq .Type "bind"}}{{printf "%s|%s\n" $id .Source}}{{end}}{{end}}' "${all_ids[@]}" |
    awk -F '|' -v directory="$relay_dir" '$2 == directory || index($2, directory "/") == 1 {print $1}' | sort -u) \
    || fail 'No se pudo comprobar el uso del directorio del reenviador.'
[[ $bind_users == "$relay_id" ]] || fail 'El directorio del reenviador tiene otros consumidores.'

printf 'DNS, HTTPS, respaldo y recursos validados. Retirando %s.\n' "$relay"
docker container stop --timeout 20 "$relay_id" >/dev/null || fail 'No se pudo detener el reenviador.'
docker container rm "$relay_id" >/dev/null || fail 'No se pudo eliminar el contenedor detenido.'
docker volume rm "$data_volume" "$config_volume" >/dev/null || fail 'Se conservan los volúmenes que Docker no pudo eliminar.'
rm -- "$caddyfile" || fail 'No se pudo eliminar el Caddyfile temporal.'
if ! rmdir -- "$relay_dir"; then
    printf 'Se conserva el directorio %s porque tiene otros archivos o no se pudo retirar.\n' "$relay_dir" >&2
fi
printf 'Reenviador temporal de Hostinger retirado.\n'
