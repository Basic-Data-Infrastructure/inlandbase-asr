#!/usr/bin/env bats
# check-deploy-dirs-trigger-nothing.sh: a commit touching only ctn-deploy/ or
# ctn-deploy-prod/ must fire no push-triggered workflow. One fixture directory per
# finding kind, one per clean shape; exit 2 when the check cannot evaluate.
#
# Run: nix-shell -p bats yq-go python3 --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  CHECK="$REPO_ROOT/scripts/check-deploy-dirs-trigger-nothing.sh"
  FIXTURES="$BATS_TEST_DIRNAME/fixtures/check-deploy-dirs-trigger-nothing"
}

# assert_cannot_evaluate <fixture> [<text the message holds>...]: exit 2, the file named.
assert_cannot_evaluate() {
  local fixture=$1 needle
  shift
  run "$CHECK" "$FIXTURES/$fixture"
  echo "$output"
  [ "$status" -eq 2 ]
  [[ "$output" == *"cannot evaluate $FIXTURES/$fixture/workflow.yml"* ]]
  for needle in "$@"; do [[ "$output" == *"$needle"* ]]; done
}

@test "the repository's own workflows are clean" {
  cd "$REPO_ROOT"
  run "$CHECK"
  echo "$output"
  [ "$status" -eq 0 ]
}

@test "finding: bare on: push" {
  run "$CHECK" "$FIXTURES/bare-push"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING $FIXTURES/bare-push/workflow.yml"* ]]
}

@test "finding: push on main with no path filter" {
  run "$CHECK" "$FIXTURES/push-main-no-paths"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING $FIXTURES/push-main-no-paths/workflow.yml"* ]]
}

@test "finding: paths ['**']" {
  run "$CHECK" "$FIXTURES/paths-all"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING $FIXTURES/paths-all/workflow.yml"* ]]
  [[ "$output" == *"paths admits"* ]]
}

@test "finding: paths ['!ctn-deploy/**', '**'] (the last pattern wins)" {
  run "$CHECK" "$FIXTURES/paths-negated-then-all"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING $FIXTURES/paths-negated-then-all/workflow.yml"* ]]
  [[ "$output" == *"paths admits"* ]]
}

@test "finding: paths-ignore ['ctn-deploy/**'] alone leaves ctn-deploy-prod/ firing" {
  run "$CHECK" "$FIXTURES/paths-ignore-only"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING $FIXTURES/paths-ignore-only/workflow.yml"* ]]
  [[ "$output" == *"paths-ignore does not exclude ctn-deploy-prod/"* ]]
}

@test "clean: paths-ignore excluding both ctn-deploy/ and ctn-deploy-prod/" {
  run "$CHECK" "$FIXTURES/clean-paths-ignore-both"
  [ "$status" -eq 0 ]
}

@test "clean: paths ['asr-service/**']" {
  run "$CHECK" "$FIXTURES/clean-paths-asr-service"
  [ "$status" -eq 0 ]
}

@test "clean: branches ['release/**'] with no path filter" {
  run "$CHECK" "$FIXTURES/clean-release-branches"
  [ "$status" -eq 0 ]
}

@test "clean: workflow_dispatch and schedule only" {
  run "$CHECK" "$FIXTURES/clean-dispatch-schedule"
  [ "$status" -eq 0 ]
}

@test "exit 2: yq missing" {
  local bin="$BATS_TEST_TMPDIR/no-yq-bin"
  mkdir -p "$bin"
  run env PATH="$bin" "$BASH" "$CHECK" "$FIXTURES/clean-paths-asr-service"
  [ "$status" -eq 2 ]
}

@test "exit 2: a file that does not parse" {
  run "$CHECK" "$FIXTURES/unparseable"
  [ "$status" -eq 2 ]
}

