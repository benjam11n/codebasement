#!/bin/sh
# Everything that has to be true before anybody else gets to see a change. It stops at the first thing that isn't.
#   ./check.sh             about a minute; needs what build.sh needs, and Node 24
#   ./check.sh browsers    also plays the page in Chrome, Firefox and Safari's engine; web/browsers.ts says what that needs
set -e
cd "$(dirname "$0")"
BLOOD="${BLOOD:-blood}"
step() { printf '\n== %s\n' "$1"; }

step "the game: types, and who owns what"
"$BLOOD" check
step "the game: what looks wrong, and what nothing uses"
"$BLOOD" lint --json | grep -q '"warnings":0,' || { "$BLOOD" lint; exit 1; }
"$BLOOD" lint --dead | grep '^total: 0 dead'
step "the game: tests"
"$BLOOD" test
step "the page and its tests: types"
npx tsc -p web --noEmit
npx tsc
step "building"
./build.sh
step "the page and the built game: tests"
node --test web/*.test.ts
if [ "$1" = browsers ]; then step "the finished page in real browsers"; node web/browsers.ts; fi
printf '\nAll fine.\n'
