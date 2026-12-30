#!/usr/bin/env bash
# Ejecutar como root en la consola de IONOS, exclusivamente en 194.164.171.29.
# Solo agrega la clave publica de este PC; conserva las claves y accesos existentes.
set -euo pipefail
if [ "$(id -u)" -ne 0 ]; then
  echo "Ejecutar como root en la VPS IONOS 194.164.171.29." >&2
  exit 1
fi
install -d -m 700 /root/.ssh
touch /root/.ssh/authorized_keys
chmod 600 /root/.ssh/authorized_keys
key='ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIAHGzoGQwuivQGGiNCsQvWU7WlsZ9c7A37RcmtTJp9K7 vps-ionos-vichentech'
if ! grep -qxF "$key" /root/.ssh/authorized_keys; then
  printf '\n%s\n' "$key" >> /root/.ssh/authorized_keys
fi
printf 'Clave publica instalada. Huella del servidor:\n'
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