@test "exit 2: yq fails while reading a path filter" {
  local bin="$BATS_TEST_TMPDIR/failing-yq-bin" real_yq
  real_yq="$(command -v yq)"
  mkdir -p "$bin"
  # Delegates to the real yq, except for the read of a push trigger's paths list.
  cat >"$bin/yq" <<STUB
#!/usr/bin/env bash
[[ "\$1" == ".on.push.paths |"* ]] && { echo "stub: read failed" >&2; exit 1; }
exec "$real_yq" "\$@"
STUB
  chmod +x "$bin/yq"
  run env PATH="$bin:$PATH" "$CHECK" "$FIXTURES/clean-paths-asr-service"
  [ "$status" -eq 2 ]
  [[ "$output" == *"cannot evaluate $FIXTURES/clean-paths-asr-service/workflow.yml"* ]]
}

@test "exit 2: the workflows directory does not exist" {
  run "$CHECK" "$BATS_TEST_TMPDIR/no-such-dir"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no workflows directory"* ]]
}

@test "exit 2: the workflows directory holds no workflow file" {
  mkdir -p "$BATS_TEST_TMPDIR/empty-workflows"
  run "$CHECK" "$BATS_TEST_TMPDIR/empty-workflows"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no workflow file"* ]]
}

@test "exit 2: the default path, run outside the repository root" {
  cd "$BATS_TEST_TMPDIR"
  run "$CHECK"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no workflows directory"* ]]
}

@test "finding: paths ['**/asr.values.yaml'] admits the real bot-commit deploy files" {
  run "$CHECK" "$FIXTURES/paths-asr-values"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits"* ]]
}

@test "finding: paths ['**/bdi-asr.values.yaml'] admits the real bot-commit deploy files" {
  run "$CHECK" "$FIXTURES/paths-bdi-asr-values"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits"* ]]
}

@test "finding: paths ['ctn-deploy-prod/envs/acc/**'] admits a prod acc file" {
  run "$CHECK" "$FIXTURES/paths-prod-acc"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits ctn-deploy-prod/envs/acc/"* ]]
}

@test "paths: ['ctn-deploy-prod/envs/prod/**'] is a FINDING: prod is probed, not prd" {
  run "$CHECK" "$FIXTURES/paths-prod-prod"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits ctn-deploy-prod/envs/prod/"* ]]
}

@test "paths: ['**/bdi-keycloak.values.yaml'] is a FINDING: the chart name is probed too" {
  run "$CHECK" "$FIXTURES/paths-bdi-keycloak-values"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits ctn-deploy"*"/bdi-keycloak.values.yaml"* ]]
}

@test "glob ?: zero-or-one of the preceding character, positive" {
  run "$CHECK" "$FIXTURES/glob-question-match"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits ctn-deploy/ladder.yaml"* ]]
}

@test "glob ?: zero-or-one of the preceding character, negative" {
  run "$CHECK" "$FIXTURES/glob-question-nomatch"
  [ "$status" -eq 0 ]
}

@test "glob +: one-or-more of the preceding character, positive" {
  run "$CHECK" "$FIXTURES/glob-plus-match"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits"* ]]
}

@test "glob +: one-or-more of the preceding character, negative" {
  run "$CHECK" "$FIXTURES/glob-plus-nomatch"
  [ "$status" -eq 0 ]
}

@test "glob [...]: a range matches one character, positive" {
  run "$CHECK" "$FIXTURES/glob-range-match"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits"* ]]
}

@test "glob [...]: a range matches one character, negative" {
  run "$CHECK" "$FIXTURES/glob-range-nomatch"
  [ "$status" -eq 0 ]
}

@test "clean: push with only tags-ignore does not fire on a branch push" {
  run "$CHECK" "$FIXTURES/clean-tags-ignore-only"
  [ "$status" -eq 0 ]
}

@test "finding: tags-ignore plus branches [main] and no path filter" {
  run "$CHECK" "$FIXTURES/tags-ignore-branches-main"
  [ "$status" -eq 1 ]
  [[ "$output" == *"no path filter"* ]]
}

@test "exit 2: a pattern whose regex bash rejects, an empty class" {
  assert_cannot_evaluate regex-empty-class 'ctn-deploy/[]'
}

@test "exit 2: a pattern whose regex bash rejects, an empty class before **" {
  assert_cannot_evaluate regex-empty-class-globstar 'ctn-deploy/[]**'
}

