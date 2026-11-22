#!/bin/sh
set -eu
umask 077

environment=${1:-}
cuit=${2:-}
issuer=${3:-}
case "$environment" in homologation|production) ;; *) echo 'Indicá homologation o production.' >&2; exit 1 ;; esac
case "$cuit" in *[!0-9]*|'') echo 'Indicá un CUIT de 11 dígitos, sin guiones.' >&2; exit 1 ;; esac
case "$issuer" in *[/'\']*|'') echo 'Indicá la razón social sin barras.' >&2; exit 1 ;; esac
[ "${#cuit}" -eq 11 ] || { echo 'El CUIT debe tener 11 dígitos.' >&2; exit 1; }

backend_dir=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
destination="$backend_dir/.secrets/arca/$environment"
mkdir -p "$destination"
key="$destination/private.key"
csr="$destination/request.csr"
[ ! -e "$csr" ] || { echo "Ya existe $csr. Verificá el CSR y su clave antes de renovar." >&2; exit 1; }

if [ ! -e "$key" ]; then
  (set -C; openssl genrsa 2048 > "$key")
fi
openssl req -new -key "$key" -subj "/C=AR/O=$issuer/CN=POS Milan/serialNumber=CUIT $cuit" -out "$csr"
openssl req -in "$csr" -verify -noout
printf 'CSR para presentar en ARCA: %s\n' "$csr"
