#!/usr/bin/env bash
# AfkBuild Enforcer `red-then-green`: a ticket whose description asks for a
# red-then-green proof has that proof recorded somewhere the run can reach
# before review — a ticket comment, or the body of a commit scoped to the
# ticket on this branch. Close-out writes the first ticket comment, so the
# commit body is where an implementing agent records it mid-run. AfkBuild
# measures on the integration branch, where a merged commit cannot be reworded,
# so a repair there is a new commit, never a rewrite.
#
# Contract (afkbuild decision 0008): exit 0 clean, non-zero red; what it prints
# is the finding. Exit 2 means it could not measure (tracker unreachable, ...).
#   AFKBUILD_TICKET       the ticket key, e.g. COMP-42
#   AFKBUILD_BASE         the commit the ticket's branch was cut from
#   AFKBUILD_TRACKER_CLI  the tracker CLI (acli-comp)
# Run from the worktree root.
set -uo pipefail

key="${AFKBUILD_TICKET:-}"
base="${AFKBUILD_BASE:-}"
cli="${AFKBUILD_TRACKER_CLI:-}"
if [ -z "$key" ] || [ -z "$base" ] || [ -z "$cli" ]; then
  echo "could not run: AFKBUILD_TICKET, AFKBUILD_BASE and AFKBUILD_TRACKER_CLI must all be set" >&2
  exit 2
fi
if ! git rev-parse --verify --quiet "${base}^{commit}" >/dev/null; then
  echo "could not run: AFKBUILD_BASE '$base' is not a commit in this repository" >&2
  exit 2
fi

ticket_json="$(mktemp "${TMPDIR:-/tmp}/rtg.XXXXXX")"
trap 'rm -f "$ticket_json"' EXIT
if ! "$cli" jira workitem view "$key" --fields description,comment --json >"$ticket_json" 2>/dev/null; then
  echo "could not run: '$cli jira workitem view $key' failed" >&2
  exit 2
fi

# Prints "asks=<0|1> recorded=<0|1>" from the ticket's description and comments.
verdict="$(python3 -I - "$ticket_json" <<'PY'
import json, re, sys
asks_re = re.compile(r"red[- ]then[- ]green", re.I)
record_re = re.compile(r"red[- ]then[- ]green|mutation|mutant", re.I)
def text(n):
    if isinstance(n, dict):
        return (n.get("text") or "") + " ".join(text(c) for c in n.get("content", []))
    if isinstance(n, list):
        return " ".join(text(c) for c in n)
    return n if isinstance(n, str) else ""
fields = json.load(open(sys.argv[1])).get("fields", {})
asks = bool(asks_re.search(text(fields.get("description"))))
comments = (fields.get("comment") or {}).get("comments", [])
recorded = any(record_re.search(text(c.get("body"))) for c in comments)
print(f"asks={int(asks)} recorded={int(recorded)}")
PY
)" || { echo "could not run: could not parse the ticket JSON" >&2; exit 2; }

case "$verdict" in
  asks=0*) echo "clean: $key's description asks for no red-then-green proof"; exit 0 ;;
  *recorded=1) echo "clean: $key has a ticket comment recording the red-then-green proof"; exit 0 ;;
esac

scope_re="^[a-z]+\\(${key}([[:space:]]*;[^)]*)?\\)!?: "
while read -r sha; do
  git log -1 --format=%s "$sha" | grep -qE "$scope_re" || continue
  if git log -1 --format=%b "$sha" | grep -qiE 'red[- ]then[- ]green|mutation|mutant'; then
    echo "clean: $(git log -1 --format='%h' "$sha") records the red-then-green proof in its body"
    exit 0
  fi
done < <(git rev-list --no-merges "${base}..HEAD")

echo "$key's description asks for a red-then-green proof, and neither a ticket comment nor"
echo "a commit body scoped to $key in ${base:0:12}..HEAD records one."
echo "Apply the mutation the ticket names, watch the guard fail, and restore it. Record that"
echo "in a new commit scoped to $key (--allow-empty if nothing else changes): the mutation"
echo "applied, the failing test and its failure line, and that it passes once restored."
exit 1
