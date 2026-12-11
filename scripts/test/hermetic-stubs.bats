#!/usr/bin/env bats
# scripts/test/hermetic-stubs.bash: the helper that makes a stubbed suite independent of the
# caller's environment. Fixtures under fixtures/hermetic-stubs/: a stub directory, a directory
# whose kubectl shadows it, a directory whose kubectl exits 99, and a BASH_ENV file that puts the
# last one first on PATH.
#
# Run: nix-shell -p bats python3 --run 'bats scripts/test/'

load hermetic-stubs

setup() {
  FIX="$BATS_TEST_DIRNAME/fixtures/hermetic-stubs"
}

@test "a stub that resolves first passes" {
  export PATH="$FIX/stubs:$PATH"
  hermetic_stubs "$FIX/stubs"
}

@test "BASH_ENV and ENV are unset, so a child bash starts with the stub first" {
  export HERMETIC_FAKE_BIN="$FIX/fake-bin"
  export BASH_ENV="$FIX/bash-env.sh" ENV="$FIX/bash-env.sh"
  export PATH="$FIX/stubs:$PATH"
  hermetic_stubs "$FIX/stubs"
  [ -z "${BASH_ENV-}" ]
  [ -z "${ENV-}" ]
  run bash -c 'kubectl'
  [ "$status" -eq 0 ]
  [ "$output" = "stub kubectl" ]
}

@test "the fixture BASH_ENV does reach a child bash when nothing unsets it" {
  export HERMETIC_FAKE_BIN="$FIX/fake-bin"
  export BASH_ENV="$FIX/bash-env.sh"
  export PATH="$FIX/stubs:$PATH"
  run bash -c 'kubectl'
  [ "$status" -eq 99 ]
}

@test "a stub shadowed by an earlier PATH directory fails, naming the tool and both paths" {
  export PATH="$FIX/shadow:$FIX/stubs:$PATH"
  run hermetic_stubs "$FIX/stubs"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT HERMETIC: kubectl"* ]]
  [[ "$output" == *"$FIX/shadow/kubectl"* ]]
  [[ "$output" == *"$FIX/stubs/kubectl"* ]]
}

@test "a stub added to the directory later is checked without changing the caller, and reported when shadowed" {
  local stubs="$BATS_TEST_TMPDIR/stubs" shadow="$BATS_TEST_TMPDIR/shadow"
  mkdir -p "$stubs" "$shadow"
  cp "$FIX/stubs/kubectl" "$stubs/"
  export PATH="$shadow:$stubs:$PATH"
  hermetic_stubs "$stubs"
  printf '#!/usr/bin/env bash\necho "stub helm"\n' >"$stubs/helm"
  printf '#!/usr/bin/env bash\necho "shadowing helm"\n' >"$shadow/helm"
  chmod +x "$stubs/helm" "$shadow/helm"
  run hermetic_stubs "$stubs"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT HERMETIC: helm"* ]]
  [[ "$output" == *"$shadow/helm"* ]]
}

@test "a tool in two stub directories must resolve to the first; one in the later directory only must resolve there" {
  local first="$BATS_TEST_TMPDIR/first"
  mkdir -p "$first"
  printf '#!/usr/bin/env bash\necho "first kubectl"\n' >"$first/kubectl"
  printf '#!/usr/bin/env bash\necho "first helm"\n' >"$first/helm"
  chmod +x "$first/kubectl" "$first/helm"
  export PATH="$first:$FIX/stubs:$PATH"
  hermetic_stubs "$first" "$FIX/stubs"
  export PATH="$FIX/stubs:$first:$PATH"
  run hermetic_stubs "$first" "$FIX/stubs"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT HERMETIC: kubectl"* ]]
}

@test "a stub directory without an executable fails, naming the directory" {
  mkdir -p "$BATS_TEST_TMPDIR/empty"
  touch "$BATS_TEST_TMPDIR/empty/not-executable"
  export PATH="$BATS_TEST_TMPDIR/empty:$PATH"
  run hermetic_stubs "$BATS_TEST_TMPDIR/empty"
  [ "$status" -eq 1 ]
  [[ "$output" == *"NOT HERMETIC: no stub executable in $BATS_TEST_TMPDIR/empty"* ]]
}

@test "an exported function of the tool's name is removed" {
  kubectl() { echo "function kubectl"; }
  export -f kubectl
  export PATH="$FIX/stubs:$PATH"
  hermetic_stubs "$FIX/stubs"
  run bash -c 'kubectl'
  [ "$output" = "stub kubectl" ]
}

@test "bash older than 4.1 fails; 4.1 and newer pass" {
  run hermetic_bash_at_least_4_1 3 2
  [ "$status" -eq 1 ]
  [[ "$output" == *"older than 4.1"* ]]
  run hermetic_bash_at_least_4_1 4 0
  [ "$status" -eq 1 ]
  hermetic_bash_at_least_4_1 4 1
  hermetic_bash_at_least_4_1 5 3
}