@test "exit 2: a pattern whose regex bash rejects, an inverted range" {
  assert_cannot_evaluate regex-inverted-range 'ctn-deploy/[z-a]*'
}

@test "exit 2: a pattern whose regex bash rejects, an unknown character class" {
  assert_cannot_evaluate regex-unknown-posix-class 'ctn-deploy/[[:foo:]]*'
}

@test "exit 2: a pattern whose regex bash rejects, a stacked quantifier" {
  assert_cannot_evaluate regex-stacked-quantifier 'ctn-deploy/la+?dder.yaml'
}

@test "exit 2: a class starting with ! (negation is not documented)" {
  assert_cannot_evaluate glob-class-bang 'ctn-deploy/[!x]*' 'class that is not alphanumeric'
}

@test "exit 2: a class holding a character that is not alphanumeric" {
  assert_cannot_evaluate glob-class-non-alnum 'ctn-deploy/[_]adder.yaml' 'class that is not alphanumeric'
}

@test "exit 2: ? directly after * has no preceding character" {
  assert_cannot_evaluate glob-star-question 'ctn-deploy/*?/ladder.yaml' "'?' with no preceding character"
}

@test "exit 2: + directly after ** has no preceding character" {
  assert_cannot_evaluate glob-globstar-plus 'ctn-deploy/**+' "'+' with no preceding character"
}

@test "exit 2: ? at the start of a pattern has no preceding character" {
  assert_cannot_evaluate glob-leading-question '?ctn-deploy/**' "'?' with no preceding character"
}

@test "exit 2: [ with no closing ]" {
  assert_cannot_evaluate glob-unterminated-class 'ctn-deploy/[**' "no closing ']'"
}

@test "exit 2: a ! pattern in paths-ignore (its meaning there is not documented)" {
  assert_cannot_evaluate glob-paths-ignore-negated '!ctn-deploy/ladder.yaml' 'inside an ignore list'
}

@test "finding: push: present with no value fires on every push" {
  run "$CHECK" "$FIXTURES/push-null"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING $FIXTURES/push-null/workflow.yml push: no path filter"* ]]
}

@test "exit 2: paths is a number" {
  assert_cannot_evaluate filter-paths-int "filter 'paths'"
}

@test "exit 2: paths is present with no value, next to branches" {
  assert_cannot_evaluate filter-paths-null "filter 'paths'"
}

@test "exit 2: paths is an empty list" {
  assert_cannot_evaluate filter-paths-empty-list "filter 'paths'"
}

@test "exit 2: paths holds an item that is not a string" {
  assert_cannot_evaluate filter-paths-int-item "filter 'paths'"
}

@test "exit 2: paths-ignore holds an item that is not a string" {
  assert_cannot_evaluate filter-paths-ignore-int-item "filter 'paths-ignore'"
}

@test "exit 2: branches is a number" {
  assert_cannot_evaluate filter-branches-int "filter 'branches'"
}

@test "exit 2: branches-ignore is an empty list" {
  assert_cannot_evaluate filter-branches-ignore-empty-list "filter 'branches-ignore'"
}

@test "exit 2: tags is present with no value" {
  assert_cannot_evaluate filter-tags-null "filter 'tags'"
}

@test "exit 2: tags-ignore is an empty list" {
  assert_cannot_evaluate filter-tags-ignore-empty-list "filter 'tags-ignore'"
}

@test "exit 2: a file holding more than one YAML document" {
  assert_cannot_evaluate multi-document 'YAML documents'
}

# run_on_named_copy <fixture>: runs the check on a copy of the fixture whose file name holds
# a newline followed by a workflow command, and a tab.
run_on_named_copy() {
  local dir="$BATS_TEST_TMPDIR/named-$1"
  mkdir -p "$dir"
  cp "$FIXTURES/$1/workflow.yml" "$dir/"$'x\n::error::injected\t.yml'
  NAMED_DIR=$dir
  run "$CHECK" "$dir"
}

# no_line_starts_a_command: no output line starts with "::", so none is a workflow command.
no_line_starts_a_command() {
  local line
  for line in "${lines[@]}"; do [[ $line != '::'* ]]; done
}

