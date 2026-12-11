# Turns untrusted text (test ids, gate output) into text that is safe in a GitHub job
# summary and, framed by sm_output_multiline, in a workflow output. Sourced, never run.
# The escaping is for Markdown and HTML only: `$`, quotes and `$(...)` survive it, so a caller
# must hand the output to a `run:` script through `env:`, never interpolate it inline.
#
# A failed test id comes from a job log, so it is attacker-controllable. Raw, it could inject
# HTML, break a table, open a code span, ping a user or smuggle terminal escapes into the
# summary; and written into $GITHUB_OUTPUT with a delimiter it contains, it could add keys.

# Most failed test ids a summary lists; the rest are counted.
SM_MAX_IDS=50

# Longest id or reason line, in bytes; a longer one is cut and ends in "...".
SM_MAX_LEN=300

# sm_random_hex: 32 lowercase hex characters from the system's random source. Prints nothing
# and fails when the read fails, so a caller never builds a secret from a failed read.
sm_random_hex() {
  local hex
  hex="$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')"
  [[ "$hex" =~ ^[0-9a-f]{32}$ ]] || return 1
  printf '%s' "$hex"
}

# sm_clean <text>: <text> on one line, control characters removed, cut to SM_MAX_LEN bytes
# (never mid-character: a partial trailing character is dropped).
sm_clean() {
  local text bytes
  text="$(printf '%s' "$1" | LC_ALL=C tr -d '\000-\037\177')"
  bytes="$(printf '%s' "$text" | wc -c | tr -d ' ')"
  if [ "$bytes" -gt "$SM_MAX_LEN" ]; then
    text="$(printf '%s' "$text" | head -c "$SM_MAX_LEN" | iconv -c -f UTF-8 -t UTF-8)..."
  fi
  printf '%s' "$text"
}

# sm_escape <text>: <text> on one line, control characters removed and markup neutralised.
sm_escape() {
  sm_clean "$1" | LC_ALL=C sed \
    -e 's/\\/\\\\/g' \
    -e 's/&/\&amp;/g' \
    -e 's/</\&lt;/g' \
    -e 's/>/\&gt;/g' \
    -e 's/|/\\|/g' \
    -e 's/`/\\`/g' \
    -e 's/@/\&#64;/g'
}

# sm_code_span <text>: <text> as one Markdown code span. Backticks inside it are replaced by
# the look-alike U+02CB, so nothing in <text> can close the span; link and image syntax stays
# inert inside it. Markup characters are escaped as in sm_escape.
sm_code_span() {
  local grave
  grave="$(printf '\313\213')"
  printf '`%s`' "$(sm_clean "$1" | LC_ALL=C sed \
    -e "s/\`/$grave/g" \
    -e 's/&/\&amp;/g' \
    -e 's/</\&lt;/g' \
    -e 's/>/\&gt;/g' \
    -e 's/|/\\|/g' \
    -e 's/@/\&#64;/g')"
}

# sm_id_list: read ids, one per line, on stdin; print the first SM_MAX_IDS as a bullet list
# of code spans and then "and N more" when there are further ones. Blank lines are skipped.
sm_id_list() {
  local id n=0
  while IFS= read -r id || [ -n "$id" ]; do
    [ -n "$id" ] || continue
    n=$((n + 1))
    if [ "$n" -le "$SM_MAX_IDS" ]; then
      printf -- '- %s\n' "$(sm_code_span "$id")"
    fi
  done
  if [ "$n" -gt "$SM_MAX_IDS" ]; then
    printf -- '- and %s more\n' "$((n - SM_MAX_IDS))"
  fi
}

# sm_delimiter <value>: a heredoc delimiter that is no line of <value>. SM_FIRST_DELIMITER,
# when set, is tried first (tests use it to force a clash). Fails, printing nothing, when no
# random delimiter can be made.
sm_delimiter() {
  local value="$1" delim="${SM_FIRST_DELIMITER:-}" hex
  while [ -z "$delim" ] || printf '%s\n' "$value" | grep -qxF -- "$delim"; do
    hex="$(sm_random_hex)" || return 1
    delim="SMEOF_$hex"
  done
  printf '%s' "$delim"
}

# sm_output_multiline <file> <key> <value>: append <key> and the multi-line <value> to the
# $GITHUB_OUTPUT-style <file>.
sm_output_multiline() {
  local file="$1" key="$2" value="$3" delim
  delim="$(sm_delimiter "$value")" || return 1
  {
    printf '%s<<%s\n' "$key" "$delim"
    printf '%s\n' "$value"
    printf '%s\n' "$delim"
  } >>"$file"
}
