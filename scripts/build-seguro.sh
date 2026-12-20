#!/bin/zsh
# Build do Círculo com trava (Segurança, 20/12). Falha se o pacote não for do emulador demo-circulo
# ou se sobrar qualquer coisa do Moodômetro. Uso: scripts/build-seguro.sh [destino]
set -euo pipefail
cd "$(dirname "$0")/.."
TMP=$(mktemp -d /tmp/circulo-build-XXXX)
npx ng build --configuration production --output-path "$TMP" >"$TMP.log" 2>&1 || { tail -20 "$TMP.log"; echo "FALHOU: build"; exit 1; }
B="$TMP/browser"
grep -rlqi 'moodometro' "$B" && { echo "FALHOU: o pacote tem algo do Moodômetro"; grep -rli 'moodometro' "$B"; exit 1; }
grep -lq 'demo-circulo' "$B"/*.js || { echo "FALHOU: o pacote não tem o projeto demo-circulo"; exit 1; }
grep -q 'useEmulators:!0' "$B"/*.js || { echo "FALHOU: useEmulators não está ligado"; exit 1; }
if [[ $# -ge 1 ]]; then rm -rf "$1" && cp -R "$B" "$1"; B=$1; fi
echo "Build production em $TMP, $(date '+%d/%m %H:%M'). Conferido: demo-circulo sim, Moodômetro não, useEmulators ligado." > "$B/CONFERIDO.txt"
echo "OK: $B"
