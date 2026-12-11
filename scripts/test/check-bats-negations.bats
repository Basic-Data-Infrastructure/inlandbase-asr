#!/usr/bin/env bats
# scripts/check-bats-negations.sh: the guard against bats assertions that cannot fail. Each negative
# fixture must be reported at exactly the listed lines, each clean fixture must stay silent, the
# tracked bats suites must be clean, and anything the guard cannot read is exit 2, not a pass.
# The fixtures end in .fixture, so neither bats nor git ls-files '*.bats' picks them up.
#
# Run: nix-shell -p bats python3 --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  GUARD="$REPO_ROOT/scripts/check-bats-negations.sh"
  FIXTURES="$BATS_TEST_DIRNAME/fixtures/check-bats-negations"
}

# The guard reports the fixture at exactly the given lines, and at no other.
expect_flagged() { # fixture line...
  local fixture="$1" want got
  shift
  want="$(printf '%s\n' "$@")"
  run "$GUARD" "$FIXTURES/$fixture"
  [ "$status" -eq 1 ]
  got="$(grep -o -E "^$FIXTURES/$fixture:[0-9]+:" <<<"$output" | sed -E 's/.*:([0-9]+):$/\1/')"
  [ "$got" = "$want" ] || { echo "wanted lines: $want"; echo "got: $output"; false; }
}

# The guard reads the fixture and reports nothing.
expect_clean() { # fixture
  run "$GUARD" "$FIXTURES/$1"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}

@test "a bare negation before another command is reported at its line" {
  expect_flagged negative-plain.fixture 3
}

@test "a negation continued over several lines is reported at its first line" {
  expect_flagged negative-continuation.fixture 2
}

@test "a negation after && or ; is reported" {
  expect_flagged negative-after-and.fixture 2 7
}

@test "a negation in a loop body or an if body is reported" {
  expect_flagged negative-in-loop.fixture 3 6
}

@test "a negation in a helper function before its last command is reported" {
  expect_flagged negative-helper.fixture 2
}

@test "run as the first stage of a pipeline is reported" {
  expect_flagged negative-run-pipe.fixture 2
}

@test "a right-hand side of || that cannot fail is reported" {
  expect_flagged negative-rhs.fixture 2 3 4 5 6 7
  [[ "$output" == *"negative-rhs.fixture:2: the right-hand side of ! cmd || ... cannot fail"* ]]
}

@test "a negation not last in a subshell, a group, an if body, after arithmetic or in a one-line body is reported" {
  expect_flagged negative-compound.fixture 2 3 5 12 16
}

@test "the report names file and line" {
  run "$GUARD" "$FIXTURES/negative-plain.fixture"
  [ "$status" -eq 1 ]
  [[ "$output" == "$FIXTURES/negative-plain.fixture:3: "* ]]
}

@test "forms that can fail are silent" {
  expect_clean clean-forms.fixture
}

@test "a negation that ends an if body, a subshell, a spaced helper or a one-line body, or follows arithmetic, is silent" {
  expect_clean clean-final-compound.fixture
}

@test "pipes and bangs inside quotes, heredocs and comments are silent" {
  expect_clean clean-quoted.fixture
}

@test "without arguments it reads the tracked *.bats files of its checkout, and nothing else" {
  local repo="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$repo/scripts" "$repo/t"
  git -C "$repo" init -q
  cp "$GUARD" "$repo/scripts/"
  cp "$FIXTURES/negative-plain.fixture" "$repo/t/tracked.bats"
  cp "$FIXTURES/negative-plain.fixture" "$repo/t/tracked.fixture"
  cp "$FIXTURES/negative-plain.fixture" "$repo/t/untracked.bats"
  git -C "$repo" add scripts t/tracked.bats t/tracked.fixture
  run "$repo/scripts/check-bats-negations.sh"
  [ "$status" -eq 1 ]
  [ "$output" = "t/tracked.bats:3: a non-final negated command cannot fail the test; write run ! cmd or ! cmd || false" ]
}

@test "without arguments and no tracked *.bats file it cannot evaluate: exit 2" {
  local repo="$BATS_TEST_TMPDIR/repo"
  mkdir -p "$repo/scripts"
  git -C "$repo" init -q
  cp "$GUARD" "$repo/scripts/"
  git -C "$repo" add scripts
  run "$repo/scripts/check-bats-negations.sh"
  [ "$status" -eq 2 ]
  [[ "$output" == *"lists no *.bats file"* ]]
}

@test "an empty directory cannot be evaluated: exit 2" {
  mkdir "$BATS_TEST_TMPDIR/empty"
  run "$GUARD" "$BATS_TEST_TMPDIR/empty"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no *.bats file in directory $BATS_TEST_TMPDIR/empty"* ]]
}

@test "a directory without a *.bats file cannot be evaluated: exit 2" {
  run "$GUARD" "$FIXTURES"
  [ "$status" -eq 2 ]
  [[ "$output" == *"no *.bats file in directory $FIXTURES"* ]]
}

@test "a missing file cannot be evaluated: exit 2, a message and no traceback" {
  run "$GUARD" "$BATS_TEST_TMPDIR/absent.bats"
  [ "$status" -eq 2 ]
  [[ "$output" == *"cannot read $BATS_TEST_TMPDIR/absent.bats"* ]]
  [[ "$output" != *"Traceback"* ]]
}

@test "an unreadable file cannot be evaluated: exit 2, a message and no traceback" {
  cp "$FIXTURES/clean-forms.fixture" "$BATS_TEST_TMPDIR/locked.bats"
  chmod 000 "$BATS_TEST_TMPDIR/locked.bats"
  run "$GUARD" "$BATS_TEST_TMPDIR/locked.bats"
  chmod 600 "$BATS_TEST_TMPDIR/locked.bats"
  [ "$status" -eq 2 ]
  [[ "$output" == *"cannot read $BATS_TEST_TMPDIR/locked.bats"* ]]
  [[ "$output" != *"Traceback"* ]]
}

@test "a python3 that is on PATH but does not run cannot evaluate: exit 2, naming python3" {
  mkdir "$BATS_TEST_TMPDIR/bin"
  printf '#!/usr/bin/env bash\necho "no developer tools" >&2\nexit 1\n' >"$BATS_TEST_TMPDIR/bin/python3"
  chmod +x "$BATS_TEST_TMPDIR/bin/python3"
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run "$GUARD" "$FIXTURES/negative-plain.fixture"
  [ "$status" -eq 2 ]
  [[ "$output" == *"needs a working python3"* ]]
}

@test "the repository's bats suites hold no assertion that cannot fail" {
  run "$GUARD"
  [ "$status" -eq 0 ]
  [ -z "$output" ]
}
