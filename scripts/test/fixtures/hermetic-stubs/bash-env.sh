# A caller's rc file: sourced by every non-interactive bash when it is named in BASH_ENV. Puts a
# directory holding a kubectl that exits 99 ahead of everything on PATH. HERMETIC_FAKE_BIN names it.
if [ -n "${HERMETIC_FAKE_BIN:-}" ]; then
  PATH="$HERMETIC_FAKE_BIN:$PATH"
  export PATH
fi
