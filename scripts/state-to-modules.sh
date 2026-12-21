#!/usr/bin/env bash
# Every resource now lives inside a module. A state file written by the older
# flat layout stores the same resources at the top level, so Terraform would plan
# to destroy and recreate them (for Aurora that means losing data). This prints
# the `terraform state mv` commands that rewrite the addresses in place.
#
# Usage: scripts/state-to-modules.sh [--apply]
#   run from the repository root, after `terraform init` in iac/ against the
#   state you want to migrate. Without --apply it only prints the commands.
#   Resources already under module.* and pure data sources are left alone.
set -euo pipefail
APPLY=""
[ "${1:-}" = "--apply" ] && APPLY="--apply"
cd "$(dirname "$0")/../iac"
command -v terraform >/dev/null 2>&1 || { echo "terraform is not installed" >&2; exit 1; }

LIST="${STATE_LIST_FILE:-}"
if [ -z "$LIST" ]; then
  LIST="$(mktemp)"
  terraform state list >"$LIST"
fi

moved=0
skipped=0
while IFS= read -r address; do
  [ -n "$address" ] || continue
  case "$address" in
    module.* | data.*) skipped=$((skipped + 1)); continue ;;
  esac
  type="${address%%.*}"
  rest="${address#*.}"
  name="${rest%%\[*}"
  matches="$(grep -rlE --include=main.tf "^resource \"${type}\" \"${name}\"" modules | sort || true)"
  count="$(printf '%s\n' "$matches" | grep -c . || true)"
  if [ "$count" -eq 0 ]; then
    # Declared at the top level (SSM parameters, data sources): nothing to move.
    skipped=$((skipped + 1))
    continue
  fi
  if [ "$count" -gt 1 ]; then
    echo "WARNING: ${address} is declared in more than one module (${matches}); skip it by hand" >&2
    skipped=$((skipped + 1))
    continue
  fi
  module="$(basename "$(dirname "$matches")")"
  command="terraform state mv '${address}' 'module.${module}.${address}'"
  if [ -n "$APPLY" ]; then
    echo "==> ${command}" >&2
    eval "$command"
  else
    echo "$command"
  fi
  moved=$((moved + 1))
done <"$LIST"
echo "${moved} address(es) moved, ${skipped} left alone" >&2
