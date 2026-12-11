#!/usr/bin/env bash
# The workflow step around check-nightly-green-or-explained.sh: runs the gate, publishes a
# sanitised verdict and summary, and fails unless the gate is green.
#
# Usage: nightly-gate-step.sh      (no arguments)
#
# Exit 0 only when the gate exited 0; exit 1 on anything else, a gate that answered something
# this step does not know included. Writes `verdict=green|red|none` and a multi-line `summary`
# to $GITHUB_OUTPUT, and the summary to $GITHUB_STEP_SUMMARY, when those are set. The gate's
# own output goes to the log. The gate is always the one beside this script: no variable or
# argument names another.
set -uo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
. "$here/lib/summary-markdown.sh"

publish_none() {
  [ -z "${GITHUB_OUTPUT:-}" ] || printf 'verdict=none\n' >>"$GITHUB_OUTPUT"
  [ -z "${GITHUB_STEP_SUMMARY:-}" ] || printf '### Nightly gate: none\n\n%s\n' "$1" >>"$GITHUB_STEP_SUMMARY"
  printf '%s\n' "$1" >&2
}

# The log echoes untrusted ids, so workflow commands are switched off around it with a token
# nobody can guess. Without a token the gate is not run and nothing is printed.
if ! stop_hex="$(sm_random_hex)"; then
  publish_none "no random stop token could be made, so the gate was not run"
  exit 1
fi
stop_token="stop_$stop_hex"

out="$("$here/check-nightly-green-or-explained.sh" 2>&1)"
gate_status=$?
printf '::stop-commands::%s\n%s\n::%s::\n' "$stop_token" "$out" "$stop_token"

case "$gate_status" in
  0) verdict=green; status=0 ;;
  1) verdict=red; status=1 ;;
  *) verdict=none; status=1 ;;
esac

# The gate's reason lines: its output without the verdict line, up to the failed tests block.
reason="$(printf '%s\n' "$out" | sed '/^verdict:/d' | awk '/^failed tests:/ { exit } { print }' | head -n 5)"
failed="$(printf '%s\n' "$out" | awk '
  /^failed tests:/ { in_failed = 1; next }
  in_failed && /^  / { sub(/^  /, ""); print; next }
  in_failed { exit }
')"

summary="### Nightly gate: $verdict"$'\n'
while IFS= read -r line; do
  [ -n "$line" ] || continue
  summary+=$'\n'"$(sm_escape "$line")"$'\n'
done <<<"$reason"
if [ -n "$failed" ]; then
  summary+=$'\n'"Failed tests:"$'\n\n'"$(printf '%s\n' "$failed" | sm_id_list)"$'\n'
fi

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  printf 'verdict=%s\n' "$verdict" >>"$GITHUB_OUTPUT"
  if ! sm_output_multiline "$GITHUB_OUTPUT" summary "$summary"; then
    printf 'verdict=none\n' >>"$GITHUB_OUTPUT"
    echo "the summary could not be written as an output" >&2
    status=1
  fi
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  printf '%s\n' "$summary" >>"$GITHUB_STEP_SUMMARY"
fi

exit "$status"
