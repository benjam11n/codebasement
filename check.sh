#!/bin/sh
# Everything that has to be true before anybody else gets to see a change. It stops at the first thing that isn't.
#   ./check.sh             about a minute; needs what build.sh needs, and node
#   ./check.sh browsers    also plays the page in Chrome, Firefox and Safari's engine; web/browsers.mjs says what that needs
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
step "the page: types"
npx --yes -p typescript@5.7.2 tsc -p web
step "building"
./build.sh
step "the page and the built game: tests"
node --test web/*.test.mjs
if [ "$1" = browsers ]; then step "the finished page in real browsers"; node web/browsers.mjs; fi
printf '\nAll fine.\n'
