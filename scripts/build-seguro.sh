#!/bin/zsh
# Build do Círculo com trava (Segurança, 20/12).
# Uso: scripts/build-seguro.sh [emulador|staging|prod] [destino]   (sem modo: emulador)
# Emulador: falha se o pacote não for do demo-circulo com emulador ligado.
# Staging/prod: falha se o projeto não for o certo, se sobrar emulador, contas demo, código fixo, localhost nosso
# ou qualquer coisa do Moodômetro. Tira os emuladores da CSP do index.html e refaz o hash dele no ngsw.json.
set -euo pipefail
cd "$(dirname "$0")/.."
MODO=emulador
if [[ $# -ge 1 && ( $1 == emulador || $1 == staging || $1 == prod ) ]]; then MODO=$1; shift; fi
case $MODO in
  emulador) CONF=production; PROJ=demo-circulo ;;
  staging) CONF=production,staging; PROJ=circulo-habitos-stg ;;
  prod) CONF=production,prod; PROJ=circulo-habitos-prod ;;
esac
TMP=$(mktemp -d /tmp/circulo-build-XXXX)
npx ng build --configuration "$CONF" --output-path "$TMP" >"$TMP.log" 2>&1 || { tail -20 "$TMP.log"; echo "FALHOU: build"; exit 1; }
B="$TMP/browser"
falha() { echo "FALHOU: $1"; exit 1; }
grep -rlqi 'moodometro' "$B" && { grep -rli 'moodometro' "$B"; falha "o pacote tem algo do Moodômetro"; }
grep -Eq "projectId:.$PROJ" "$B"/*.js || falha "o pacote não aponta para o projeto $PROJ"

if [[ $MODO == emulador ]]; then
  grep -q 'useEmulators:!0' "$B"/*.js || falha "useEmulators não está ligado"
  NOTA="demo-circulo sim, Moodômetro não, useEmulators ligado"
else
  # Emuladores fora da CSP (o resto da política fica igual) e hash novo do index.html no ngsw.json.
  sed -i '' -e 's# http://localhost:9199 http://localhost:8181##' "$B/index.html"
  node -e '
    const fs = require("fs"), c = require("crypto"), d = process.argv[1];
    const j = JSON.parse(fs.readFileSync(d + "/ngsw.json", "utf8"));
    const h = c.createHash("sha1").update(fs.readFileSync(d + "/index.html")).digest("hex");
    let n = 0;
    for (const k of Object.keys(j.hashTable)) if (k.endsWith("/index.html")) { j.hashTable[k] = h; n++; }
    if (n !== 1) { console.error("hash do index.html no ngsw.json: " + n); process.exit(1); }
    fs.writeFileSync(d + "/ngsw.json", JSON.stringify(j, null, 2));
  ' "$B" || falha "ngsw.json"
  grep -q 'useEmulators:!1' "$B"/*.js || falha "useEmulators não está desligado"
  for w in demo-circulo DEMO_ACCOUNTS testRecoveryCode mari.demo circulo-demo-emulador; do
    grep -rlq -- "$w" "$B" && { grep -rl -- "$w" "$B"; falha "sobrou '$w' no pacote"; }
  done
  # Nosso código não pode ter localhost; sobra só o do SDK do Firebase Auth ("http://localhost" sem porta, valor
  # padrão interno de continueUri) e o do service worker do Angular (checagem de host).
  grep -rhoE -- 'localhost:[0-9]+' "$B" | grep -q . && falha "sobrou localhost com porta (emulador)"
  grep -q localhost "$B/index.html" && falha "sobrou localhost na CSP do index.html"
  # "demo-": só o "demo-project" interno do SDK do Firebase Auth pode aparecer.
  grep -rhoE -- 'demo-[a-zA-Z$]+' "$B" | grep -vx 'demo-project' | grep -q . && { grep -rhoE -- 'demo-[a-zA-Z$]+' "$B" | sort -u; falha "sobrou 'demo-' no pacote"; }
  [[ $MODO == prod ]] && grep -rEq 'projectId:.circulo-habitos-stg' "$B" && falha "produção com o projeto de staging"
  [[ $MODO == staging ]] && grep -rEq 'projectId:.circulo-habitos-prod' "$B" && falha "staging com o projeto de produção"
  NOTA="$PROJ sim, Moodômetro não, emulador desligado, sem contas demo nem código fixo, CSP só com endereços do Google"
fi

if [[ $# -ge 1 ]]; then rm -rf "$1" && cp -R "$B" "$1"; B=$1; fi
echo "Build $MODO ($CONF) em $TMP, $(date '+%d/%m %H:%M'). Conferido: $NOTA." > "$B/CONFERIDO.txt"
echo "OK $MODO: $B"
