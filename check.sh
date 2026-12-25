#!/bin/sh
# Runs every check CI runs, stopping at the first failure.
#   ./check.sh             needs what build.sh needs
#   ./check.sh browsers    also runs web/test/browsers.ts in Chromium, Firefox and WebKit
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
if LC_ALL=C.UTF-8 grep -rnE --include='*.blood' '^.{121,}' codemap game pack; then exit 1; fi
step "Blood: tests"
"$BLOOD" test
step "TypeScript: types, lint and formatting"
npm --prefix web run -s typecheck
npm --prefix web run -s lint
npm --prefix web run -s format:check
step "Build"
./build.sh
step "TypeScript: tests"
npm --prefix web run -s test
if [ "$1" = browsers ]; then
  step "Browsers"
  npm --prefix web run -s browsers
fi
printf '\nAll checks passed.\n'
