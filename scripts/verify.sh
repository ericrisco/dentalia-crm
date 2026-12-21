#!/usr/bin/env bash
# The one gate. CI runs this same script, so green here means green there.
#   scripts/verify.sh          types, lint, format, unit + integration tests, production build
#   scripts/verify.sh --e2e    the same, plus the browser journeys
#   scripts/verify.sh --fast   types, lint, format and unit tests only (a few seconds, no database)
set -euo pipefail
cd "$(dirname "$0")/.."

mode="${1:-}"
case "$mode" in "" | --e2e | --fast) ;; *) echo "Unknown option: $mode" >&2; exit 2 ;; esac

step() {
  local name="$1" started=$SECONDS
  shift
  printf '\n▸ %s\n' "$name"
  "$@"
  printf '✓ %s (%ss)\n' "$name" "$((SECONDS - started))"
}

step "Types" npm run --silent typecheck
step "Lint" npm run --silent lint
step "Format" npm run --silent format:check
if [ "$mode" = "--fast" ]; then
  step "Unit tests" npm run --silent test:unit
else
  step "Tests" npm test --silent
  step "Build" npm run --silent build
fi
if [ "$mode" = "--e2e" ]; then step "Browser journeys" npm run --silent test:e2e; fi
printf '\nAll checks passed.\n'
