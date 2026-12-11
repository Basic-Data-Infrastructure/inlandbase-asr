#!/usr/bin/env bash
# Enforces AGENTS.md commit rules (never add Co-Authored-By trailer or
# "Generated with" footer) at commit time, where reminders-by-memory failed.
# Fires on PreToolUse for:
#   - Bash commands containing "git commit"
#   - the IntelliJ agent-bridge git_commit MCP tool
# Deny when the message already contains a forbidden trailer; otherwise
# inject a reminder so the message is written correctly the first time.
set -euo pipefail

input="$(cat)"
tool="$(jq -r '.tool_name // empty' <<<"$input")"

case "$tool" in
  Bash)
    payload="$(jq -r '.tool_input.command // empty' <<<"$input")"
    # "git commit" with optional global options in between (-C <dir>, -c k=v, ...)
    git_commit_re='(^|[;&|[:space:]])git([[:space:]]+-[^[:space:]]+([[:space:]]+[^-[:space:]][^[:space:]]*)?)*[[:space:]]+commit([[:space:]]|$)'
    grep -Eq "$git_commit_re" <<<"$payload" || exit 0
    # These are THIS repository's rules. A session started here runs this hook on
    # every Bash call, including a commit into another repository (`cd <dir> &&
    # git commit`, `git -C <dir> commit`), which follows its own conventions and its
    # own git hooks. Find where the commit lands; if that is a different repository,
    # step aside. Compared by git common dir, so this repo's own worktrees still
    # count as this repo. A target that cannot be resolved is treated as this repo.
    here="$(jq -r '.cwd // empty' <<<"$input")"; here="${here:-$PWD}"
    before_commit="$(grep -Eo "^.*$git_commit_re" <<<"$payload" | head -n1 || true)"
    tok='("[^"]+"|'"'"'[^'"'"']+'"'"'|[^;&|[:space:]]+)'
    resolve_dir() { # <base> <token>
      local d="${2#[\"\']}"; d="${d%[\"\']}"; d="${d/#\~/$HOME}"
      case "$d" in /*) ;; *) d="$1/$d" ;; esac
      printf '%s' "$d"
    }
    cd_tok="$(grep -Eo "(^|[;&|[:space:]])cd[[:space:]]+$tok" <<<"$before_commit" | tail -n1 | sed -E 's/^[;&|[:space:]]*cd[[:space:]]+//' || true)"
    [ -n "$cd_tok" ] && here="$(resolve_dir "$here" "$cd_tok")"
    c_tok="$(grep -Eo "git[[:space:]]+-C[[:space:]]+$tok" <<<"$before_commit" | tail -n1 | sed -E 's/^git[[:space:]]+-C[[:space:]]+//' || true)"
    [ -n "$c_tok" ] && here="$(resolve_dir "$here" "$c_tok")"
    common_dir() { git -C "$1" rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true; }
    project="${CLAUDE_PROJECT_DIR:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)}"
    target_common="$(common_dir "$here")"
    project_common="$(common_dir "$project")"
    if [ -n "$target_common" ] && [ -n "$project_common" ] && [ "$target_common" != "$project_common" ]; then
      exit 0
    fi
    ;;
  *git_commit)
    payload="$(jq -r '.tool_input.message // empty' <<<"$input")"
    ;;
  *)
    exit 0
    ;;
esac

if grep -Eqi 'co-authored-by|generated with' <<<"$payload"; then
  jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: "AGENTS.md forbids Co-Authored-By trailers and \"Generated with\" footers in commit messages. Retry the commit without them."}}'
  exit 0
fi

# Let git's own generated messages through, exactly as .githooks/commit-msg does
# for "Merge "/"Revert "/"fixup! "/"squash! "/"amend! " subjects. Denying them
# here would make the two enforcement points disagree: nothing an agent can write
# would satisfy both. This guard only sees the command line, so it recognises
# them by the shape of the invocation; the message git ends up writing is still
# validated by commit-msg, which is the authority on the actual subject.
case "$tool" in
  Bash)
    if grep -Eq '(^|[[:space:]])(-m|--message|-F|--file)([[:space:]=]|$)' <<<"$payload"; then
      # Subject is on the command line: exempt only if git would have written it.
      if grep -Eq "(^|[[:space:]])(-m|--message)([[:space:]]+|=)[\"']?(Merge|Revert|fixup!|squash!|amend!)[[:space:]]" <<<"$payload"; then
        exit 0
      fi
    else
      # No subject here, so git supplies it -- from another commit, ...
      if grep -Eq '(^|[[:space:]])(--fixup|--squash|--amend|--reuse-message|--reedit-message)([[:space:]=]|$)' <<<"$payload"; then
        exit 0
      fi
      # ... or from the merge/revert/cherry-pick this commit concludes.
      git_dir="$(cd "$(jq -r '.cwd // "."' <<<"$input")" 2>/dev/null && git rev-parse --absolute-git-dir 2>/dev/null || true)"
      if [ -n "$git_dir" ] &&
         { [ -e "$git_dir/MERGE_HEAD" ] || [ -e "$git_dir/REVERT_HEAD" ] || [ -e "$git_dir/CHERRY_PICK_HEAD" ]; }; then
        exit 0
      fi
    fi
    ;;
  *)
    case "${payload%%$'\n'*}" in
      "Merge "*|"Revert "*|"fixup! "*|"squash! "*|"amend! "*) exit 0 ;;
    esac
    ;;
esac

# Require the Jira ticket id (COMP-<n>) in the subject scope. MANDATORY, NO
# opt-out. The user must supply the COMP-number; do not invent one. For a
# trivial chore with no fitting ticket, offer to create a tiny Jira ticket
# tagged "chore" (atlassian-cli skill / acli) and use its id.
# Checked in the scope shape `type(COMP-<n>` rather than anywhere in the text, so
# a ticket id in the body, a branch name or a path does not satisfy it.
if ! grep -Eq '[a-z]+\(COMP-[0-9]+' <<<"$payload"; then
  jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse",
    permissionDecision: "deny",
    permissionDecisionReason: "AGENTS.md: the commit subject MUST reference its Jira ticket in the scope: \"<type>(COMP-<n>[; extra]): <description>\" (e.g. \"fix(COMP-42): ...\"). This is mandatory and has NO opt-out. If you do not have a COMP-number, ASK THE USER for it — do not invent one. If this is a trivial chore with no fitting ticket, offer to create a tiny Jira ticket tagged \"chore\" (atlassian-cli skill / acli) and use its id. Add the COMP-<n> scope NOW and retry."}}'
  exit 0
fi

# NOTE: the former GitHub-issue-reference requirement (#<n> / "no-issue") was
# removed 2026-07-07 — work moved to Jira, so the mandatory COMP-<n> scope above
# is now the sole ticket linkage. See bdi-core/docs/agents/issue-tracker.md.

jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse",
  additionalContext: "Reminder (AGENTS.md): no Co-Authored-By trailer, no \"Generated with\" footer; explain WHY (intent), not just what."}}'