@test "output: a clean file's name prints without control characters" {
  run_on_named_copy clean-paths-asr-service
  echo "$output"
  [ "$status" -eq 0 ]
  no_line_starts_a_command
  [[ "$output" == *"clean   $NAMED_DIR/x::error::injected.yml"* ]]
}

@test "output: a finding file's name prints without control characters" {
  run_on_named_copy bare-push
  echo "$output"
  [ "$status" -eq 1 ]
  no_line_starts_a_command
  [[ "$output" == *"FINDING $NAMED_DIR/x::error::injected.yml push:"* ]]
}

@test "output: a file name that cannot be evaluated prints without control characters" {
  run_on_named_copy multi-document
  echo "$output"
  [ "$status" -eq 2 ]
  no_line_starts_a_command
  [[ "$output" == *"cannot evaluate $NAMED_DIR/x::error::injected.yml"* ]]
}

@test "output: a pattern that cannot be evaluated prints without control characters" {
  assert_cannot_evaluate pattern-control-characters "pattern 'ctn-deploy/[]::error::injected'"
  no_line_starts_a_command
}

@test "exit 2: a pattern holding a line break" {
  assert_cannot_evaluate pattern-line-break "filter 'paths-ignore' holds a pattern with a line break"
  no_line_starts_a_command
}

@test "exit 2: a backslash in a path pattern (escaping is documented for branches and tags)" {
  assert_cannot_evaluate escape-literal-hyphen "pattern 'ctn\\-deploy/**'" "'\\' in a path pattern"
}

@test "exit 2: a backslash before a dot in a path pattern" {
  assert_cannot_evaluate escape-literal-dot "'\\' in a path pattern"
}

@test "exit 2: backslashes before stars in a path pattern" {
  assert_cannot_evaluate escape-literal-star "'\\' in a path pattern"
}

@test "branch \\*: an escaped star in a branch pattern matches only a literal star" {
  assert_clean escape-branch-star-clean
}

@test "exit 2: a backslash before a character the branch documentation does not list" {
  assert_cannot_evaluate escape-branch-other "pattern 'ma\\in'" "'\\' before a character"
}

@test "exit 2: a trailing backslash escapes nothing" {
  assert_cannot_evaluate escape-trailing-backslash "pattern 'ctn-deploy/**\\'" "trailing '\\'"
}

@test "exit 2: a ! pattern in branches-ignore (its meaning there is not documented)" {
  assert_cannot_evaluate branches-ignore-negated "'!main'" 'inside an ignore list'
}

@test "clean: paths ['**'] with both deploy trees negated after it" {
  run "$CHECK" "$FIXTURES/paths-negations-exclude-both"
  echo "$output"
  [ "$status" -eq 0 ]
}

@test "finding: a positive pattern after the negations includes deploy files again" {
  run "$CHECK" "$FIXTURES/paths-negation-then-reinclude"
  [ "$status" -eq 1 ]
  [[ "$output" == *"paths admits ctn-deploy/envs/"* ]]
}

# samples: the SAMPLES list as written in the check, one path per line.
samples() {
  sed -n '/^SAMPLES=(/,/^)/p' "$CHECK" | sed '1d;$d' | tr -d ' '
}

@test "SAMPLES holds every values file name in every environment and both ladders" {
  local expected=() env name
  expected+=(ctn-deploy/ladder.yaml)
  for env in dev tst preview acc; do
    for name in asr keycloak bdi-asr bdi-keycloak; do expected+=("ctn-deploy/envs/$env/$name.values.yaml"); done
  done
  expected+=(ctn-deploy-prod/ladder.yaml)
  for env in acc prod; do
    for name in asr keycloak bdi-asr bdi-keycloak; do expected+=("ctn-deploy-prod/envs/$env/$name.values.yaml"); done
  done
  diff <(printf '%s\n' "${expected[@]}") <(samples)
}

@test "SAMPLES holds every file the repository has under ctn-deploy/ and ctn-deploy-prod/" {
  local tracked missing
  tracked=$(git -C "$REPO_ROOT" ls-files -- ctn-deploy ctn-deploy-prod)
  [ -n "$tracked" ]
  missing=$(comm -23 <(sort <<<"$tracked") <(samples | sort))
  echo "not in SAMPLES: $missing"
  [ -z "$missing" ]
}

