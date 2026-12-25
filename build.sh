#!/bin/sh
# Builds the game. Needs Blood 0.0.19 and wasm-ld (brew install lld).
#   ./build.sh                                  makes codebasement.html, with the projects in samples/
#   ./codebasement OUT.html FOLDER[=NAME] ...   makes a page that opens with projects of yours
set -e
cd "$(dirname "$0")"
BLOOD="${BLOOD:-blood}"
command -v wasm-ld >/dev/null || { echo "build.sh: wasm-ld is missing; run: brew install lld" >&2; exit 1; }
"$BLOOD" check
"$BLOOD" build game --cdylib --opt 3 --target wasm32-unknown-unknown -o web/game.wasm
"$BLOOD" build pack -o codebasement
./codebasement codebasement.html "samples/excalidraw=Excalidraw=a whiteboard, in TypeScript" "samples/bpip=bpip=installs Python packages, in Blood" "game=This game=what you are playing, in Blood"
chmod 644 codebasement.html
