#!/bin/sh
# Builds codebasement.html. Needs Blood 0.0.19, wasm-ld (brew install lld), Node 24 and `npm install` in web/.
#   ./build.sh                                  makes codebasement.html with the projects in samples/
#   ./codebasement OUT.html FOLDER[=NAME] ...   makes a page with your own projects
set -e
cd "$(dirname "$0")"
BLOOD="${BLOOD:-blood}"
[ -d web/node_modules ] || { echo "build.sh: run npm install in web/ first" >&2; exit 1; }
command -v wasm-ld >/dev/null || { echo "build.sh: wasm-ld is missing; run: brew install lld" >&2; exit 1; }
"$BLOOD" check
npm --prefix web run -s build
"$BLOOD" build game --cdylib --opt 3 --target wasm32-unknown-unknown -o web/build/game.wasm
"$BLOOD" build pack -o codebasement
./codebasement codebasement.html "samples/excalidraw=Excalidraw=a whiteboard, in TypeScript" \
  "samples/bpip=bpip=installs Python packages, in Blood" "game+codemap=This game=what you are playing, in Blood"
chmod 644 codebasement.html
