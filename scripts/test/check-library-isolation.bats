#!/usr/bin/env bats
# scripts/extract/check-library-isolation.sh against small fixture trees: each rule (nl-ctn, ctn-word,
# ctn-path, member-seed, gitleaks) fires on a tree that holds what it looks for, and a clean tree gives no
# output and exit 0. It is the gate before bdi-core and bdi-marketplace get their first code, which are
# public, so a pushed commit cannot be taken back (TDR-INLANDBASE-0100).
#
# gitleaks is stubbed on PATH; the stub writes the JSON report the real tool writes.
#
# Run: bats scripts/test/check-library-isolation.bats

bats_require_minimum_version 1.5.0

load hermetic-stubs

setup() {
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}"
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/extract/check-library-isolation.sh"
  T="$BATS_TEST_TMPDIR/tree"
  mkdir -p "$T"
  STUBS="$BATS_TEST_TMPDIR/stubs"
  mkdir -p "$STUBS"
  # The stub gitleaks finds nothing unless GITLEAKS_FINDINGS names a JSON report to copy.
  cat >"$STUBS/gitleaks" <<'EOF'
#!/usr/bin/env bash
if [[ -n "${GITLEAKS_ARGS:-}" ]]; then { pwd; printf '%s\n' "$@"; } >"$GITLEAKS_ARGS"; fi
report=""
while (($#)); do
  case "$1" in
    --report-path) report="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[[ -n "$report" ]] || { echo "stub gitleaks: no --report-path" >&2; exit 9; }
if [[ -n "${GITLEAKS_FINDINGS:-}" ]]; then cp "$GITLEAKS_FINDINGS" "$report"; else echo '[]' >"$report"; fi
EOF
  chmod +x "$STUBS/gitleaks"
  export PATH="$STUBS:$PATH"
  hermetic_stubs "$STUBS"
}

# Writes <tree>/<path> with the given content.
file() { # path content
  mkdir -p "$(dirname "$T/$1")"
  printf '%s\n' "$2" >"$T/$1"
}

# Prints a directory holding only the tools the check needs, plus the named extras (from the stubs
# first, else the real ones), for a test that must not find any other tool on PATH.
min_path() { # extra-tool...
  local dir="$BATS_TEST_TMPDIR/min-path" tool
  mkdir -p "$dir"
  for tool in bash env find grep sort tr mktemp rm cat dirname basename "$@"; do
    if [[ -x "$STUBS/$tool" ]]; then ln -sf "$STUBS/$tool" "$dir/$tool"; else ln -sf "$(command -v "$tool")" "$dir/$tool"; fi
  done
  echo "$dir"
}

# Copies the check to a folder of its own and appends the given text to its denylist, without adding
# a newline.
check_with_denylist_tail() { # text
  cp -r "$REPO_ROOT/scripts/extract" "$BATS_TEST_TMPDIR/alone"
  printf '%s' "$1" >>"$BATS_TEST_TMPDIR/alone/denylist.txt"
  echo "$BATS_TEST_TMPDIR/alone/check-library-isolation.sh"
}

clean_tree() {
  file "core/src/main/java/org/bdinetwork/core/Participant.java" "package org.bdinetwork.core;
// A participant of an association. DistinctName is a field, not a brand.
public record Participant(String name) {}"
  file "core/src/main/resources/db/changelog/001-base.yaml" "databaseChangeLog: []"
  file "docs/README.md" "Generic onboarding for any association."
}

@test "a clean tree: no output, exit 0" {
  clean_tree
  run "$SCRIPT" "$T"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "nl-ctn: an nl.ctn import is reported with its path and line" {
  clean_tree
  file "core/src/main/java/Wiring.java" "package org.bdinetwork.core;
import nl.ctn.asr.CtnPolicy;"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"core/src/main/java/Wiring.java:2: nl-ctn"* ]]
}

@test "ctn-word: the word CTN, a Ctn identifier and inlandbase are each reported" {
  clean_tree
  file "core/A.java" "// Used by CTN only"
  file "core/B.ts" "const x = new CtnNlEnricher();"
  file "core/C.properties" "portal.host=asr.inlandbase.com"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"core/A.java:1: ctn-word"* ]]
  [[ "$output" == *"core/B.ts:1: ctn-word"* ]]
  [[ "$output" == *"core/C.properties:1: ctn-word"* ]]
}