# assert_finding <fixture> [<text the reason holds>]: exit 1, the file named.
assert_finding() {
  run "$CHECK" "$FIXTURES/$1"
  echo "$output"
  [ "$status" -eq 1 ]
  [[ "$output" == *"FINDING $FIXTURES/$1/workflow.yml push: ${2-}"* ]]
}

# assert_clean <fixture>: exit 0, the file reported clean.
assert_clean() {
  run "$CHECK" "$FIXTURES/$1"
  echo "$output"
  [ "$status" -eq 0 ]
  [[ "$output" == *"clean   $FIXTURES/$1/workflow.yml"* ]]
}

@test "string form: paths 'ctn-deploy/**' is a FINDING" {
  assert_finding string-paths-finding "paths admits ctn-deploy/"
}

@test "string form: paths 'asr-service/**' is clean" {
  assert_clean string-paths-clean
}

@test "string form: paths-ignore 'ctn-deploy/**' is a FINDING" {
  assert_finding string-paths-ignore-finding "paths-ignore does not exclude ctn-deploy-prod/"
}

@test "string form: paths-ignore '**' is clean" {
  assert_clean string-paths-ignore-clean
}

@test "string form: branches main is a FINDING" {
  assert_finding string-branches-finding "no path filter"
}

@test "string form: branches 'release/**' is clean" {
  assert_clean string-branches-clean
}

@test "string form: branches-ignore 'release/**' is a FINDING" {
  assert_finding string-branches-ignore-finding "no path filter"
}

@test "string form: branches-ignore main is clean" {
  assert_clean string-branches-ignore-clean
}

@test "string form: a folded block scalar on one line is one pattern" {
  assert_finding block-folded-paths "paths admits ctn-deploy/"
}

@test "exit 2: a literal block scalar over two lines is one pattern with a line break" {
  assert_cannot_evaluate block-literal-paths "filter 'paths' holds a pattern with a line break"
}

@test "exit 2: paths is an empty string" {
  assert_cannot_evaluate filter-paths-empty-string "filter 'paths'"
}

@test "exit 2: paths-ignore holds an empty string" {
  assert_cannot_evaluate filter-paths-ignore-empty-string-item "filter 'paths-ignore'"
}

@test "finding: on: [push, push] fires like on: push" {
  assert_finding event-seq-duplicate "no path filter"
}

@test "exit 2: on is a list holding something other than event names" {
  assert_cannot_evaluate event-seq-non-string "'on'"
}

@test "exit 2: on is a block scalar over two lines" {
  assert_cannot_evaluate event-block-scalar "'on'"
}

@test "exit 2: on is a number" {
  assert_cannot_evaluate event-number "'on'"
}

@test "exit 2: on holds the key push twice" {
  assert_cannot_evaluate event-duplicate-key "duplicate key"
}

@test "exit 2: push holds the key paths twice" {
  assert_cannot_evaluate filter-duplicate-key "duplicate key"
}

@test "exit 2: push is a list" {
  assert_cannot_evaluate push-sequence "'push'"
}

@test "anchors: paths-ignore given as an alias is read as the list it names" {
  assert_clean anchor-list-alias-clean
}

@test "anchors: a paths item given as an alias is read as the pattern it names" {
  assert_finding anchor-item-alias-finding "paths admits ctn-deploy/"
}

@test "anchors: a merge key brings in the filters it names" {
  assert_finding merge-key-finding "paths admits ctn-deploy/"
}

@test "anchors: a key written next to a merge key wins over the merged one" {
  assert_clean merge-key-local-wins-clean
}

@test "anchors: no yq warning reaches the output" {
  run "$CHECK" "$FIXTURES/merge-key-finding"
  echo "$output"
  [[ "$output" != *"WARN"* && "$output" != *"yaml-fix-merge-anchor"* ]]
}

@test "exit 2: a path pattern starting with /" {
  assert_cannot_evaluate slash-leading "pattern '/ctn-deploy/**'" "'/'"
}

