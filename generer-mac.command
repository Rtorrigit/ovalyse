#!/bin/bash
# À lancer sur un Mac, depuis le dossier du projet :  bash generer-mac.command
# Résultat : un fichier .dmg dans le dossier dist, pour le processeur de ce Mac.
set -e
cd "$(dirname "$0")"
if ! command -v npm >/dev/null; then
  echo "Installez d'abord Node.js (version LTS) depuis https://nodejs.org, puis relancez ce script."
  exit 1
fi
# node_modules copié depuis Windows contiendrait les mauvais programmes
rm -rf node_modules
npm ci
node node_modules/electron/install.js
node node_modules/ffmpeg-static/install.js
chmod +x node_modules/ffmpeg-static/ffmpeg
npm test
npm run test:app || echo "ATTENTION : un test de l'application a échoué sur ce Mac (voir ci-dessus)."
export CSC_IDENTITY_AUTO_DISCOVERY=false
npm run dist:mac
open dist
