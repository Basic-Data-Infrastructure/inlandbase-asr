---
name: review-sweep
description: >-
  Review pull requests with mattpocock-skills:code-review and security-review,
  then act on every finding: fix the mechanical ones on the branch, ticket and
  triage the real must-fixes. Use when asked to review one or more PRs or
  branches ("kick off reviews", "review and fix"), when orchestrating reviews
  from a chief-of-staff or night-loop session, or when deciding what to do with
  the review findings of an AfkBuild run.
---

# Review sweep

One pass per pull request: review, sort the findings, fix, ticket, report.

## 1. Run both reviews in this session

Invoke `mattpocock-skills:code-review` and `security-review` with the Skill tool
**in the session the user spoke to**, once per pull request, each PR as its own
diff (`git diff origin/<base>...origin/<head>`, three-dot).

Both skills start their own agents, and a subagent cannot start agents. Handed
to a subagent, a review silently degrades into one hand-done pass that still
reads like a full review. This holds for an orchestrator too: the review skills
are the exception to "all work in subagents". The hook
`.claude/hooks/guard-review-delegation.sh` denies a PR-review `Agent` spawn
when neither skill ran since the user's last message.

Keep at most three pull requests in flight; each one starts up to three agents.

**Done when** every PR has a standards, a spec and a security result.

## 2. Sort every finding

|                  | **mechanical**: a one-liner, a rename, a wrong path, a missing quote, a comment or doc that states something false, an assertion that cannot fail and has an obvious fix | **needs design**: more than a few lines, or behaviour beyond the PR's ticket |
|------------------|-------------------|-----------------------------------------------|
| **must-fix**: a defect, a false claim, an unmet acceptance criterion, a security issue, a hard standards breach | fix now (§3) | ticket and triage (§4) |
| **nice-to-have**: a smell, style, could-be-better | fix now (§3) | one line in the report; filed nowhere |

Unsure whether it is a must-fix: it is a nice-to-have. Unsure whether it is
mechanical: it needs design.

**Done when** every finding sits in exactly one cell.

## 3. Fix the mechanical findings

Hand them to one fixer subagent per PR; the fixer needs no review skill. Its
rules:

- Never switch the branch of the shared checkout. Work in a detached worktree
  under `$CLAUDE_JOB_DIR/tmp/`, commit there, push with a plain fast-forward
  `git push origin HEAD:<head>`, remove the worktree afterwards.
- A rejected push: fetch, merge the remote branch into the commit (a merge
  commit), push again. Never force-push, never rebase. PR stacks: see
  [`bdi-core/docs/agents/pr-stacks.md`](../../../bdi-core/docs/agents/pr-stacks.md).
- Commit subject `fix(COMP-<n>): …` or `docs(COMP-<n>): …` with the PR's own
  ticket, inline `-m`, body says why.
- Keep each fix minimal. Never weaken, skip or delete a test; leave
  `.afkbuild/compliance-ledger.jsonl` alone.
- Run the gate that covers the changed file and report its result.
- Merge nothing, release nothing, touch no cluster or registry.

**Done when** every mechanical finding has a pushed commit sha and a gate
result, or a stated reason it could not be fixed.

## 4. Ticket and triage the real must-fixes

1. Search COMP for an existing ticket first (`--paginate`).
2. File one `Subtask` under the PR ticket's parent, or a `Taak` when none
   fits. Write the **description** in the one ticket layout of
   [`bdi-core/docs/agents/issue-tracker.md`](../../../bdi-core/docs/agents/issue-tracker.md)
   (TL;DR and why, build contract with testable acceptance criteria and seams,
   agent brief with file paths, refinement log), published with
   `.claude/skills/atlassian-cli/scripts/jira-publish.py`. Label
   `needs-triage`; link it Relates to the PR's ticket.
3. Triage it with `mattpocock-skills:triage`, in a named subagent the user can
   visit afterwards. A question only a human can answer keeps the ticket on
   `needs-triage`, with the question written in the ticket. Otherwise it gets
   a state and a category label per
   [`bdi-core/docs/agents/triage-labels.md`](../../../bdi-core/docs/agents/triage-labels.md).

**Done when** every real must-fix has a ticket URL and a triage state.

## 5. Report

Per PR, key points first: head before → after; each fix (sha, file:line, what
was wrong); each ticket (URL, triage state, open question if any); the
needs-design nice-to-haves, one line each, so the user can promote one; the
gate results; the verdict, safe to merge or not, and why.
