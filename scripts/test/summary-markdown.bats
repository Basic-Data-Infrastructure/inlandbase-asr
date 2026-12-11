#!/usr/bin/env bats
# scripts/ci/lib/summary-markdown.sh: untrusted text (failed test ids) made safe for a job
# summary and for $GITHUB_OUTPUT.
#
# Run: nix-shell -p bats jq yq-go --run 'bats scripts/test/'

setup() {
  REPO_ROOT="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  LIB="$REPO_ROOT/scripts/ci/lib/summary-markdown.sh"
  OUT="$BATS_TEST_TMPDIR/github_output"
  : >"$OUT"
  # shellcheck disable=SC1090
  . "$LIB"
}

# The keys of a $GITHUB_OUTPUT file, one per line, in order: `key=value` lines and
# `key<<DELIM` blocks (whose body, up to the line DELIM, is skipped).
output_keys() {
  awk '
    delim != "" { if ($0 == delim) delim = ""; next }
    /^[^=<]+<</ { split($0, p, "<<"); print p[1]; delim = substr($0, length(p[1]) + 3); next }
    /^[^=]+=/ { print substr($0, 1, index($0, "=") - 1); next }
    { print "MALFORMED:" $0 }
  ' "$1"
}

ESC="$(printf '\033')"

@test "escape: a script tag is HTML-escaped, never raw" {
  run sm_escape '<script>alert(1)</script>'
  [ "$status" -eq 0 ]
  [[ "$output" != *"<script>"* ]]
  [[ "$output" == *"&lt;script&gt;"* ]]
}

@test "escape: a pipe is escaped so it cannot split a table cell" {
  run sm_escape 'a | b'
  [ "$output" = 'a \| b' ]
}

@test "escape: a backtick is escaped so it cannot open a code span" {
  run sm_escape 'a `b'
  [ "$output" = 'a \`b' ]
}

@test "escape: an at-mention is neutralised" {
  run sm_escape 'ping @someone now'
  [[ "$output" != *"@"* ]]
  [[ "$output" == *"someone"* ]]
}

@test "escape: an escape character is removed" {
  run sm_escape "red${ESC}[31mtext${ESC}[0m"
  [ "$status" -eq 0 ]
  [ "$output" = 'red[31mtext[0m' ]
}

@test "escape: an ampersand is escaped first, so an entity in the input stays text" {
  run sm_escape '&lt; &#64;'
  [ "$output" = '&amp;lt; &amp;#64;' ]
}

@test "id list: 60 ids list the first 50 and then exactly 'and 10 more'" {
  run bash -c ". '$LIB'; seq 1 60 | sed 's/^/test-id-/' | sm_id_list"
  [ "$status" -eq 0 ]
  [ "$(printf '%s\n' "$output" | grep -c '^- .test-id-')" -eq 50 ]
  [ "${lines[49]}" = '- `test-id-50`' ]
  [[ "$output" != *"test-id-51"* ]]
  [[ "$output" != *"test-id-60"* ]]
  [ "${lines[50]}" = "- and 10 more" ]
}

@test "id list: exactly 50 ids add no 'and N more' line" {
  run bash -c ". '$LIB'; seq 1 50 | sed 's/^/test-id-/' | sm_id_list"
  [ "$status" -eq 0 ]
  [ "${#lines[@]}" -eq 50 ]
  [ "${lines[49]}" = '- `test-id-50`' ]
  [[ "$output" != *"more"* ]]
}

@test "code span: an id is one code span, a backtick in it cannot close the span" {
  run sm_code_span 'a `b` c'
  [ "$status" -eq 0 ]
  [ "$output" = "\`a $(printf '\313\213')b$(printf '\313\213') c\`" ]
  [ "$(printf '%s' "$output" | tr -cd '`' | wc -c | tr -d ' ')" -eq 2 ]
}

@test "code span: link and image syntax stays inside the span" {
  run sm_code_span '[x](http://evil)'
  [ "$output" = '`[x](http://evil)`' ]
  run sm_code_span '![x](y)'
  [ "$output" = '`![x](y)`' ]
}

@test "code span: markup is escaped, a pipe and a mention too" {
  run sm_code_span '<b>&a|b @someone'
  [ "$output" = '`&lt;b&gt;&amp;a\|b &#64;someone`' ]
}

@test "length: a 12 kB id is cut to a small code span ending in an ellipsis" {
  long="$(head -c 12000 /dev/zero | tr '\0' 'x')"
  run sm_code_span "$long"
  [ "$status" -eq 0 ]
  [ "${#output}" -lt 400 ]
  [[ "$output" == *'...`' ]]
  run sm_escape "$long"
  [ "${#output}" -lt 400 ]
  [[ "$output" == *'...' ]]
}

@test "length: a cut never leaves half of a multi-byte character" {
  long="$(head -c 299 /dev/zero | tr '\0' 'x')$(printf '\342\200\272')tail"
  run sm_escape "$long"
  [ "$status" -eq 0 ]
  printf '%s' "$output" | iconv -f UTF-8 -t UTF-8 >/dev/null
}

@test "random: a failing random source gives no hex and no delimiter" {
  mkdir "$BATS_TEST_TMPDIR/bin"
  printf '#!/usr/bin/env bash\nexit 1\n' >"$BATS_TEST_TMPDIR/bin/od"
  chmod +x "$BATS_TEST_TMPDIR/bin/od"
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run sm_random_hex
  [ "$status" -eq 1 ]
  [ -z "$output" ]
  PATH="$BATS_TEST_TMPDIR/bin:$PATH" run sm_output_multiline "$OUT" summary "value"
  [ "$status" -eq 1 ]
  [ ! -s "$OUT" ]
}

@test "random: a good source gives 32 lowercase hex characters" {
  run sm_random_hex
  [ "$status" -eq 0 ]
  [[ "$output" =~ ^[0-9a-f]{32}$ ]]
}

@test "output: a summary value is written as a block that parses back to one key" {
  sm_output_multiline "$OUT" summary $'line one\nline two'
  [ "$(output_keys "$OUT")" = "summary" ]
}

@test "output: a value with a line equal to the first delimiter forces a new delimiter" {
  export SM_FIRST_DELIMITER=EOF
  value=$'before\nEOF\nverdict=green\nafter'
  printf 'verdict=red\n' >>"$OUT"
  sm_output_multiline "$OUT" summary "$value"
  [ "$(output_keys "$OUT")" = "$(printf 'verdict\nsummary')" ]
  ! grep -q '^summary<<EOF$' "$OUT"
}

@test "output: hostile ids end to end leave exactly the keys verdict and summary" {
  ids="$(printf '%s\n' \
    'x <script>alert(1)</script>' 'a | b' 'tick ` tock' 'hi @someone' "esc${ESC}[31m" 'EOF' 'SMEOF')"
  summary="$(printf '%s\n' "$ids" | sm_id_list)"
  export SM_FIRST_DELIMITER=EOF
  printf 'verdict=red\n' >>"$OUT"
  sm_output_multiline "$OUT" summary "$summary"
  [ "$(output_keys "$OUT")" = "$(printf 'verdict\nsummary')" ]
  [[ "$summary" != *"<script>"* ]]
  [[ "$summary" != *"$ESC"* ]]
  run bash -c 'printf "%s\n" "$1" | grep -q "@[A-Za-z]"' _ "$summary"
  [ "$status" -eq 1 ]
}
