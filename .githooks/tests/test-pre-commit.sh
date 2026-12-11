#!/usr/bin/env bash
# Case matrix for .githooks/pre-commit, run against a throwaway repository so the
# real index is never touched. The frontend-syntax cases need the webui's
# node_modules; without it they are reported as skipped, not passed.
#   .githooks/tests/test-pre-commit.sh
set -uo pipefail

# The cases that commit through git also run commit-msg, which asks an agent's
# commit for a body and reads "agent" from these variables. The fixture commits
# are subject-only, so the verdicts must not depend on who runs the suite.
unset CLAUDECODE AI_AGENT

src="$(cd "$(dirname "$0")/.." && pwd)"
repo_root="$(cd "$src/.." && pwd)"
webui="asr-participant-portal/src/main/webui"
node_modules="$(cd "$repo_root/$webui" 2>/dev/null && pwd -P)/node_modules"
[ -e "$node_modules/typescript" ] || node_modules=""

scratch="$(mktemp -d "${TMPDIR:-/tmp}/pre-commit-test.XXXXXX")"
trap 'rm -rf "$scratch"' EXIT
pass=0
fail=0
skipped=0

# fresh_repo -> a repo with one base commit, the hook, and the syntax checker.
fresh_repo() {
  local r="$scratch/r$((pass + fail + skipped))"
  mkdir -p "$r/$webui/scripts" "$r/$webui/src"
  git -C "$r" init -q
  git -C "$r" config user.email t@example.com
  git -C "$r" config user.name t
  cp "$repo_root/$webui/scripts/check-syntax.mjs" "$r/$webui/scripts/"
  [ -n "$node_modules" ] && ln -s "$node_modules" "$r/$webui/node_modules"
  printf 'node_modules\n' > "$r/.gitignore"
  git -C "$r" add .gitignore "$webui/scripts" && git -C "$r" commit -qm base
  printf '%s\n' "$r"
}

# check <want: pass|fail> <label> <repo>
check() {
  local want="$1" label="$2" r="$3" got
  if (cd "$r" && "$BASH" "$src/pre-commit" >"$scratch/out" 2>&1); then got=pass; else got=fail; fi
  if [ "$got" = "$want" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] want %s, got %s\n' "$label" "$want" "$got"
    sed 's/^/      /' "$scratch/out"
  fi
}

# branch_with <repo> <branch> <path> <printf-content> -> a branch off the base
# commit that adds one file, committed without hooks, then back on the base.
branch_with() {
  local r="$1" b="$2" p="$3" c="$4" base
  base="$(git -C "$r" symbolic-ref --short HEAD)"
  git -C "$r" switch -q -c "$b"
  printf "$c" > "$r/$p"
  git -C "$r" add "$p" && git -C "$r" commit -q --no-verify -m "$b"
  git -C "$r" switch -q "$base"
}

# conflicted_merge <repo> -> a merge stopped on a conflict in src/c.ts.
conflicted_merge() {
  local r="$1" f="$webui/src/c.ts"
  printf 'export const c = 0\n' > "$r/$f"; git -C "$r" add "$f" && git -C "$r" commit -q --no-verify -m c0
  branch_with "$r" side "$f" 'export const c = 2\n'
  printf 'export const c = 1\n' > "$r/$f"; git -C "$r" commit -q --no-verify -am c1
  git -C "$r" merge -q side >/dev/null 2>&1 || true
}

# merge_check <want: pass|fail> <label> <repo> <git args...> -> runs git with
# this repo's hooks installed, so git decides which hook fires.
merge_check() {
  local want="$1" label="$2" r="$3" got
  shift 3
  git -C "$r" config core.hooksPath "$src"
  if git -C "$r" "$@" >"$scratch/out" 2>&1; then got=pass; else got=fail; fi
  if [ "$got" = "$want" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] want %s, got %s\n' "$label" "$want" "$got"
    sed 's/^/      /' "$scratch/out"
  fi
}

# A PATH holding every tool the hook calls except mvn. Built from symlinks,
# because on a nix machine mvn and git live in the same profile directory.
no_mvn_bin="$scratch/no-mvn-bin"
mkdir -p "$no_mvn_bin"
for tool in git grep sed awk paste cut sort dirname; do
  ln -s "$(command -v "$tool")" "$no_mvn_bin/$tool"
done

