#!/usr/bin/env bash
# Case matrix for the AfkBuild Enforcers red-then-green, forbidden-constructs and
# protected-files, run in a throwaway repository with a
# stub tracker CLI, so neither the real history nor Jira is touched.
#   scripts/afkbuild-enforcers/test-enforcers.sh
set -uo pipefail

dir="$(cd "$(dirname "$0")" && pwd)"
scratch="$(mktemp -d "${TMPDIR:-/tmp}/enforcer-test.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
pass=0
fail=0

# A stub `acli-comp`: prints $STUB_JSON for `jira workitem view`, fails when it is unset.
cat > "$scratch/stub-cli" <<'SH'
#!/usr/bin/env bash
[ -n "${STUB_JSON:-}" ] || exit 1
printf '%s' "$STUB_JSON"
SH
chmod +x "$scratch/stub-cli"

repo="$scratch/repo"
git -C "$scratch" init -q repo
git -C "$repo" config user.email t@example.com
git -C "$repo" config user.name t
git -C "$repo" commit -q --allow-empty -m base
base="$(git -C "$repo" rev-parse HEAD)"

# commit <subject> [body]
commit() { git -C "$repo" commit -q --allow-empty --no-verify -m "$1" ${2:+-m "$2"}; }
reset_branch() { git -C "$repo" reset -q --hard "$base"; }

# check <want: 0|1|2> <label> <enforcer> [env...]
check() {
  local want="$1" label="$2" enforcer="$3" got
  shift 3
  (cd "$repo" && env AFKBUILD_TICKET=COMP-9 AFKBUILD_BASE="$base" \
    AFKBUILD_TRACKER_CLI="$scratch/stub-cli" "$@" "$BASH" "$dir/$enforcer") >"$scratch/out" 2>&1
  got=$?
  if [ "$got" = "$want" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] want exit %s, got %s\n' "$label" "$want" "$got"
    sed 's/^/      /' "$scratch/out"
  fi
}

adf() { printf '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"%s"}]}]}' "$1"; }
ticket() { printf '{"fields":{"description":%s,"comment":{"comments":[%s]}}}' "$(adf "$1")" "${2:+{\"body\":$(adf "$2")\}}"; }

# --- red-then-green ---
reset_branch; commit "fix(COMP-9): guard null" "Why."
check 0 "description asks for nothing" red-then-green.sh STUB_JSON="$(ticket 'Fix the null.')"
check 1 "asked, recorded nowhere" red-then-green.sh STUB_JSON="$(ticket 'Proven by a red-then-green mutation.')"
check 0 "asked, recorded in a ticket comment" red-then-green.sh \
  STUB_JSON="$(ticket 'Proven by a red-then-green mutation.' 'Mutation applied: the test failed, then passed.')"
commit "test(COMP-9): pin the guard" "Mutation: dropped the null check; NullGuardTest failed, passes restored."
check 0 "asked, recorded in a scoped commit body" red-then-green.sh STUB_JSON="$(ticket 'Red then green, please.')"
reset_branch; commit "test(COMP-90): pin another guard" "Mutation recorded for the other ticket."
check 1 "a record on another ticket's commit does not count" red-then-green.sh STUB_JSON="$(ticket 'red-then-green proof required')"
check 2 "tracker unreachable" red-then-green.sh STUB_JSON=
check 2 "tracker CLI unset" red-then-green.sh AFKBUILD_TRACKER_CLI=

# put <path> <content> <subject>: write a file and commit it
put() {
  mkdir -p "$repo/$(dirname "$1")"
  printf '%s\n' "$2" >"$repo/$1"
  git -C "$repo" add -A && git -C "$repo" commit -q --no-verify -m "$3" -m "Why."
}
drop() { git -C "$repo" rm -q "$1" && git -C "$repo" commit -q --no-verify -m "$2" -m "Why."; }
# A base that already holds the protected files, so editing one is a modification.
reset_branch
put .claude/workflows/AfkBuild.js "spliced" "chore(COMP-1): vendor"
put .claude/skills/atlassian-cli/SKILL.md "vendored" "chore(COMP-1): vendor"
put src/test/java/OldBrowserE2EIT.java "class OldBrowserE2EIT {}" "test(COMP-1): legacy suite"
base="$(git -C "$repo" rev-parse HEAD)"

