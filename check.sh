#!/bin/sh
# Runs every check CI runs, stopping at the first failure.
#   ./check.sh             needs what build.sh needs
#   ./check.sh browsers    also runs web/browsers.ts in Chromium, Firefox and WebKit
set -e
cd "$(dirname "$0")"
BLOOD="${BLOOD:-blood}"
step() { printf '\n== %s\n' "$1"; }

step "Blood: type check"
"$BLOOD" check
step "Blood: lint and dead code"
"$BLOOD" lint --json | grep -q '"warnings":0,' || { "$BLOOD" lint; exit 1; }
"$BLOOD" lint --dead | grep '^total: 0 dead'
step "Blood: lines at most 120 characters"
if LC_ALL=C.UTF-8 grep -nE '^.{121,}' game/*.blood pack/*.blood; then exit 1; fi
step "Blood: tests"
"$BLOOD" test
step "TypeScript: types, lint and formatting"
npx tsc -p web --noEmit
npx tsc
npx oxlint --deny-warnings
npx oxfmt --check
step "Build"
./build.sh
step "Node tests"
node --test web/*.test.ts
if [ "$1" = browsers ]; then
  step "Browsers"
  node web/browsers.ts
fi
printf '\nAll checks passed.\n'