# check_without_mvn <want: pass|fail> <label> <repo> [VAR=value ...] -> the
# hook run with no mvn on PATH, plus any extra environment.
check_without_mvn() {
  local want="$1" label="$2" r="$3" got
  shift 3
  if (cd "$r" && env PATH="$no_mvn_bin" "$@" "$BASH" "$src/pre-commit" >"$scratch/out" 2>&1); then
    got=pass
  else
    got=fail
  fi
  if [ "$got" = "$want" ]; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] want %s, got %s\n' "$label" "$want" "$got"
    sed 's/^/      /' "$scratch/out"
  fi
}

# java_module <repo> <dir> <pom-content> -> a module with one staged Java file.
java_module() {
  local r="$1" d="$2"
  mkdir -p "$r/$d/src/main/java"
  printf '%s\n' "$3" > "$r/$d/pom.xml"
  printf 'class A {}\n' > "$r/$d/src/main/java/A.java"
  git -C "$r" add "$d"
}

needs_node() {
  if [ -z "$node_modules" ]; then skipped=$((skipped + 1)); return 1; fi
}

# put_file <repo> <path> <printf-content> -> the file written and staged.
put_file() {
  mkdir -p "$(dirname "$1/$2")"
  printf '%b' "$3" > "$1/$2"
  git -C "$1" add "$2"
}

# commit_file <repo> <path> <printf-content> -> the file committed without hooks.
commit_file() {
  put_file "$@" && git -C "$1" commit -q --no-verify -m "$2"
}

# expect_out <label> <text> -> the last check's output holds <text> verbatim.
expect_out() {
  if grep -qF -- "$2" "$scratch/out"; then
    pass=$((pass + 1))
  else
    fail=$((fail + 1))
    printf '  FAIL [%s] output lacks: %s\n' "$1" "$2"
    sed 's/^/      /' "$scratch/out"
  fi
}

# tag_conflict <repo> <side-line> -> a merge stopped on a conflict in svc/C.java,
# whose incoming side also adds svc/T.java carrying a tag.
tag_conflict() {
  local r="$1"
  commit_file "$r" svc/C.java 'int c = 0;\n'
  git -C "$r" switch -q -c side
  put_file "$r" svc/C.java "$2\n"; put_file "$r" svc/T.java '// COMP-9: from the merged branch\n'
  git -C "$r" commit -q --no-verify -m side
  git -C "$r" switch -q -
  commit_file "$r" svc/C.java 'int c = 1;\n'
  git -C "$r" merge -q side >/dev/null 2>&1 || true
}

# --- stray artefacts ---
r="$(fresh_repo)"; ln -s /nowhere "$r/node_modules"; git -C "$r" add -f node_modules
check fail "node_modules symlink" "$r"
r="$(fresh_repo)"; echo x > "$r/build.log"; git -C "$r" add -f build.log
check fail "build log" "$r"
r="$(fresh_repo)"; echo x > "$r/test_output.txt"; git -C "$r" add -f test_output.txt
check fail "captured test output" "$r"
r="$(fresh_repo)"; echo 1 > "$r/quarkus.pid"; git -C "$r" add -f quarkus.pid
check fail "pid file" "$r"
r="$(fresh_repo)"; echo x > "$r/A.java.orig"; git -C "$r" add -f A.java.orig
check fail "merge leftover .orig" "$r"
r="$(fresh_repo)"; mkdir -p "$r/svc/src/test/resources"; echo x > "$r/svc/src/test/resources/app.log"
git -C "$r" add svc
check pass "log fixture under src/test/resources" "$r"
r="$(fresh_repo)"; echo x > "$r/README.md"; git -C "$r" add README.md
check pass "ordinary file" "$r"

# --- java formatting without mvn: fail loud, never skip silently ---
r="$(fresh_repo)"; java_module "$r" svc '<plugin><artifactId>spotless-maven-plugin</artifactId></plugin>'
check_without_mvn fail "no mvn, Java staged in a spotless module" "$r"
r="$(fresh_repo)"; java_module "$r" svc '<plugin><artifactId>spotless-maven-plugin</artifactId></plugin>'
check_without_mvn pass "no mvn, spotless check skipped on purpose" "$r" PRECOMMIT_SKIP_SPOTLESS=1
r="$(fresh_repo)"; java_module "$r" lib '<project/>'
check_without_mvn pass "no mvn, Java staged in a module without spotless" "$r"
r="$(fresh_repo)"; echo x > "$r/README.md"; git -C "$r" add README.md
check_without_mvn pass "no mvn, no Java staged" "$r"

