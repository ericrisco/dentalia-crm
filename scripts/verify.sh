#!/usr/bin/env bash
# The one gate. CI runs this same script, so green here means green there.
#   scripts/verify.sh          types, lint, format, unit + integration tests, production build
#   scripts/verify.sh --e2e    the same, plus the browser journeys
#   scripts/verify.sh --fast   types, lint, format and unit tests only (no database, no build)
# It needs the npm packages and nothing else: no Docker, no network, no .env.
# When a step fails, the last lines say which one, why, and the command that repeats it alone.
set -uo pipefail
cd "$(dirname "$0")/.."

mode="${1:-}"
case "$mode" in "" | --e2e | --fast) ;; *) echo "Unknown option: $mode" >&2; exit 2 ;; esac

export NEXT_TELEMETRY_DISABLED=1 NO_COLOR=1
unset FORCE_COLOR
log="$(mktemp)"
trap 'rm -f "$log"' EXIT

step() {
  local name="$1" started=$SECONDS
  shift
  if "$@" >"$log" 2>&1; then
    echo "✓ $name ($((SECONDS - started))s)"
    return
  fi
  echo "✗ $name"
  echo
  grep -v '^[[:space:]]*$' "$log" | tail -n 60 | cut -c 1-400
  echo
  echo "FAILED: $name. Repeat it with: $*"
  exit 1
}

step "Types" npm run typecheck
step "Lint" npm run lint
step "Format (fix with: npm run format)" npm run format:check
if [ "$mode" = "--fast" ]; then
  step "Unit tests" npm run test:unit
else
  step "Tests" npm test
  step "Build" npm run build
fi
if [ "$mode" = "--e2e" ]; then E2E_SKIP_BUILD=1 step "Browser journeys" npm run test:e2e; fi
echo "All checks passed."
