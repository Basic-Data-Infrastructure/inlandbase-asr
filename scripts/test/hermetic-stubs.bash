# Shared helper for the bats suites that put stub executables first on PATH.
#
#   load hermetic-stubs                  # from scripts/test/
#   load ../../../scripts/test/hermetic-stubs   # from infrastructure/bootstrap-runner/test/
#
#   setup() {
#     export PATH="$BATS_TEST_DIRNAME/stubs:$PATH"
#     hermetic_stubs "$BATS_TEST_DIRNAME/stubs"
#   }
#
# A stub only stands in for the real tool while nothing earlier on PATH answers first. Three
# things in the caller's environment can put something there, and each one turns a stubbed suite
# into one that talks to the real cluster, registry or account:
#   - BASH_ENV and ENV name a file every non-interactive shell sources, including the bash that
#     runs a script under test; one that prepends a directory to PATH outranks the stub.
#   - An exported function of the tool's name outranks PATH.
#   - A directory earlier on PATH than the stub directory holding a tool of the same name.
# Call it after every change of PATH that puts stub directories on it, naming those directories
# in PATH order. The tools it checks are the executables in them, read at the time of the call,
# so a stub added to a directory is checked without touching any caller. A tool in several of
# the directories must resolve to the first of them that holds it. It unsets what it can and
# fails the test, naming the tool, for what it cannot.

# Fails unless bash $1.$2 is at least 4.1 (BASH_VERSINFO supplies the real values).
hermetic_bash_at_least_4_1() { # major minor
  if (($1 < 4 || ($1 == 4 && $2 < 1))); then
    echo "NOT HERMETIC: bash $1.$2 is older than 4.1, which the suites' stubs and scripts need" >&2
    return 1
  fi
}

hermetic_stubs() { # stub-dir... (in PATH order)
  local dir entry tool want checked=" " found=0
  unset BASH_ENV ENV
  hermetic_bash_at_least_4_1 "${BASH_VERSINFO[0]}" "${BASH_VERSINFO[1]}" || return 1
  for dir in "$@"; do
    for entry in "$dir"/*; do
      [[ -f "$entry" && -x "$entry" ]] || continue
      found=1
      tool="${entry##*/}"
      [[ "$checked" == *" $tool "* ]] && continue
      checked+="$tool "
      want="$entry"
      unset -f "$tool"
      if [[ "$(type -t "$tool")" != file || "$(command -v "$tool")" != "$want" ]]; then
        echo "NOT HERMETIC: $tool resolves to $(type "$tool" 2>&1 | head -1), not the stub $want" >&2
        return 1
      fi
    done
  done
  if ((found == 0)); then
    echo "NOT HERMETIC: no stub executable in $*" >&2
    return 1
  fi
}