# --- forbidden-constructs ---
J=svc/src/main/java/org/x/audit/AuditService.java
reset_branch; put "$J" "package org.x.audit;
import org.x.audit.internal.persistence.AuditRow;
/// Uses [\`AuditRow\`][AuditRow]." "feat(COMP-9): audit service"
check 0 "own module's internal, markdown link form" forbidden-constructs.sh
put "$J" "package org.x.audit;
import org.x.participant.internal.persistence.Participant;" "feat(COMP-9): reach into participant"
check 1 "another module's internal import" forbidden-constructs.sh
put "$J" "package org.x.audit;
import org.x.participant.ParticipantService;" "refactor(COMP-9): go through the seam"
check 0 "repaired by a new commit" forbidden-constructs.sh
reset_branch; put svc/src/test/java/org/x/audit/AuditIT.java "package org.x.audit;
import org.x.participant.internal.persistence.Participant;" "test(COMP-9): audit IT"
check 0 "tests may import internals" forbidden-constructs.sh
reset_branch; put "$J" "package org.x.audit;
/// See {@link Foo}." "docs(COMP-9): document"
check 1 "{@link in a /// comment" forbidden-constructs.sh
reset_branch; put "$J" "package org.x.audit;
/** See {@link Foo}. */" "docs(COMP-9): document"
check 0 "{@link in a classic javadoc" forbidden-constructs.sh
V=portal/src/Card.vue
reset_branch; put "$V" '<div class="text-meta rounded-card h-(--control-h) data-[open=true]:block"/>' "feat(COMP-9): card"
check 0 "semantic classes, a CSS-variable value and a variant" forbidden-constructs.sh
put "$V" '<div class="text-[13px] rounded-card"/>' "feat(COMP-9): card size"
check 1 "a Tailwind arbitrary value" forbidden-constructs.sh
reset_branch; put "$V" '<div class="text-[13px]"/>' "feat(COMP-90): another ticket's card"
check 0 "another ticket's line does not count" forbidden-constructs.sh
put "$V" '<div class="text-[13px]"/>
<p class="p-[3px]"/>' "feat(COMP-9): add a paragraph"
check 1 "the ticket's own line on a file another ticket touched" forbidden-constructs.sh
check 2 "base not a commit" forbidden-constructs.sh AFKBUILD_BASE=deadbeef

# --- protected-files ---
reset_branch; put src/Main.java "class Main {}" "feat(COMP-9): main"
check 0 "nothing protected touched" protected-files.sh
put .claude/workflows/AfkBuild.js "hand-edited" "fix(COMP-9): patch the harness"
check 1 "hand edit of AfkBuild.js" protected-files.sh
put .claude/workflows/AfkBuild.js "spliced" "fix(COMP-9): restore the harness"
check 0 "restored by a new commit" protected-files.sh
reset_branch; put .claude/skills/atlassian-cli/SKILL.md "edited" "docs(COMP-9): tweak the skill"
check 1 "hand edit of the vendored atlassian-cli skill" protected-files.sh
reset_branch; put .claude/skills/atlassian-cli/SKILL.md "re-synced" "chore(COMP-9): re-sync atlassian-cli"
check 0 "a re-sync commit" protected-files.sh
reset_branch; put .claude/workflows/AfkBuild.js "re-spliced" "chore(COMP-9): re-vendor AfkBuild at abc123"
check 0 "a re-vendor commit" protected-files.sh
reset_branch; put .claude/workflows/AfkBuild.js "re-spliced" "chore(COMP-1017): bump the harness"
check 0 "AfkBuild.js under COMP-1017" protected-files.sh AFKBUILD_TICKET=COMP-1017
reset_branch; put .claude/skills/atlassian-cli/SKILL.md "edited" "chore(COMP-1017): tweak the skill"
check 1 "COMP-1017 does not license the atlassian-cli skill" protected-files.sh AFKBUILD_TICKET=COMP-1017
reset_branch; put .claude/workflows/AfkBuild.js "hand-edited" "fix(COMP-90): another ticket's edit"
check 0 "another ticket's edit does not count" protected-files.sh
reset_branch; put src/test/java/OldBrowserE2EIT.java "class OldBrowserE2EIT { int x; }" "test(COMP-9): extend a legacy suite"
check 0 "editing an existing tier-4 suite" protected-files.sh
reset_branch; put src/test/java/NewBrowserE2EIT.java "class NewBrowserE2EIT {}" "test(COMP-9): new suite"
check 1 "new tier-4 suite the ticket does not name" protected-files.sh STUB_JSON="$(ticket 'Show the list.')"
check 0 "new tier-4 suite the ticket names" protected-files.sh \
  STUB_JSON="$(ticket 'Admitted: NewBrowserE2EIT proves the real IdP redirect.')"
check 2 "new tier-4 suite, tracker unreachable" protected-files.sh STUB_JSON=
drop src/test/java/NewBrowserE2EIT.java "test(COMP-9): prove it in tier 2 instead"
check 0 "new tier-4 suite deleted again" protected-files.sh STUB_JSON=

printf 'afkbuild enforcers: %d passed, %d failed\n' "$pass" "$fail"
[ "$fail" -eq 0 ]