# --- bare ticket tags: whatever wrote the line, the staged diff shows it ---
r="$(fresh_repo)"; commit_file "$r" svc/A.java '// keeps the order\nclass A {}\n'
(cd "$r" && perl -0pi -e 's/keeps the order\n/keeps the order (COMP-42)\n/' svc/A.java); git -C "$r" add svc/A.java
check fail "tag written by perl -0pi" "$r"
expect_out "rejection names file, line number and line" "svc/A.java:1: // keeps the order (COMP-42)"
r="$(fresh_repo)"; mkdir -p "$r/svc"
(cd "$r" && python3 -c 'import pathlib; pathlib.Path("svc/b.ts").write_text("export const b = 1\n// COMP-42: why b\n")')
git -C "$r" add svc/b.ts
check fail "tag written by python3 write_text" "$r"
expect_out "rejection names the second line" "svc/b.ts:2: // COMP-42: why b"
r="$(fresh_repo)"; commit_file "$r" svc/A.java '// COMP-42: old words\nclass A {}\n'
put_file "$r" svc/A.java '// COMP-42: new words\nclass A {}\n'
check fail "reworded line keeps its tag" "$r"
r="$(fresh_repo)"; commit_file "$r" svc/A.java '// COMP-42: kept\nint a;\n'
put_file "$r" svc/A.java '// COMP-42: kept\nint b;\n'
check pass "tag on a line the commit does not touch" "$r"
r="$(fresh_repo)"; commit_file "$r" svc/A.java '// COMP-42: moved\n'; git -C "$r" mv svc/A.java svc/B.java
check pass "renamed file keeps its tag" "$r"
r="$(fresh_repo)"; commit_file "$r" svc/A.java '// COMP-42: gone\n'; git -C "$r" rm -q svc/A.java
check pass "deleted file carried a tag" "$r"
r="$(fresh_repo)"; put_file "$r" svc/a.properties '# COMP-7: the cookie max-age\n'
check fail ".properties is source" "$r"
r="$(fresh_repo)"; put_file "$r" svc/a.spec.ts "register('(COMP-1)') // ticket-tag-ok\n"
check pass "escape hatch" "$r"
r="$(fresh_repo)"; put_file "$r" db/002.yaml '- changeSet:\n    author: COMP-714\n'
check pass "Liquibase changeset author" "$r"
r="$(fresh_repo)"; put_file "$r" db/003.sql '--changeset COMP-714:seed-rows\n'
check pass "Liquibase formatted-SQL changeset header" "$r"
r="$(fresh_repo)"; put_file "$r" test-automation/tests/a.test.ts "test('COMP-22-02: corrects a detail', () => {})\n"
check pass "scenario id under test-automation" "$r"
r="$(fresh_repo)"; put_file "$r" svc/a.spec.ts "test('COMP-22-02: corrects a detail', () => {})\n"
check fail "scenario-id shape outside test-automation" "$r"
r="$(fresh_repo)"; put_file "$r" docs/x.md 'Decided under COMP-12.\n'; put_file "$r" x.adoc 'COMP-12\n'
put_file "$r" scripts/x.sh '# COMP-12: fixture\n'
check pass "docs and shell scripts are not source" "$r"
r="$(fresh_repo)"; put_file "$r" svc/a.ts "const id = 'XCOMP-12'\n"
check pass "longer token is not a ticket" "$r"
r="$(fresh_repo)"; put_file "$r" 'svc/a b.java' '// COMP-42: why\n'
check fail "path with a space, which git ends with a tab" "$r"
expect_out "rejection names the spaced path" "svc/a b.java:1: // COMP-42: why"
r="$(fresh_repo)"; put_file "$r" 'svc/a"b.java' '// COMP-42: why\n'
check fail "path git quotes" "$r"
expect_out "rejection names the unquoted path" 'svc/a"b.java:1: // COMP-42: why'
r="$(fresh_repo)"; printf '*.java diff=drop1\n' > "$r/.gitattributes"; git -C "$r" config diff.drop1.textconv 'sed 1d'
put_file "$r" svc/A.java 'class A {}\n// COMP-42: why\n'
check fail "textconv driver on a source file" "$r"
r="$scratch/initial"; git init -q "$r"; put_file "$r" svc/A.java '// COMP-3: first\n'
check fail "initial commit, no HEAD yet" "$r"

