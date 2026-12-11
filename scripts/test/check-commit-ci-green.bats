#!/usr/bin/env bats
# scripts/ci/check-commit-ci-green.sh: the verdict for one commit's check runs. gh is
# stubbed (ci-gates/stubs/): a route file maps each request path to a recorded response
# under ci-gates/fixtures/, and every call lands in STUB_LOG.
#
# Run: nix-shell -p bats jq python3 --run 'bats scripts/test/'

load hermetic-stubs

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  SCRIPT="$REPO_ROOT/scripts/ci/check-commit-ci-green.sh"
  SHA="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
  OTHER_SHA="bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
  export STUB_LOG="$BATS_TEST_TMPDIR/stub.log"
  export STUB_ROUTES="$BATS_TEST_TMPDIR/routes"
  : >"$STUB_LOG"
  : >"$STUB_ROUTES"
  export GITHUB_REPOSITORY="owner/repo"
  export PATH="$BATS_TEST_DIRNAME/ci-gates/stubs:$PATH"
  hermetic_stubs "$BATS_TEST_DIRNAME/ci-gates/stubs"
}

# The check runs of $SHA answer with the given fixture.
checkruns_of_sha() {
  echo "repos/owner/repo/commits/$SHA/check-runs $1" >>"$STUB_ROUTES"
}

@test "one failure run: verdict red, exit 1, naming the run and its URL" {
  checkruns_of_sha checkruns-failure.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 1 ]
  [ "${lines[0]}" = "verdict: red" ]
  [[ "$output" == *"unit tests"* ]]
  [[ "$output" == *"https://github.com/Basic-Data-Infrastructure/CNCL-BDI/runs/12"* ]]
}

@test "all runs green, neutral or skipped: verdict green, exit 0" {
  checkruns_of_sha checkruns-green.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 0 ]
  [ "${lines[0]}" = "verdict: green" ]
}

@test "only skipped and neutral runs: exit 2 and no CI ran for this commit" {
  checkruns_of_sha checkruns-skipped-neutral.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"no CI ran for this commit"* ]]
}

@test "no check run on the commit: exit 2 and no CI ran for this commit, with the sha" {
  checkruns_of_sha checkruns-empty.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"no CI ran for this commit"* ]]
  [[ "$output" == *"$SHA"* ]]
}

@test "only the given commit is read: red answers for main, HEAD, a branch and another sha are never asked" {
  checkruns_of_sha checkruns-green.json
  {
    echo "*commits/main/* checkruns-decoy-red.json"
    echo "*commits/HEAD/* checkruns-decoy-red.json"
    echo "*commits/feat/some-branch/* checkruns-decoy-red.json"
    echo "*commits/$OTHER_SHA/* checkruns-decoy-red.json"
    echo "*branches/* checkruns-decoy-red.json"
  } >>"$STUB_ROUTES"
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 0 ]
  [ -s "$STUB_LOG" ]
  while read -r call; do
    [[ "$call" == gh\ * ]]
    [[ "$call" == *"commits/$SHA/check-runs"* ]]
    [[ "$call" != *"main"* && "$call" != *"HEAD"* && "$call" != *"branch"* && "$call" != *"$OTHER_SHA"* ]]
  done <"$STUB_LOG"
}

@test "an in progress run is no verdict: exit 2" {
  checkruns_of_sha checkruns-in_progress.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a queued run is no verdict: exit 2" {
  checkruns_of_sha checkruns-queued.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a cancelled run is no verdict: exit 2" {
  checkruns_of_sha checkruns-cancelled.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a failure run next to an in progress run is still red: exit 1" {
  checkruns_of_sha checkruns-failure-and-in_progress.json
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 1 ]
  [ "${lines[0]}" = "verdict: red" ]
}

@test "no argument: exit 2, usage states the 0/1/2 contract" {
  run "$SCRIPT"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"usage:"* ]]
  [[ "$output" == *"0 green, 1 completed red, 2 no verdict"* ]]
}

@test "two arguments: exit 2, usage states the 0/1/2 contract" {
  run "$SCRIPT" "$SHA" "$OTHER_SHA"
  [ "$status" -eq 2 ]
  [[ "$output" == *"usage:"* ]]
  [[ "$output" == *"0 green, 1 completed red, 2 no verdict"* ]]
}

@test "an argument that is not a 40-hex sha: exit 2, usage states the 0/1/2 contract" {
  for bad in main HEAD abc123 "${SHA}0" "${SHA:1}" "${SHA/a/g}"; do
    run "$SCRIPT" "$bad"
    [ "$status" -eq 2 ]
    [[ "$output" == *"usage:"* ]]
    [[ "$output" == *"0 green, 1 completed red, 2 no verdict"* ]]
  done
  [ ! -s "$STUB_LOG" ]
}

@test "a failing gh is no verdict: exit 2" {
  echo "*check-runs FAIL" >>"$STUB_ROUTES"
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "a non-JSON answer is no verdict: exit 2" {
  checkruns_of_sha nonjson.txt
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
}

@test "jq missing from PATH is no verdict: exit 2" {
  checkruns_of_sha checkruns-green.json
  tools="$BATS_TEST_TMPDIR/tools-without-jq"
  mkdir -p "$tools"
  for tool in bash env dirname awk wc tr sed sort cat; do
    ln -s "$(command -v "$tool")" "$tools/$tool"
  done
  PATH="$BATS_TEST_DIRNAME/ci-gates/stubs:$tools" run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [ "${lines[0]}" = "verdict: none" ]
  [[ "$output" == *"jq"* ]]
}

@test "GITHUB_REPOSITORY unset is no verdict: exit 2" {
  checkruns_of_sha checkruns-green.json
  unset GITHUB_REPOSITORY
  run "$SCRIPT" "$SHA"
  [ "$status" -eq 2 ]
  [[ "$output" == *"GITHUB_REPOSITORY"* ]]
}

@test "no way to skip: the script reads only the allowed environment variables" {
  allowed="GITHUB_REPOSITORY GH_TOKEN GITHUB_TOKEN"
  # Names the script assigns itself are not environment reads.
  assigned="$(grep -hoE '^[[:space:]]*(local )?[A-Za-z_][A-Za-z0-9_]*=' "$SCRIPT" "$REPO_ROOT/scripts/ci/lib/common.sh" | sed -E 's/^[[:space:]]*(local )?//; s/=$//' | sort -u)"
  read_vars="$(cat "$SCRIPT" "$REPO_ROOT/scripts/ci/lib/common.sh" | grep -oE '\$\{?[A-Z][A-Z0-9_]*' | tr -d '${' | sort -u)"
  for name in $read_vars; do
    if grep -qx "$name" <<<"$assigned"; then continue; fi
    [ "$name" = BASH_SOURCE ] && continue
    [[ " $allowed " == *" $name "* ]] || { echo "unexpected environment read: $name"; false; }
  done
  # A self-referencing default (X="${X:-...}") and indirect ${!name} expansion are env reads in disguise.
  run grep -E '([A-Za-z_][A-Za-z0-9_]*)="?\$\{\1:-' "$SCRIPT" "$REPO_ROOT/scripts/ci/lib/common.sh"
  [ "$status" -eq 1 ]
  run grep -F '${!' "$SCRIPT" "$REPO_ROOT/scripts/ci/lib/common.sh"
  [ "$status" -eq 1 ]
  ! grep -iE 'skip|bypass|override|force' "$SCRIPT" "$REPO_ROOT/scripts/ci/lib/common.sh" | grep -v 'skipped'
}