@test "ctn-word: one line with two denylist words is reported once" {
  clean_tree
  file "core/A.java" "// CTN on inlandbase"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [ "$(grep -c 'core/A.java:1: ctn-word' <<<"$output")" -eq 1 ]
}

@test "ctn-word and nl-ctn: the spelled-out name, Connekt, CNCL-BDI and an nl/ctn path are each reported" {
  clean_tree
  file "docs/A.md" "Built for the Connected Trade Network."
  file "docs/B.md" "Password list from Connekt."
  file "docs/C.md" "See the CNCL-BDI repository."
  file "docs/D.md" "Source: src/main/java/nl/ctn/asr/Policy.java"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"docs/A.md:1: ctn-word"* ]]
  [[ "$output" == *"docs/B.md:1: ctn-word"* ]]
  [[ "$output" == *"docs/C.md:1: ctn-word"* ]]
  [[ "$output" == *"docs/D.md:1: nl-ctn"* ]]
}

@test "a file name with a colon keeps its line number" {
  clean_tree
  file "docs/notes:old.md" "line one
CTN on line two"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"docs/notes:old.md:2: ctn-word"* ]]
}

@test "ctn-path: a CTN asset file name is reported, even when the file is binary" {
  clean_tree
  mkdir -p "$T/theme/assets"
  printf '\x89PNG\x00\x01' >"$T/theme/assets/CTN-logo.png"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"theme/assets/CTN-logo.png: ctn-path"* ]]
}

@test "member-seed: a seed under db/changelog/ctn/ and a members file are reported" {
  clean_tree
  file "core/src/main/resources/db/changelog/ctn/999-accept.yaml" "databaseChangeLog: []"
  file "core/src/main/resources/db/changelog/seed/accept-members.sql" "-- rows"
  file "core/src/test/resources/fixtures/acc-accept_seed.yaml" "rows: []"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"db/changelog/ctn/999-accept.yaml: member-seed"* ]]
  [[ "$output" == *"db/changelog/seed/accept-members.sql: member-seed"* ]]
  [[ "$output" == *"fixtures/acc-accept_seed.yaml: member-seed"* ]]
}

@test "gitleaks: a finding is reported with path, line and rule, and never the secret" {
  clean_tree
  file "core/application.properties" "client.secret=s3cr3t-value"
  cat >"$BATS_TEST_TMPDIR/report.json" <<EOF
[{"RuleID":"generic-api-key","File":"$T/core/application.properties","StartLine":1,"Secret":"s3cr3t-value","Match":"client.secret=s3cr3t-value"}]
EOF
  GITLEAKS_FINDINGS="$BATS_TEST_TMPDIR/report.json" run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"core/application.properties:1: gitleaks generic-api-key"* ]]
  [[ "$output" != *"s3cr3t"* ]]
}