@test "exit 2: a path pattern ending with /" {
  assert_cannot_evaluate slash-trailing "pattern 'ctn-deploy/'" "'/'"
}

@test "exit 2: braces in a pattern" {
  assert_cannot_evaluate braces "pattern 'ctn-deploy/{envs,ladder.yaml}'" 'brace'
}

@test "exit 2: a pattern starting with !!" {
  assert_cannot_evaluate double-bang "pattern '!!ctn-deploy/**'" "'!!'"
}

# assert_no_bash_error: the refusal came from the check's own message, not from bash failing underneath it.
assert_no_bash_error() {
  [[ "$output" != *"bad array subscript"* ]]
  ! grep -Eq 'line [0-9]+:' <<<"$output"
}

@test "exit 2: a pattern with trailing whitespace" {
  assert_cannot_evaluate pattern-whitespace "pattern 'ctn-deploy/** '" 'whitespace'
  assert_no_bash_error
}

@test "exit 2: a pattern with leading whitespace" {
  assert_cannot_evaluate pattern-leading-space "pattern ' main'" 'whitespace'
  assert_no_bash_error
}

@test "exit 2: a negated pattern whose glob starts with whitespace" {
  assert_cannot_evaluate pattern-bang-space "pattern '! main'" 'whitespace'
  assert_no_bash_error
}

@test "exit 2: a pattern holding a comma" {
  assert_cannot_evaluate pattern-comma "pattern 'main, develop'" 'comma'
  assert_no_bash_error
}

@test "exit 2: a lone ! with nothing to negate" {
  assert_cannot_evaluate lone-bang "pattern '!'" "lone '!'"
  assert_no_bash_error
}

@test "exit 2: a path pattern that matches a deploy file only with letter case ignored" {
  assert_cannot_evaluate case-paths-upper "pattern 'CTN-DEPLOY/**'" 'letter case'
}

@test "exit 2: a paths-ignore pattern that matches a deploy file only with letter case ignored" {
  assert_cannot_evaluate case-paths-ignore-upper "pattern 'CTN-DEPLOY-PROD/**'" 'letter case'
}

@test "exit 2: a branch pattern that matches main only with letter case ignored" {
  assert_cannot_evaluate case-branches "pattern 'Main'" 'letter case'
}

@test "exit 2: a branches-ignore pattern that matches main only with letter case ignored" {
  assert_cannot_evaluate case-branches-ignore "pattern 'MAIN'" 'letter case'
}

@test "exit 2: a branch pattern written as refs/heads/main" {
  assert_cannot_evaluate refs-heads-branch "pattern 'refs/heads/main'" 'refs/heads/main'
}

@test "exit 2: a branch pattern matching refs/heads/ names" {
  assert_cannot_evaluate refs-heads-branch-glob "pattern 'refs/heads/**'" 'refs/heads/main'
}

# utf8_locale: a UTF-8 locale this machine has, preferring C and en_US.
utf8_locale() {
  locale -a | grep -iE '^(C|en_US)\.utf-?8$' | head -n 1
}

@test "exit 2: a pattern holding a character outside ASCII" {
  run env LC_ALL="$(utf8_locale)" "$CHECK" "$FIXTURES/non-ascii-quantifier"
  echo "$output"
  [ "$status" -eq 2 ]
  [[ "$output" == *"outside ASCII"* ]]
}

@test "locale: every fixture gets the same verdict under a UTF-8 locale as under C" {
  local loc dir c_out u_out c_rc u_rc
  loc=$(utf8_locale)
  [ -n "$loc" ]
  for dir in "$FIXTURES"/*/; do
    c_rc=0 u_rc=0
    c_out=$(LC_ALL=C "$CHECK" "$dir" 2>&1) || c_rc=$?
    u_out=$(LC_ALL=$loc "$CHECK" "$dir" 2>&1) || u_rc=$?
    if [[ $c_rc != "$u_rc" || $c_out != "$u_out" ]]; then
      echo "differs under $loc: $dir"
      echo "C ($c_rc): $c_out"
      echo "$loc ($u_rc): $u_out"
      return 1
    fi
  done
}