# --- bare ticket tags in a merge: only lines no parent has are the merge's own ---
r="$(fresh_repo)"; tag_conflict "$r" 'int c = 2;'; put_file "$r" svc/C.java 'int c = 3;\n'
merge_check pass "conflicted merge, incoming branch carries tags, clean resolution" "$r" commit --no-edit -q
r="$(fresh_repo)"; tag_conflict "$r" 'int c = 2; // COMP-9'; put_file "$r" svc/C.java 'int c = 2; // COMP-9\n'
merge_check pass "conflicted merge, resolution takes a tagged line from a parent" "$r" commit --no-edit -q
r="$(fresh_repo)"; tag_conflict "$r" 'int c = 2;'; put_file "$r" svc/C.java 'int c = 3; // COMP-9\n'
merge_check fail "conflicted merge, resolution adds a tagged line" "$r" commit --no-edit -q
r="$(fresh_repo)"; branch_with "$r" side svc.java '// COMP-9: from the merged branch\n'
git -C "$r" merge -q --no-ff --no-commit side >/dev/null 2>&1
merge_check pass "merge stopped by --no-commit, concluded by commit" "$r" commit --no-edit -q

# --- bare ticket tags from a linked worktree, which hands its hooks GIT_DIR ---
r="$(fresh_repo)"; w="$r-wt"; git -C "$r" worktree add -q -b wt "$w"
put_file "$w" svc/W.java '// COMP-5: from the worktree\n'
merge_check fail "commit from a linked worktree, tagged line" "$w" commit -q -m "chore(COMP-1): w"
r="$(fresh_repo)"; w="$r-wt"; git -C "$r" worktree add -q -b wt "$w"
put_file "$w" svc/W.java 'class W {}\n'
merge_check pass "commit from a linked worktree, clean line" "$w" commit -q -m "chore(COMP-1): w"

# --- frontend syntax ---
if needs_node; then
  r="$(fresh_repo)"; printf 'export const a = 1\n' > "$r/$webui/src/a.ts"; git -C "$r" add "$webui/src/a.ts"
  check pass "clean .ts" "$r"
  r="$(fresh_repo)"; printf 'describe("x", () => {\n  it("y", () => {})\n' > "$r/$webui/src/a.spec.ts"
  git -C "$r" add "$webui/src/a.spec.ts"
  check fail "dropped brace in .spec.ts" "$r"
  r="$(fresh_repo)"; printf '<<<<<<< HEAD\nexport const a = 1\n=======\nexport const a = 2\n>>>>>>> x\n' > "$r/$webui/src/m.ts"
  git -C "$r" add "$webui/src/m.ts"
  check fail "conflict markers in .ts" "$r"
  r="$(fresh_repo)"; printf '<template><div><span></div></template>\n' > "$r/$webui/src/B.vue"; git -C "$r" add "$webui/src/B.vue"
  check fail "unclosed element in .vue template" "$r"
  r="$(fresh_repo)"; printf '<template><div/></template>\n<script setup lang="ts">\nconst a = {\n</script>\n' > "$r/$webui/src/C.vue"
  git -C "$r" add "$webui/src/C.vue"
  check fail "dropped brace in .vue script" "$r"
  r="$(fresh_repo)"; printf '<template><div/></template>\n<script setup lang="ts">\nconst a = 1\n</script>\n' > "$r/$webui/src/D.vue"
  git -C "$r" add "$webui/src/D.vue"
  check pass "clean .vue" "$r"
  r="$(fresh_repo)"; printf 'export const a = 1\n' > "$r/$webui/src/e.ts"; git -C "$r" add "$webui/src/e.ts"
  printf 'export const a = {\n' > "$r/$webui/src/e.ts"
  check pass "staged copy clean, working tree broken" "$r"
  r="$(fresh_repo)"; printf 'export const a = 1\n' > "$r/$webui/src/[id].ts"; echo untracked > "$r/$webui/src/i.ts"; git -C "$r" add ":(literal)$webui/src/[id].ts"
  check pass "bracketed route file name is not globbed" "$r"

  # --- merges: git itself runs the hooks here, via core.hooksPath ---
  r="$(fresh_repo)"; branch_with "$r" side "$webui/src/s.ts" 'export const s = {\n'
  merge_check fail "merge git completes itself, incoming file broken" "$r" merge --no-ff --no-edit -q side
  r="$(fresh_repo)"; branch_with "$r" side "$webui/src/s.ts" 'export const s = 1\n'
  merge_check pass "merge git completes itself, incoming file clean" "$r" merge --no-ff --no-edit -q side
  r="$(fresh_repo)"; conflicted_merge "$r"; printf 'export const c = {\n' > "$r/$webui/src/c.ts"; git -C "$r" add "$webui/src/c.ts"
  merge_check fail "conflicted merge concluded with a broken resolution" "$r" commit --no-edit -q
  r="$(fresh_repo)"; conflicted_merge "$r"; printf 'export const c = 3\n' > "$r/$webui/src/c.ts"; git -C "$r" add "$webui/src/c.ts"
  merge_check pass "conflicted merge concluded with a clean resolution" "$r" commit --no-edit -q

  # --- linked worktree: git hands its hooks GIT_DIR, which makes the cwd the work-tree top ---
  r="$(fresh_repo)"; w="$r-wt"; git -C "$r" worktree add -q -b wt "$w"
  mkdir -p "$w/$webui/src"; ln -s "$node_modules" "$w/$webui/node_modules"
  printf 'export const w = 1\n' > "$w/$webui/src/w.ts"; git -C "$w" add "$webui/src/w.ts"
  merge_check pass "commit from a linked worktree, staged file clean" "$w" commit -q -m "chore(COMP-1): w"
  r="$(fresh_repo)"; w="$r-wt"; git -C "$r" worktree add -q -b wt "$w"
  mkdir -p "$w/$webui/src"; ln -s "$node_modules" "$w/$webui/node_modules"
  printf 'export const w = {\n' > "$w/$webui/src/w.ts"; git -C "$w" add "$webui/src/w.ts"
  merge_check fail "commit from a linked worktree, staged file broken" "$w" commit -q -m "chore(COMP-1): w"
