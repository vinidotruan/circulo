#!/bin/zsh
# Build do Círculo com trava (Segurança, 20/12).
# Uso: scripts/build-seguro.sh [emulador|staging|prod] [destino]   (sem modo: emulador)
# Emulador: falha se o pacote não for do demo-circulo com emulador ligado.
# Staging/prod: falha se o projeto não for o certo, se sobrar emulador, contas demo, código fixo, localhost nosso
# ou algo do Moodômetro além do projeto (conta única: moodometro-staging/alpha) e do domínio do login. Tira os emuladores da CSP do index.html e refaz o hash dele no ngsw.json.
set -euo pipefail
cd "$(dirname "$0")/.."
MODO=emulador
if [[ $# -ge 1 && ( $1 == emulador || $1 == staging || $1 == prod ) ]]; then MODO=$1; shift; fi
case $MODO in
  emulador) CONF=production; PROJ=demo-circulo ;;
  staging) CONF=production,staging; PROJ=moodometro-staging ;;
  prod) CONF=production,prod; PROJ=moodometro-alpha ;;
esac
TMP=$(mktemp -d /tmp/circulo-build-XXXX)
npx ng build --configuration "$CONF" --output-path "$TMP" >"$TMP.log" 2>&1 || { tail -20 "$TMP.log"; echo "FALHOU: build"; exit 1; }
B="$TMP/browser"
falha() { echo "FALHOU: $1"; exit 1; }
# Do Moodômetro só pode o nome dos 2 projetos (login e banco são os de lá; a lista da trava tem os dois) e o domínio
# do usuário do login. Qual projeto o pacote usa de fato, quem confere é o projectId/authDomain logo abaixo.
MM=$(grep -rhoiE -- '[a-z0-9._-]*moodometro[a-z0-9._-]*' "$B" | sort -u | grep -vxE "(moodometro-(staging|alpha)(\.firebaseapp\.com|\.firebasestorage\.app|\.appspot\.com)?|usuarios\.moodometro\.app)" || true)
[[ $MODO == emulador ]] && MM=$(grep -rhoiE -- '[a-z0-9._-]*moodometro[a-z0-9._-]*' "$B" | sort -u | grep -vx 'usuarios.moodometro.app' || true)
[[ -n $MM ]] && { echo "$MM"; falha "o pacote tem algo do Moodômetro além dos projetos e do login"; }
grep -Eq "projectId:.$PROJ" "$B"/*.js || falha "o pacote não aponta para o projeto $PROJ"

if [[ $MODO == emulador ]]; then
  grep -q 'useEmulators:!0' "$B"/*.js || falha "useEmulators não está ligado"
  NOTA="demo-circulo sim, do Moodômetro só o domínio do login, useEmulators ligado"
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
  [[ $MODO == prod ]] && grep -rEq '(projectId|authDomain):.(moodometro-staging|circulo-habitos-stg)' "$B" && falha "produção com o projeto de staging"
  [[ $MODO == staging ]] && grep -rEq '(projectId|authDomain):.(moodometro-alpha|circulo-habitos-prod)' "$B" && falha "staging com o projeto de produção"
  NOTA="$PROJ sim (só o projeto e o domínio do login do Moodômetro), emulador desligado, sem contas demo nem código fixo, CSP só com endereços do Google"
fi

if [[ $# -ge 1 ]]; then rm -rf "$1" && cp -R "$B" "$1"; B=$1; fi
echo "Build $MODO ($CONF) em $TMP, $(date '+%d/%m %H:%M'). Conferido: $NOTA." > "$B/CONFERIDO.txt"
echo "OK $MODO: $B"
