#!/usr/bin/env bash
# The git pre-commit hook and the Claude Code tool-call guard must take their
# bare-ticket-tag verdicts from one matcher, .githooks/lib/bare-ticket-tag.sh.
# Each case mutates a copy of that file and shows both hooks change their
# verdict together; a hook that kept its own copy of the pattern or the
# extension list would not move.
#   .githooks/tests/test-bare-ticket-tag-matcher.sh
set -uo pipefail

repo_root="$(cd "$(dirname "$0")/../.." && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/tag-matcher-test.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
pass=0
fail=0

# sandbox <sed-script> -> both hooks, laid out as in the repo, sharing a copy of
# the matcher with <sed-script> applied to it.
sandbox() {
  local sb="$scratch/sb$((pass + fail))"
  mkdir -p "$sb/.githooks/lib" "$sb/.claude/hooks"
  cp "$repo_root/.githooks/pre-commit" "$sb/.githooks/"
  cp "$repo_root/.claude/hooks/guard-bare-ticket-tag.sh" "$sb/.claude/hooks/"
  sed -E "$1" "$repo_root/.githooks/lib/bare-ticket-tag.sh" > "$sb/.githooks/lib/bare-ticket-tag.sh"
  printf '%s\n' "$sb"
}

# verdicts <sandbox> <path> <line> -> "guard:<deny|allow> commit:<fail|pass>" for
# one line written to <path>.
verdicts() {
  local sb="$1" path="$2" line="$3" r="$1/repo" guard commit out
  out="$(jq -cn --arg f "$path" --arg c "$line" '{tool_name: "Write", tool_input: {file_path: $f, content: $c}}' \
    | "$BASH" "$sb/.claude/hooks/guard-bare-ticket-tag.sh")"
  if grep -q '"permissionDecision": *"deny"' <<<"$out"; then guard=deny; else guard=allow; fi
  rm -rf "$r"; git init -q "$r"
  mkdir -p "$(dirname "$r/$path")"; printf '%s\n' "$line" > "$r/$path"; git -C "$r" add "$path"
  if (cd "$r" && "$BASH" "$sb/.githooks/pre-commit" >/dev/null 2>&1); then commit=pass; else commit=fail; fi
  printf 'guard:%s commit:%s\n' "$guard" "$commit"
}

# expect <label> <want> <sandbox> <path> <line>
expect() {
  local got
  got="$(verdicts "$3" "$4" "$5")"
  if [ "$got" = "$2" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] want %s, got %s\n' "$1" "$2" "$got"
  fi
}

both_reject='guard:deny commit:fail'
both_accept='guard:allow commit:pass'

sb="$(sandbox 's/^//')"
expect "unchanged matcher, tag in Java" "$both_reject" "$sb" svc/A.java '// COMP-42: why'
expect "unchanged matcher, other key" "$both_accept" "$sb" svc/A.java '// ACME-42: why'

sb="$(sandbox "s/^(ticket_tag_source_ext=')java\|/\1/")"
expect "java dropped from the source extensions" "$both_accept" "$sb" svc/A.java '// COMP-42: why'
expect "java dropped, ts still source" "$both_reject" "$sb" svc/a.ts '// COMP-42: why'

sb="$(sandbox "s/^ticket_tag_key='COMP'/ticket_tag_key='ACME'/")"
expect "key changed, old key no longer a tag" "$both_accept" "$sb" svc/A.java '// COMP-42: why'
expect "key changed, new key is a tag" "$both_reject" "$sb" svc/A.java '// ACME-42: why'

sb="$(sandbox "s/'ticket-tag-ok'/'tag-allowed'/")"
expect "escape hatch renamed, old spelling rejected" "$both_reject" "$sb" svc/A.java '// COMP-42 ticket-tag-ok'
expect "escape hatch renamed, new spelling accepted" "$both_accept" "$sb" svc/A.java '// COMP-42 tag-allowed'

# The vendored AfkBuild workflow is generated from the afkbuild repository, which
# cites its own measurements by ticket; a re-vendor rewrites it wholesale.
sb="$(sandbox 's/^//')"
expect "vendored workflow is not judged" "$both_accept" "$sb" .claude/workflows/AfkBuild.js 'duration: "~5 s (COMP-861)"'
expect "other .claude script still judged" "$both_reject" "$sb" .claude/hooks/a.js '// COMP-42: why'

sb="$(sandbox 's#^ *\.claude/workflows/\* \| \*/\.claude/workflows/\*\) return 1 ;;$##')"
expect "exemption removed, vendored workflow judged again" "$both_reject" "$sb" .claude/workflows/AfkBuild.js 'duration: "~5 s (COMP-861)"'

printf 'bare-ticket-tag matcher: %d/%d\n' "$pass" "$((pass + fail))"
[ "$fail" -eq 0 ]