fi

# --- tier-3 weakening (test-automation/) ---
ta="test-automation/tests/stories/x.test.ts"
r="$(fresh_repo)"; commit_file "$r" "$ta" "test('a', async () => {});\n"; put_file "$r" "$ta" "test.skip('a', async () => {});\n"
check fail "an added test.skip" "$r"
expect_out "an added test.skip names the line" "x.test.ts: test.skip('a'"
r="$(fresh_repo)"; put_file "$r" "$ta" "test.fixme('b', async () => {});\n"
check fail "an added test.fixme in a new file" "$r"
r="$(fresh_repo)"; put_file "$r" "$ta" "test.describe.only('c', () => {});\n"
check fail "an added describe.only" "$r"
r="$(fresh_repo)"; commit_file "$r" "$ta" "test.setTimeout(30_000);\n"; put_file "$r" "$ta" "test.setTimeout(60_000);\n"
check fail "a raised timeout" "$r"
expect_out "a raised timeout names old and new" "timeout raised above 30000: test.setTimeout(60_000);"
r="$(fresh_repo)"; commit_file "$r" "$ta" "  timeout: 60000,\n"; put_file "$r" "$ta" "  timeout: 30000,\n"
check pass "a lowered timeout" "$r"
r="$(fresh_repo)"; put_file "$r" "$ta" "test('new', async () => {});\ntest.setTimeout(120_000);\n"
check pass "a new test with its own timeout" "$r"
r="$(fresh_repo)"; commit_file "$r" "$ta" "test('a', async () => {});\n"; put_file "$r" "$ta" "test('a', async () => {});\ntest('a2', async () => {});\n"
check pass "an extended test file" "$r"
r="$(fresh_repo)"; put_file "$r" "other/x.test.ts" "test.skip('outside', async () => {});\n"
check pass "a skip outside test-automation" "$r"
r="$(fresh_repo)"; commit_file "$r" "$ta" "test.skip('a', async () => {});\n"; put_file "$r" "$ta" "test('a', async () => {});\n"
check pass "a removed skip" "$r"
r="$(fresh_repo)"; commit_file "$r" "$ta" "test('a', async () => {});\ntest('b', async () => {});\ntest('c', async () => {});\n"
git -C "$r" mv "$ta" "test-automation/tests/stories/y.test.ts"
put_file "$r" "test-automation/tests/stories/y.test.ts" "test('a', async () => {});\ntest('b', async () => {});\ntest.skip('c', async () => {});\n"
check fail "an added test.skip in a renamed spec" "$r"
r="$(fresh_repo)"; put_file "$r" "$ta" "test.skip ('a', async () => {});\n"
check fail "an added test.skip with a space before the paren" "$r"
r="$(fresh_repo)"; put_file "$r" "$ta" "test.skip('a', async () => {});\n"
PRECOMMIT_SKIP_TIER3=1 check pass "PRECOMMIT_SKIP_TIER3 skips only this check" "$r"

printf 'pre-commit: %d/%d' "$pass" "$((pass + fail))"
[ "$skipped" -gt 0 ] && printf ' (frontend cases skipped: no webui node_modules)'
printf '\n'
[ "$fail" -eq 0 ]
