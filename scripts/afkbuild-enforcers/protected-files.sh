#!/usr/bin/env bash
# AfkBuild Enforcer `protected-files`: this ticket's commits leave alone what the write-time
# guards protect. Those guards are Claude PreToolUse hooks, which a write through another
# tool slips past; this measures what actually landed on the branch.
#   vendored   .claude/workflows/AfkBuild.js and .claude/skills/atlassian-cli/** are
#              generated or vendored (.claude/hooks/guard-generated-files.sh). Allowed when
#              every commit of the ticket that touches one is a re-vendor commit
#              (`chore(<KEY>): re-vendor …` or `… re-sync …`), and AfkBuild.js additionally
#              under COMP-1017, the ticket that owns its vendoring.
#   tier-4     a new *BrowserE2EIT.java (.claude/hooks/guard-browser-e2e-tier.sh, ADR-00023).
#              Allowed when the ticket's description names that class: the human approval
#              the guard asks for, written where an agent does not write.
#
# Scope: the non-merge commits in AFKBUILD_BASE..HEAD whose subject is scoped to the ticket;
# the integration branch's other tickets and merges of main do not count. A protected file
# counts only while it still differs from AFKBUILD_BASE, so a new commit restoring it repairs
# the red.
#
# Contract (afkbuild decision 0008): exit 0 clean, 1 red, 2 could not measure.
#   AFKBUILD_TICKET       the ticket key, e.g. COMP-42
#   AFKBUILD_BASE         the commit the ticket's branch was cut from
#   AFKBUILD_TRACKER_CLI  the tracker CLI (acli-comp); read only when a new tier-4 suite is found
# Run from the worktree root.
set -uo pipefail

key="${AFKBUILD_TICKET:-}"
base="${AFKBUILD_BASE:-}"
cli="${AFKBUILD_TRACKER_CLI:-}"
if [ -z "$key" ] || [ -z "$base" ]; then
  echo "could not run: AFKBUILD_TICKET and AFKBUILD_BASE must both be set" >&2
  exit 2
fi
if ! git rev-parse --verify --quiet "${base}^{commit}" >/dev/null; then
  echo "could not run: AFKBUILD_BASE '$base' is not a commit in this repository" >&2
  exit 2
fi

scope_re="^[a-z]+\\(${key}([[:space:]]*;[^)]*)?\\)!?: "
revendor_re="^[a-z]+\\(${key}([[:space:]]*;[^)]*)?\\)!?: re-(vendor|sync)( |$)"
vendored_re='^\.claude/(workflows/AfkBuild\.js|skills/atlassian-cli/)'

violations=()
seen=" "
new_suites=()
while read -r sha; do
  subject="$(git log -1 --format=%s "$sha")"
  grep -qE "$scope_re" <<<"$subject" || continue
  while IFS=$'\t' read -r status path; do
    [ -n "$path" ] || continue
    if grep -qE "$vendored_re" <<<"$path"; then
      grep -qE "$revendor_re" <<<"$subject" && continue
      [ "$path" = .claude/workflows/AfkBuild.js ] && [ "$key" = COMP-1017 ] && continue
      case "$seen" in *" $path "*) continue ;; esac
      seen="$seen$path "
      git diff --quiet "$base" HEAD -- "$path" && continue
      violations+=("$path: vendored file changed by $(git log -1 --format=%h "$sha") \"$subject\"
    Fix it at its source and re-vendor (scripts/vendor-afkbuild.sh --write / vendor-into-repo.sh),
    or restore it from ${base:0:12} in a new commit.")
    elif [ "$status" = A ] && [[ "$path" == *BrowserE2EIT.java ]]; then
      git cat-file -e "$base:$path" 2>/dev/null && continue
      git cat-file -e "HEAD:$path" 2>/dev/null || continue
      new_suites+=("$path")
    fi
  done < <(git show --no-renames --name-status --format= "$sha")
done < <(git rev-list --no-merges "${base}..HEAD")

if [ "${#new_suites[@]}" -gt 0 ]; then
  if [ -z "$cli" ]; then
    echo "could not run: a new *BrowserE2EIT needs the ticket read, and AFKBUILD_TRACKER_CLI is unset" >&2
    exit 2
  fi
  if ! description="$("$cli" jira workitem view "$key" --fields description --json 2>/dev/null)"; then
    echo "could not run: '$cli jira workitem view $key' failed" >&2
    exit 2
  fi
  for path in $(printf '%s\n' "${new_suites[@]}" | sort -u); do
    class="$(basename "$path" .java)"
    grep -qw "$class" <<<"$description" && continue
    violations+=("$path: new tier-4 browser suite, and $key's description does not name $class
    Prove the behaviour in tier 2 (vitest on the mock seam, bdi-core/docs/agents/test-tiers.md) and delete
    the suite in a new commit. A human admits a tier-4 suite by naming it in the ticket.")
  done
fi

if [ "${#violations[@]}" -eq 0 ]; then
  echo "clean: $key's commits in ${base:0:12}..HEAD leave the protected files alone"
  exit 0
fi
echo "$key's commits touch ${#violations[@]} protected file(s):"
printf '%s\n' "${violations[@]}"
exit 1
