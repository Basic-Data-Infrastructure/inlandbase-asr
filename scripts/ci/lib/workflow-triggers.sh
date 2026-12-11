# Matcher for GitHub workflow trigger filters, sourced by the CI checks that ask whether a
# change to given files starts a workflow: scripts/check-deploy-dirs-trigger-nothing.sh and
# scripts/ci/check-keycloak-paths-trigger-tests.sh. Never run.
#
# Entry points:
#   trigger_require_tools                  prints why and returns 2 when bash < 4.4 or yq is missing
#   trigger_evaluate <file> <event> <sample-path>...
#       Evaluates the file's `push` or `pull_request` trigger for a change to only one sample
#       path at a time, on branch main (the pushed branch, or the pull request's base). Prints one line per sample that starts the workflow:
#           FIRES<TAB><sample><TAB><reason>
#       and nothing for a sample that starts nothing. Returns 0 when the file was evaluated and
#       2 when it was not, printing the reason on one line. The caller sets WORK to a writable
#       scratch directory first.
#
# A trigger fires when its branch filter admits the branch (a tags or tags-ignore trigger
# without branches never fires on a branch push) and its path filter admits the sample: no
# path filter at all admits everything, `paths` is evaluated in order with the last matching
# pattern winning and `!` negating, and `paths-ignore` excludes only the files its patterns
# match. A file that cannot be read with certainty is never evaluated: trigger_evaluate
# returns 2 for a file that does not parse, holds more than one YAML document or a map with a
# duplicate key, an `on` or `push`/`pull_request` of a shape the check does not read, a filter
# that is not a string or a non-empty list of non-empty strings, or a pattern outside
# printable ASCII or whose meaning, letter case or ref form GitHub's documentation does not
# settle.

# Matching runs byte by byte in the C locale, so `[a-z]` and case folding mean the same on
# every runner whatever its locale; check_pattern refuses a pattern outside printable ASCII.
export LC_ALL=C

TRIGGER_BRANCH=main
# The samples of the evaluation in progress; set by trigger_evaluate, read by `undecided`.
declare -a TRIGGER_SAMPLES=()

trigger_require_tools() {
  if ((BASH_VERSINFO[0] < 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] < 4))); then
    echo "error: bash >= 4.4 is required, found $BASH_VERSION" >&2
    return 2
  fi
  if ! command -v yq >/dev/null 2>&1; then
    echo "error: yq (mikefarah v4) is required but not on PATH" >&2
    return 2
  fi
}

