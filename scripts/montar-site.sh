#!/bin/zsh
# Monta o site do Círculo para o Firebase Hosting: landing na raiz e o app em /app/.
# Uso: scripts/montar-site.sh staging|prod   → dist/site (o "public" do firebase.json)
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${1:-} == staging || ${1:-} == prod ]] || { echo "uso: scripts/montar-site.sh staging|prod"; exit 1; }
rm -rf dist/site && mkdir -p dist/site
./scripts/build-seguro.sh "$1" dist/site/app
cp landing/index.html landing/privacidade.html dist/site/
cp -R landing/fonts dist/site/fonts
# Conta única: no app pode o projeto do Moodômetro e o domínio do login; landing e privacidade, nada.
grep -rlqi moodometro dist/site --exclude-dir=app && { grep -rli moodometro dist/site --exclude-dir=app; echo "FALHOU: Moodômetro na landing"; exit 1; }
echo "OK site $1: dist/site"
