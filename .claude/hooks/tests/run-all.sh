#!/usr/bin/env bash
# Runs every hook case matrix — the Claude Code hooks here and the git hooks in
# .githooks/tests — and exits non-zero if any case fails.
#   .claude/hooks/tests/run-all.sh
set -uo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
repo="$(cd "$dir/../../.." && pwd)"
rc=0
for t in "$dir"/test-*.sh "$repo"/.githooks/tests/test-*.sh; do
  bash "$t" || rc=1
done
exit "$rc"