# class_is_documented <set>: succeeds when the text between `[` and `]` holds only what
# GitHub's filter pattern cheat sheet defines: "`[]` Matches one alphanumeric character
# listed in the brackets or included in ranges. Ranges can only include `a-z`, `A-Z`, and
# `0-9`." A range is read in ascending order within one of those three.
class_is_documented() {
  local cls=$1 j lo hi set before_lo before_hi
  [[ -n $cls ]] || return 1
  for ((j = 0; j < ${#cls}; j++)); do
    lo=${cls:j:1} hi=${cls:j:1}
    if [[ ${cls:j+1:1} == - && -n ${cls:j+2:1} ]]; then hi=${cls:j+2:1}; j=$((j + 2)); fi
    for set in abcdefghijklmnopqrstuvwxyz ABCDEFGHIJKLMNOPQRSTUVWXYZ 0123456789 ''; do
      [[ -n $set ]] || return 1
      [[ $set == *"$lo"* && $set == *"$hi"* ]] || continue
      before_lo=${set%%"$lo"*} before_hi=${set%%"$hi"*}
      ((${#before_lo} <= ${#before_hi})) || return 1
      break
    done
  done
  return 0
}

# glob_to_regex <glob> <branch|path>: GitHub filter glob -> anchored ERE, following GitHub's
# filter pattern cheat sheet. `*` "Matches zero or more characters, but does not match the
# `/` character", `**` "Matches zero or more of any character", `?` "Matches zero or one of
# the preceding character", `+` "Matches one or more of the preceding character", and
# `[...]` is read by class_is_documented. Escaping is documented only in the branches and
# tags sections, which name the special characters `*`, `**`, `+`, `?`, `!` "and others" and
# say "you need to escape each of these special characters with `\`"; so in a branch pattern
# a `\` before `*`, `+`, `?` or `!` makes that character literal. Returns 2, printing which
# construct, for a pattern the documentation gives no meaning to: a `?` or `+` with no
# preceding character (at the start, after `*` or `**`, or after another `?` or `+`), a `\`
# with nothing after it, before any other character, or anywhere in a path pattern, a brace,
# a `[` with no closing `]`, or a class beyond alphanumeric characters and ranges (which
# includes a class starting with `!`).
glob_to_regex() {
  local g=$1 kind=$2 out='^' atom='' quantified=false i c rest cls
  for ((i = 0; i < ${#g}; i++)); do
    c=${g:i:1}
    case $c in
      '*')
        out+=$atom; atom=''; quantified=false
        if [[ ${g:i+1:1} == '*' ]]; then
          if [[ ${g:i+2:1} == '/' ]]; then out+='(.*/)?'; i=$((i + 2)); else out+='.*'; i=$((i + 1)); fi
        else
          out+='[^/]*'
        fi ;;
      '?' | '+')
        if [[ -z $atom ]] || $quantified; then
          echo "has a '$c' with no preceding character"
          return 2
        fi
        atom+=$c; quantified=true ;;
      '[')
        rest=${g:i+1}
        if [[ $rest != *']'* ]]; then
          echo "has a '[' with no closing ']'"
          return 2
        fi
        cls=${rest%%]*}
        if ! class_is_documented "$cls"; then
          echo "has a [...] class that is not alphanumeric characters and a-z, A-Z or 0-9 ranges"
          return 2
        fi
        out+=$atom; atom="[$cls]"; quantified=false
        i=$((i + ${#cls} + 1)) ;;
      '\')
        if ((i + 1 == ${#g})); then
          echo "ends in a trailing '\\' with nothing to escape"
          return 2
        fi
        if [[ $kind == path ]]; then
          echo "has a '\\' in a path pattern, where escaping is not documented"
          return 2
        fi
        i=$((i + 1)); c=${g:i:1}
        out+=$atom; quantified=false
        case $c in
          '*' | '+' | '?') atom="\\$c" ;;
          '!') atom=$c ;;
          *)
            echo "has a '\\' before a character the documentation does not list as special"
            return 2 ;;
        esac ;;
      '{' | '}')
        echo "has a brace, which the documentation does not define"
        return 2 ;;
      '.' | '(' | ')' | ']' | '^' | '$' | '|')
        out+=$atom; atom="\\$c"; quantified=false ;;
      *) out+=$atom; atom=$c; quantified=false ;;
    esac
  done
  printf '%s%s$' "$out" "$atom"
}

# printable <text>: the text without control characters, a newline included, so a value
# taken from a workflow file never starts a log line of its own.
printable() {
  printf '%s' "$1" | LC_ALL=C tr -d '\000-\037\177'
}

# check_pattern <glob> <as-written> <branch|path>: returns 2, printing why, when the glob
# cannot be read with certainty. Otherwise stores its regex in REGEX for glob_matches;
# glob_to_regex emits only regexes bash accepts.
declare -A REGEX=()
check_pattern() {
  local re
  if [[ $2 == *[![:print:]]* ]]; then
    echo "pattern '$(printable "$2")' holds a character outside ASCII or a control character"
    return 2
  fi
  # A lone `!` negates nothing, and an empty glob has no regex to store.
  if [[ -z $1 ]]; then
    echo "pattern '$(printable "$2")' is a lone '!' with nothing to negate"
    return 2
  fi
  # The documentation does not say whether a filter value is trimmed, so whitespace at either
  # end could be part of the pattern or ignored; a comma could separate patterns or be literal.
  if [[ $2 =~ ^[[:space:]] || $2 =~ [[:space:]]$ || $1 =~ ^[[:space:]] ]]; then
    echo "pattern '$(printable "$2")' has leading or trailing whitespace, which the documentation does not define"
    return 2
  fi
  if [[ $2 == *,* ]]; then
    echo "pattern '$(printable "$2")' holds a comma, which the documentation does not define"
    return 2
  fi
  if [[ $1 == '!'* ]]; then
    echo "pattern '$(printable "$2")' starts with '!!', which the documentation does not define"
    return 2
  fi
  # "Path patterns must match the whole path, and start from the repository's root" does not
  # say what a leading or trailing `/` means.
  if [[ $3 == path && ($1 == /* || $1 == */) ]]; then
    echo "pattern '$(printable "$2")' starts or ends with '/'"
    return 2
  fi
  if ! re=$(glob_to_regex "$1" "$3"); then
    echo "pattern '$(printable "$2")' $re"
    return 2
  fi
  REGEX[$1]=$re
  undecided "$1" "$2" "$3"
}

# undecided <glob> <as-written> <branch|path>: returns 2, printing why, when the glob's match
# against a subject this check probes depends on something the documentation does not
# state: whether matching is case-sensitive (the glob misses the subject as written but
# matches it with letter case ignored), or, for a branch pattern, whether it is evaluated
# against the short name or "the Git ref's name" (it misses main but matches refs/heads/main).
undecided() {
  local re=${REGEX[$1]} s
  local -a subjects
  if [[ $3 == branch ]]; then subjects=("$TRIGGER_BRANCH"); else subjects=("${TRIGGER_SAMPLES[@]}"); fi
  for s in "${subjects[@]}"; do
    [[ $s =~ $re ]] && continue
    shopt -s nocasematch
    if [[ $s =~ $re ]]; then
      shopt -u nocasematch
      echo "pattern '$(printable "$2")' matches $s only with letter case ignored, which the documentation does not settle"
      return 2
    fi
    shopt -u nocasematch
  done
  # Letter case ignored here too, so REFS/HEADS/main is caught as well.
  shopt -s nocasematch
  if [[ $3 == branch && ! $TRIGGER_BRANCH =~ $re && refs/heads/$TRIGGER_BRANCH =~ $re ]]; then
    shopt -u nocasematch
    echo "pattern '$(printable "$2")' matches refs/heads/$TRIGGER_BRANCH but not $TRIGGER_BRANCH, and the documentation does not settle which is matched"
    return 2
  fi
  shopt -u nocasematch
  return 0
}

# glob_matches <glob> <subject>: the regex check_pattern stored for the glob matches.
glob_matches() {
  [[ $2 =~ ${REGEX[$1]} ]]
}

glob_any() {
  local subject=$1 p
  shift
  for p in "$@"; do glob_matches "$p" "$subject" && return 0; done
  return 1
}

# admitted <subject> <pattern>...: ordered include/exclude evaluation, last match wins.
admitted() {
  local subject=$1 p excluded=1
  shift
  for p in "$@"; do
    if [[ $p == '!'* ]]; then
      glob_matches "${p:1}" "$subject" && excluded=1
    else
      glob_matches "$p" "$subject" && excluded=0
    fi
  done
  return $excluded
}

# yq_one <file> <expr>: prints the expression's result, which must be one non-empty line;
# anything else returns 2, so an unexpected shape never passes for an answer.
yq_one() {
  local out
  out=$(yq "$2" "$1") || return 2
  if [[ -z $out || $out == *$'\n'* ]]; then
    echo "error: unexpected result from yq query $2" >&2
    return 2
  fi
  printf '%s\n' "$out"
}

# Reads the string-or-list value at yq path $2 of file $1, one item per line. The outer
# parentheses keep both branches on the value: yq reads `A | B, C` as `(A | B), C`.
yq_items() {
  yq "$2 | ((select(tag == \"!!seq\") | .[]), select(tag == \"!!str\"))" "$1"
}

# filter_is_readable <file> <event> <key>: succeeds when filter <key> of the event is a string
# or a non-empty list of strings; otherwise prints why and returns 2.
filter_is_readable() {
  local file=$1 ev=$2 k=$3 kind count others breaks empties
  kind=$(yq_one "$file" ".on.$ev[\"$k\"] | tag") || return 2
  case $kind in
    '!!str') ;;
    '!!seq')
      count=$(yq_one "$file" ".on.$ev[\"$k\"] | length") || return 2
      others=$(yq_one "$file" ".on.$ev[\"$k\"] | [.[] | select(tag != \"!!str\")] | length") || return 2
      [[ $count != 0 && $others == 0 ]] || kind=unreadable ;;
    *) kind=unreadable ;;
  esac
  if [[ $kind == unreadable ]]; then
    echo "$ev filter '$k' is not a string or a non-empty list of strings"
    return 2
  fi
  # Patterns are read one per line, so a pattern holding a line break would be read as two.
  breaks=$(yq_one "$file" ".on.$ev[\"$k\"] | [.. | select(tag == \"!!str\") | select(test(\"\\n\"))] | length") || return 2
  if [[ $breaks != 0 ]]; then
    echo "$ev filter '$k' holds a pattern with a line break"
    return 2
  fi
  empties=$(yq_one "$file" ".on.$ev[\"$k\"] | [.. | select(tag == \"!!str\") | select(. == \"\")] | length") || return 2
  if [[ $empties != 0 ]]; then
    echo "$ev filter '$k' holds an empty pattern"
    return 2
  fi
  return 0
}

# load_items <array-name> <file> <yq-path>: fills the named array from yq_items.
# Returns 2 when yq fails, so a read error never passes for an empty filter.
load_items() {
  local -n target=$1
  local out
  out=$(yq_items "$2" "$3") || return 2
  target=()
  [[ -z $out ]] || mapfile -t target <<<"$out"
}

# trigger_evaluate <file> <event> <sample-path>...: see the header. Returns 2 when the file
# cannot be evaluated.
trigger_evaluate() {
  local file=$1 ev=$2 on_type ev_type count
  TRIGGER_SAMPLES=("${@:3}")
  yq '.' "$file" >/dev/null 2>&1 || return 2
  # Every query below reads one document; a file holding several would be read piecemeal.
  local documents
  documents=$(yq ea '[.] | length' "$file") || return 2
  if [[ $documents != 1 ]]; then
    echo "file holds $documents YAML documents, a workflow is one"
    return 2
  fi
  # Anchors, aliases and merge keys are resolved before anything is read, merge keys as the
  # YAML spec defines them (a key written next to `<<` wins over the merged one).
  yq --yaml-fix-merge-anchor-to-spec=true 'explode(.)' "$file" >"$WORK/doc.yml" 2>/dev/null || return 2
  file=$WORK/doc.yml
  count=$(yq_one "$file" '[.. | select(tag == "!!map") | select((keys | length) != (keys | unique | length))] | length') || return 2
  if [[ $count != 0 ]]; then
    echo "a map holds a duplicate key"
    return 2
  fi

  on_type=$(yq_one "$file" '.on | tag') || return 2
  case $on_type in
    '!!null') return 0 ;;
    '!!str')
      [[ $(yq_one "$file" '.on | test("^[a-z_]+$")') == true ]] || { echo "'on' is not an event name"; return 2; }
      [[ $(yq_one "$file" ".on == \"$ev\"") == true ]] || return 0
      ev_type='!!null' ;;
    '!!seq')
      count=$(yq_one "$file" '[.on[] | select(tag != "!!str")] | length') || return 2
      [[ $count == 0 ]] || { echo "'on' lists something other than event names"; return 2; }
      count=$(yq_one "$file" '[.on[] | select(test("^[a-z_]+$") | not)] | length') || return 2
      [[ $count == 0 ]] || { echo "'on' lists something other than event names"; return 2; }
      count=$(yq_one "$file" "[.on[] | select(. == \"$ev\")] | length") || return 2
      [[ $count != 0 ]] || return 0
      ev_type='!!null' ;;
    '!!map')
      [[ $(yq_one "$file" ".on | has(\"$ev\")") == true ]] || return 0
      ev_type=$(yq_one "$file" ".on.$ev | tag") || return 2 ;;
    *) echo "'on' is neither an event name, a list of event names nor a map"; return 2 ;;
  esac
  if [[ $ev_type != '!!null' && $ev_type != '!!map' ]]; then
    echo "'$ev' is neither empty nor a map of filters"
    return 2
  fi

  local -a branches=() branches_ignore=() paths=() paths_ignore=()
  local has_branches=false has_tags=false has_tags_ignore=false has_branches_ignore=false has_paths=false has_paths_ignore=false
  if [[ $ev_type == '!!map' ]]; then
    local k
    for k in branches branches-ignore tags tags-ignore paths paths-ignore; do
      local has
      has=$(yq_one "$file" ".on.$ev | has(\"$k\")") || return 2
      [[ $has == true ]] || continue
      # A present filter is a string or a non-empty list of strings; anything else (a number,
      # no value, an empty list, a non-string item) is no filter this check can read.
      filter_is_readable "$file" "$ev" "$k" || return 2
      case $k in
        branches) has_branches=true; load_items branches "$file" ".on.$ev.branches" || return 2 ;;
        branches-ignore) has_branches_ignore=true; load_items branches_ignore "$file" ".on.$ev.branches-ignore" || return 2 ;;
        tags) has_tags=true ;;
        tags-ignore) has_tags_ignore=true ;;
        paths) has_paths=true; load_items paths "$file" ".on.$ev.paths" || return 2 ;;
        paths-ignore) has_paths_ignore=true; load_items paths_ignore "$file" ".on.$ev.paths-ignore" || return 2 ;;
      esac
    done
  fi

  local p
  for p in "${branches[@]}"; do check_pattern "${p#!}" "$p" branch || return 2; done
  for p in "${paths[@]}"; do check_pattern "${p#!}" "$p" path || return 2; done
  # The cheat sheet defines `!` only as negating previous positive patterns, which says
  # nothing of what it does inside an ignore list.
  for p in "${branches_ignore[@]}" "${paths_ignore[@]}"; do
    if [[ ${p:0:1} == '!' ]]; then
      echo "pattern '$(printable "$p")' starts with '!' inside an ignore list"
      return 2
    fi
  done
  for p in "${branches_ignore[@]}"; do check_pattern "$p" "$p" branch || return 2; done
  for p in "${paths_ignore[@]}"; do check_pattern "$p" "$p" path || return 2; done

  # A tag-only filter (tags or tags-ignore) never fires for a branch push.
  if ($has_tags || $has_tags_ignore) && ! $has_branches && ! $has_branches_ignore; then return 0; fi
  if $has_branches && ! admitted "$TRIGGER_BRANCH" "${branches[@]}"; then return 0; fi
  if $has_branches_ignore && glob_any "$TRIGGER_BRANCH" "${branches_ignore[@]}"; then return 0; fi

  local s
  for s in "${TRIGGER_SAMPLES[@]}"; do
    if $has_paths; then
      if admitted "$s" "${paths[@]}"; then printf 'FIRES\t%s\tpaths admits %s\n' "$s" "$s"; fi
    elif $has_paths_ignore; then
      if ! glob_any "$s" "${paths_ignore[@]}"; then
        printf 'FIRES\t%s\tpaths-ignore does not exclude %s\n' "$s" "$s"
      fi
    else
      printf 'FIRES\t%s\tno path filter, fires for every %s to %s\n' "$s" "$ev" "$TRIGGER_BRANCH"
    fi
  done
  return 0
}
