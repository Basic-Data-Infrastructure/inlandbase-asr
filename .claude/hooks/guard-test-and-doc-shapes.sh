#!/usr/bin/env bash
# Blocks three source shapes, each mechanical enough to deny at authoring time:
#
#   1. A working-directory-relative path in a Java test — Path.of("pom.xml"),
#      Path.of("src/…"), Paths.get("target", …), Path.of("../…"). It passes under
#      Surefire, whose working directory is the module, and fails from an IDE or
#      a build started at the repository root. ModuleFiles.at(…) is the fix.
#   2. A test assertion that compares a call with itself —
#      expect(f()).toBe(f()), assertThat(f()).isEqualTo(f()), also when the
#      formatter wraps `.isEqualTo(…)` onto the next line. It cannot fail.
#   3. The same doc tag (@apiNote, @implNote, @implSpec) twice in one comment
#      block, a `/** … */` block or a run of `///` lines. doc-voice.md
#      stratifies a comment into one note per category, so a second same-kind
#      note splits one subject across two, and a reader must read both.
#
# Fires on PreToolUse(Edit|Write|MultiEdit) and judges the NEW content, so code
# the edit does not touch is never punished. For rule 3 an Edit is judged in
# place: the edit is applied to the file on disk, and a repeated tag denies only
# when one of its occurrences comes from the new text.
set -euo pipefail

input="$(cat)"
file="$(jq -r '.tool_input.file_path // empty' <<<"$input")"
[[ -n "$file" ]] || exit 0

# Edits of a MultiEdit are separate fragments; the boundary line keeps rule 3
# from reading two of them as one `///` run.
boundary='@@guard-edit-boundary@@'
new_content="$(jq -r --arg b "$boundary" '
  [ .tool_input.content // empty,
    .tool_input.new_string // empty,
    ((.tool_input.edits // []) | map(.new_string // empty))[]
  ] | join("\n" + $b + "\n")
' <<<"$input")"
[[ -n "$new_content" ]] || exit 0

deny() {
  jq -n --arg r "$1" \
    '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: $r}}'
  exit 0
}

is_test=false
[[ "$file" =~ (\.(spec|test)\.(ts|tsx|js|mjs)|(Test|Tests|IT)\.java)$ ]] && is_test=true

# --- 1. cwd-relative paths in Java tests ---
if [[ "$file" == */src/test/*.java && "$file" != */ModuleFiles.java ]]; then
  hit="$(grep -Eo -m1 '(Path\.of|Paths\.get)\("((src|target)(/[^"]*)?|pom\.xml|\.\./[^"]*)"' <<<"$new_content" || true)"
  [[ -n "$hit" ]] && deny "Working-directory-relative path in a test: $hit

It resolves against the JVM's working directory: green under Surefire (the module directory), red from an IDE or a build started at the repository root. Use ModuleFiles.at(\"pom.xml\") / ModuleFiles.at(\"src/main/java\") from org.bdinetwork.asr.testsupport, which anchors on the module whatever the working directory."
fi

# --- 2. self-comparison assertions ---
if $is_test; then
  # Rejoin a chained call the formatter wrapped: a line opening with `.` continues
  # the previous one.
  unwrapped="$(awk '
    /^[[:space:]]*\./ && NR > 1 { sub(/^[[:space:]]*/, ""); prev = prev $0; next }
    { if (NR > 1) print prev; prev = $0 }
    END { if (NR > 0) print prev }' <<<"$new_content")"
  # One level of nested parentheses in the argument: f(), f('nl'), cache.get(key).
  arg='(([^()]|\([^()]*\))+)'
  hit="$(grep -Eo -m1 "(expect|assertThat)\\($arg\\)\\.(toBe|toEqual|toStrictEqual|isEqualTo|isSameAs)\\(\\2\\)" <<<"$unwrapped" || true)"
  [[ -n "$hit" ]] && deny "Assertion compares a value with itself: $hit

Both sides evaluate the same expression, so this can never fail and proves nothing. Compare against the expected value written out, or against a second, independent computation — e.g. for memoisation, assert the underlying work ran once."
fi

# --- 3. repeated doc tag in one block ---
if [[ "$file" =~ \.(java|ts|tsx|vue|js|mjs)$ ]]; then
  judged="$new_content"
  old_string="$(jq -r '.tool_input.old_string // empty' <<<"$input")"
  if [[ -n "$old_string" && -f "$file" ]]; then
    on_disk="$(cat "$file")"
    new_string="$(jq -r '.tool_input.new_string // empty' <<<"$input")"
    # The replacement stays unquoted: bash 3.2 keeps the quotes of a quoted one
    # as text. Without patsub_replacement (bash 5.2+) an `&` in it stays literal.
    shopt -u patsub_replacement 2>/dev/null || true
    [[ "$on_disk" == *"$old_string"* ]] && judged="${on_disk/"$old_string"/$new_string}"
  fi

  # Every repeated tag, as `@tag<TAB>line of an occurrence`, one row per
  # occurrence after the first. A block is a `/** … */` span or a run of
  # consecutive `///` lines; a tag counts only where a doc line starts with it.
  repeats="$(awk -v boundary="$boundary" '
    function reset() { delete seen; delete first; inblock = 0 }
    {
      line = $0
      if (line == boundary) { reset(); next }
      if (!inblock && line ~ /^[[:space:]]*\/\*\*/) { reset(); inblock = 1; kind = "star" }
      else if (!inblock && line ~ /^[[:space:]]*\/\/\//) { reset(); inblock = 1; kind = "slash" }
      else if (inblock && kind == "slash" && line !~ /^[[:space:]]*\/\/\//) { reset() }
      if (inblock) {
        body = line
        sub(/^[[:space:]]*(\/\*\*|\/\/\/|\*)?[[:space:]]*/, "", body)
        if (match(body, /^@(apiNote|implNote|implSpec)([^A-Za-z]|$)/)) {
          tag = substr(body, 2, RLENGTH - 1); sub(/[^A-Za-z]$/, "", tag)
          if (seen[tag]++) { print "@" tag "\t" first[tag]; print "@" tag "\t" line }
          else first[tag] = line
        }
        if (kind == "star" && line ~ /\*\//) { reset() }
      }
    }' <<<"$judged")"

  hit=""
  while IFS=$'\t' read -r tag occurrence; do
    [[ -n "$tag" ]] || continue
    while IFS= read -r added; do
      [[ "$added" == *"$tag"* && "$occurrence" == *"${added#"${added%%[![:space:]]*}"}"* ]] && { hit="$tag"; break 2; }
    done <<<"$new_content"
  done <<<"$repeats"
  [[ -n "$hit" ]] && deny "$hit appears twice in one doc comment.

The java-coding-standard's doc-voice.md stratifies a comment into one note per category — rationale and advice under @apiNote, implementer duties under @implSpec, this implementation under @implNote — so a second $hit splits one subject across two notes. Merge them into one $hit, or move the second point to the category it belongs to."
fi

exit 0
