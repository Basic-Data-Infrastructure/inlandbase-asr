# Sourced by the gh and curl stubs: maps a request path to a fixture.
#
# $STUB_ROUTES is a file of lines `<glob> <target>`, read top to bottom; the first glob that
# matches the request path wins. <target> is a file name under ci-gates/fixtures/, or
# FAIL (the call exits non-zero, as a refused request would). A path nothing matches fails too.

route() {
  local path="$1" glob target fixtures
  fixtures="$here/../fixtures"
  while read -r glob target; do
    [ -n "$glob" ] || continue
    # shellcheck disable=SC2254 # the glob is the route
    case "$path" in
      $glob)
        [ "$target" != FAIL ] || { echo "stub: request refused: $path" >&2; exit 22; }
        cat "$fixtures/$target"
        exit 0
        ;;
    esac
  done <"${STUB_ROUTES:?STUB_ROUTES must be set}"
  echo "stub: no route for $path" >&2
  exit 1
}
