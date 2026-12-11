# Shared by the CI gate scripts. Sourced, never run.
#
# Contract of every gate: the first output line is `verdict: green`, `verdict: red` or
# `verdict: none`, and the exit code is 0, 1 or 2 to match. Exit 1 is a completed red;
# exit 2 is no verdict (an unfinished run, a missing tool or credential, an API error,
# a bad argument). A caller treats 1 and 2 alike: it does not promote and fails with
# the printed reason. 2 means wait or re-run; 1 means fix the red or explain it.

CONTRACT='Exit codes: 0 green, 1 completed red, 2 no verdict (unfinished run, missing tool or credential, API error, bad argument).'

# no_verdict <reason...>: print a `verdict: none` report and exit 2.
no_verdict() {
  echo "verdict: none"
  printf '%s\n' "$@"
  exit 2
}

require_jq() {
  command -v jq >/dev/null 2>&1 || no_verdict "jq is not on PATH"
}

require_repository() {
  [ -n "${GITHUB_REPOSITORY:-}" ] || no_verdict "GITHUB_REPOSITORY is not set (expected owner/name)"
}

# gh_json <description> <gh api args...>: leave the response, which must be JSON, in
# GH_JSON. Any gh failure or non-JSON answer ends the gate with no verdict. It returns
# through a variable because no_verdict must exit the gate, not a command substitution.
gh_json() {
  local what="$1" out
  shift
  out="$(gh api "$@" 2>&1)" || no_verdict "gh api failed for $what" "$out"
  printf '%s' "$out" | jq -e . >/dev/null 2>&1 || no_verdict "gh api answered non-JSON for $what" "$out"
  GH_JSON="$out"
}

# jira_get <description> <path> [curl args...]: leave the JSON answer of a GET on
# jira_base<path> in JIRA_JSON. The caller sets jira_base (the site url) and jira_auth
# (email:api-token) first. Any curl failure or non-JSON answer ends the gate with no
# verdict.
jira_get() {
  local what="$1" path="$2" out
  shift 2
  out="$(curl -sS -u "$jira_auth" -H 'Accept: application/json' "$@" "$jira_base$path" 2>&1)" \
    || no_verdict "curl failed for $what" "$out"
  printf '%s' "$out" | jq -e . >/dev/null 2>&1 || no_verdict "Jira answered non-JSON for $what" "$out"
  JIRA_JSON="$out"
}