@test "gitleaks missing: exit 2 and say so, unless --no-gitleaks" {
  clean_tree
  bare="$(min_path jq)"
  PATH="$bare" run "$SCRIPT" "$T"
  [ "$status" -eq 2 ]
  [[ "$output" == *"gitleaks is not on PATH"* ]]
  PATH="$bare" run "$SCRIPT" --no-gitleaks "$T"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "jq missing: exit 2 and say so, since gitleaks' report cannot be read" {
  clean_tree
  PATH="$(min_path gitleaks)" run "$SCRIPT" "$T"
  [ "$status" -eq 2 ]
  [[ "$output" == *"jq is not on PATH"* ]]
}

@test "a denylist pattern grep cannot compile is exit 2, never a pass" {
  clean_tree
  file "core/A.java" "// CTN"
  check="$(check_with_denylist_tail 'broken text ctn(')"
  run "$check" --no-gitleaks "$T"
  [ "$status" -eq 2 ]
  [[ "$output" == *"broken"* ]]
}

@test "the denylist's last rule counts even without a final newline" {
  clean_tree
  file "core/A.java" "// zzlate"
  check="$(check_with_denylist_tail 'late-rule text zzlate')"
  run "$check" --no-gitleaks "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"core/A.java:1: late-rule"* ]]
}

@test "an unreadable file is exit 2, never a pass" {
  [ "$(id -u)" -ne 0 ] || skip "root reads a file whatever its mode"
  clean_tree
  file "core/Secret.java" "// CTN"
  chmod 000 "$T/core/Secret.java"
  run "$SCRIPT" --no-gitleaks "$T"
  chmod 644 "$T/core/Secret.java"
  [ "$status" -eq 2 ]
}

@test "only .git is skipped: a committed folder named target or node_modules is checked" {
  clean_tree
  file ".git/config" "url = https://example.com/ctn.git"
  file "portal/node_modules/x/index.js" "// CTN"
  file "core/src/main/java/org/example/target/Routing.java" "import nl.ctn.asr.Policy;"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" != *".git/config"* ]]
  [[ "$output" == *"portal/node_modules/x/index.js:1: ctn-word"* ]]
  [[ "$output" == *"core/src/main/java/org/example/target/Routing.java:1: nl-ctn"* ]]
}

@test "ctn-path: a symlink with a CTN name is reported" {
  clean_tree
  mkdir -p "$T/theme/assets"
  printf '\x89PNG' >"$T/theme/assets/logo.png"
  ln -s logo.png "$T/theme/assets/ctn-logo.png"
  run "$SCRIPT" "$T"
  [ "$status" -eq 1 ]
  [ "$output" = "theme/assets/ctn-logo.png: ctn-path" ]
}

@test "gitleaks runs with the check's own config and no ignore file from the tree" {
  clean_tree
  GITLEAKS_ARGS="$BATS_TEST_TMPDIR/args" run "$SCRIPT" "$T"
  [ "$status" -eq 0 ]
  mapfile -t args <"$BATS_TEST_TMPDIR/args"
  cwd="${args[0]}"
  [[ "$cwd" != "$T"* ]]
  printf '%s\n' "${args[@]}" | grep -qxF -- "--config"
  printf '%s\n' "${args[@]}" | grep -qxF -- "$REPO_ROOT/scripts/extract/gitleaks.toml"
  ignore="$(printf '%s\n' "${args[@]}" | grep -xF -A1 -- "--gitleaks-ignore-path" | tail -n 1)"
  [ "$ignore" = "$cwd" ]
}

@test "the check's own two files copied into the tree are not reported; another file beside them is" {
  clean_tree
  mkdir -p "$T/scripts"
  cp -r "$REPO_ROOT/scripts/extract" "$T/scripts/extract"
  run "$T/scripts/extract/check-library-isolation.sh" "$T"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  file "scripts/extract/README.md" "Checks for CTN material."
  run "$T/scripts/extract/check-library-isolation.sh" "$T"
  [ "$status" -eq 1 ]
  [ "$output" = "scripts/extract/README.md:1: ctn-word" ]
}

@test "the check needs nothing from this repository outside its own folder" {
  clean_tree
  file "core/A.java" "// CTN"
  cp -r "$REPO_ROOT/scripts/extract" "$BATS_TEST_TMPDIR/alone"
  run "$BATS_TEST_TMPDIR/alone/check-library-isolation.sh" "$T"
  [ "$status" -eq 1 ]
  [[ "$output" == *"core/A.java:1: ctn-word"* ]]
}

@test "bad usage: no directory, two directories, or a missing one exits 2" {
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  run "$SCRIPT" "$T" "$T"
  [ "$status" -eq 2 ]
  run "$SCRIPT" "$BATS_TEST_TMPDIR/nowhere"
  [ "$status" -eq 2 ]
}

@test "the workflow runs on changes to exactly the trees it checks, the check and itself" {
  wf="$REPO_ROOT/.github/workflows/library-isolation.yml"
  expected="$(
    { for p in $(yq '.env.CORE_PATHS' "$wf") $(yq '.env.MARKETPLACE_PATHS' "$wf"); do
        if [ -d "$REPO_ROOT/$p" ]; then echo "$p/**"; else echo "$p"; fi
      done
      echo "scripts/extract/**"
      echo ".github/workflows/library-isolation.yml"; } | sort
  )"
  [ "$(yq '.on.pull_request.paths[]' "$wf" | sort)" = "$expected" ]
  [ "$(yq '.on.push.paths[]' "$wf" | sort)" = "$expected" ]
}
