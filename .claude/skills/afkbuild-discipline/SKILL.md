---
name: afkbuild-discipline
description: >-
  Stack-neutral operating discipline for unattended multi-agent build/review/
  close-out workflows, distilled from running AfkBuild for real: fail-closed
  reporting, evidence behind every verdict, proving work from the branch ref,
  confirming location before writing, waiting on long work detached, and never
  capping work silently. Use when designing or reviewing a workflow script, an
  agent prompt, a verification check, or a report schema for an unattended
  pipeline that builds, gates, reviews or closes tickets without a human
  watching — or when triaging why an unattended run reported something that
  turned out not to be true. NOT for AfkBuild's own CNCL-BDI plumbing or
  profile wiring — that is hand-maintained code in baseline/AfkBuild.js, not a
  skill.
---

# afkbuild-discipline — running work with nobody watching

Twenty-seven rules, six categories, one throughline: **the expensive failures in
an unattended run are reporting failures, not build failures.** The build
usually did the right thing. What broke was the chain from "an agent ran" to
"the report says so." Every rule below closes one specific way that chain
broke, in a real run. Requirement numbers refer to the numbered list in the
deleted `afkbuild-spec.md` — recoverable from git history or from Jira ticket
AFK-3, which sorted every one of them into what travels as discipline here and
what stayed behind as code.

For the narrative case studies behind these rules — the shared-worktree
collision, the `{green:true}` schema, the sleep-tolerant wrapper — see
[`reference/unattended-agent-lessons.md`](reference/unattended-agent-lessons.md).
This file states the rules; that one tells the stories.

## 1. Fail-closed reporting

**Never let a crash or an unreadable input produce a silent gap or an invented
status.** A ticket that cannot be read aborts the whole run rather than being
dropped or given a plausible-looking `blocked` status it never earned (#33). A
failure past preflight returns a graceful `status: 'aborted'` report naming
survivor state and how to resume — it never `throw`s into the void (#10). And
when a run does abort, it writes the blocked outcome to every ticket it already
read, before it returns — a real abort that leaves some tickets untouched is
worse than an honest blocked comment on all of them, because it looks like the
run just hasn't gotten there yet (#39).

Why: a crash with no report is exactly the failure class this whole skill
exists to close. An honest `aborted` costs nothing; a silent gap costs whoever
trusts the report next. (req #10, #33, #39)

**A classifier denial is one line; the pending-prompt question is a second,
separate one.** `blocked by safety classifier: <category>` says only that a
call was refused before it was attempted — it says nothing about *why* the
classifier fired, and in particular it does not tell you whether an
interactive OS or IDE permission/consent dialog was sitting on screen at that
same moment with nobody there to click it. The two have looked identical from
inside a run before: an "output too large to classify safely" denial and a
consent-dialog stall are indistinguishable from the report alone unless the
report says which (or neither) was observed. State the pending-prompt
question explicitly and separately — "a prompt was pending", "no prompt was
pending", or "this could not be determined" — rather than folding it into the
classifier's own category text, and never claim more certainty than the run
actually has: an absent signal means unknown, not "no prompt was pending".
This is why the distinction is worth writing down rather than re-deriving from
scratch at the next ambiguous denial.

## 2. Evidence behind a verdict

**A claim of green must carry the evidence that makes it checkable.** Never
accept a bare self-report. A green gate must actually run and pass before
review proceeds, and a red restarts the ticket's agent instead of being talked
past (#5). A schema that only requires `{green: true}` doesn't merely permit an
information-free answer — it teaches a validation retry what the cheapest
legal answer is, which is how a browser-verified run once came back claiming
nothing was verified. Make evidence fields required by the schema, and give
skippable tiers a required sentinel, never a nullable field that reads as
absence either way (#26). The gate verifies every scope a run can change, not
just the primary build, and reports those totals as required evidence — a
green that covers less than what was touched is the same blind spot with a
narrower name (#34). And close-out's success bucket is fed by an independent,
read-only audit that overrides the rework agent's own report; an unconfirmed
finding holds the ticket open rather than closing on the builder's word (#21).

Why: a completion flag that means "an agent was spawned" once let close-out
transition six tickets over three fixes that were never actually there.
Nothing had re-read the findings afterward. (req #5, #21, #26, #34)

## 3. Proving work from the branch ref

**Verify what actually landed by reading the committed ref, never from a
working directory or an agent's own flag.** Every green slice gets one real
commit, with real (non-synthetic) git identity and ticket linkage — that
commit is the object rework and close-out later read (#4). Rework specifically
proves each finding landed by reading the branch (`git rev-parse`, `git show`,
`git diff`), never from the current working directory's state and never from
its own `reworked: true` field (#20).

Why: two rework agents sharing one worktree ran `git switch` against each
other, and each switch silently discarded the other's uncommitted edits.
Three of five verified fixes were lost this way; one agent wrote and
green-tested its fix twice and lost it both times. The only agent that
survived was the one that checked `git log --oneline -1 <branch>` instead of
trusting the branch it had checked out. (req #4, #20)

## 4. The location check

**Confirm where you actually are — cwd, branch, worktree — before you write
anything.** Every agent prompt carries a location-check step that verifies cwd
and branch before any write (#25). Every agent that runs git against a
checkout gets its own worktree, even one that writes nothing — a read-only
agent still needs a checkout it can trust (#40).

Why: most agents inherit the session's cwd and are steered by prompt text
alone. One was observed reading a *previous* run's leftover worktree, so its
whole plan was built from a stale tree it never confirmed it was in. (req #25,
#40)

**Never run an unbounded filesystem scan.** An unpruned `find` from `/` or
from `$HOME`, a recursive `grep` over the whole home directory, or an
`mdfind` fallback reached for when a bounded lookup comes up empty are all
the same mistake: a scan with no floor on how much of the disk it walks.
Resolving a script or skill's path stays bounded to the handful of locations
that can actually hold one — this repo's own tree, a project-scoped skills
directory, a named plugin cache or marketplace root — and never descends
into a protected, unrelated part of a user's home directory (`~/Library`,
`~/Documents`, `~/Desktop`, `~/Pictures`, `~/.Trash`, or their platform
equivalents) on the way there.

Why: on macOS, the first time a process touches one of those protected
locations, the OS raises a TCC consent dialog and blocks until a human
answers it. An unattended run has nobody at the keyboard, so the dialog
never gets answered — the run does not error, it does not time out on its
own, it just stops making progress, silently, for as long as whatever is
waiting on it keeps waiting. A bounded lookup that reports "not found" is a
result the run can act on; an unbounded scan that never returns is a stall
with no verdict at all.

## 5. The detached wait

**Start long work, record how to check it, and block once — never poll it with
filler turns.** Wait on a long build detached: `nohup` it, save the pid, and
run a single blocking wait loop against that pid, then read the result from
the build's own success line rather than the process exit code (#22). Every
agent call that can stall goes through one sleep-tolerant wrapper: retry on
throw, log every retry, and return `null` on exhaustion rather than
re-throwing and taking the whole run down with it (#35).

Why: an agent left to wait without this discipline burns its remaining turns
on filler (`true`, `echo waiting`, re-reading a log) and dies mid-poll — which
then surfaces as a schema crash at zero agent errors, reading like a bug
instead of a starved agent. A detached process, unlike an agent, survives the
workflow's own death: a crashed run usually leaves a finishing build behind,
worth finding and waiting out rather than re-running. (req #22, #35)

## 6. No silent caps

**Report any reduction, skip, truncation, or partial-coverage decision as
such — never present it as the full thing.** An environment-aware build runs
the full suite when it can, and when it can't, skips a piece only behind an
explicit flag that shows up in the report — never a silent skip (#13). The
same applies to a browser-aware gate and e2e coverage: run it when the
environment supports it, and report an honest `SKIP` when it can't, never a
quiet nothing that reads the same as "ran and passed" (#14).

Why: a degraded verdict silently overwriting a fuller one is *poorer than
reality* — one run's second gate replaced the first's minimal result over a
run whose own journal proved eleven suites had executed. (req #13, #14)

## 7. Other disciplines that don't fit the six categories cleanly

**Traceability at runtime.** An unattended run must be self-identifying while
it runs — a banner, per-phase logs, ticket-tagged agent labels — so a human
who checks in mid-run can tell what is happening without waiting for the final
report. Only the principle travels here, not any particular mechanism for
achieving it (#9).

**Tracker lifecycle shape.** A ticket is claimed before building starts,
closed only on success, and a `blocked` label is added and removed by the same
clear rule each time. Only this lifecycle shape is discipline; which commands
implement it is project-specific and stays out of this skill (#15).

**Ownership-of-write.** Only the close-out phase may transition a ticket past
its claim. A building agent's own comment never impersonates a gate result —
if a building agent could write the transition, its self-report and the
verdict become the same untrusted thing (#38).

**Ownership fences.** A scope another owner authors is fenced on every writing
agent: read and check are allowed, write is not. A ticket blocked by a fence
reports the fence rather than routing around it. Only the report-don't-route-
around principle travels here, not the specific fencing mechanism (#36).

**Concurrency bounding — in-process, not cross-run.** Building agents run
under an explicit ceiling on concurrent builders, enforced by an in-process
semaphore. Know exactly what that buys: it bounds one run, not two runs
sharing the same host or cache (#30). Read-only work fans out freely, but
writes into a shared worktree must be serialized, never run in parallel — the
same shared-worktree collision that broke branch-ref evidence (category 3) is
a concurrency bug at its root, not an evidence bug (#19).

**Mid-ticket-stop handling.** An agent that runs out of room inside a ticket
never gets counted as a completed ticket, and the chain refuses to roll the
same stopped ticket forward twice running. A stop mid-work is not progress,
and the next stage along will treat an unmarked stop as if it were absence of
a blocker rather than an unfinished unit (#28).

**False-red re-run-once discipline.** When a red matches a known non-defect
signature, the gate re-runs it exactly once before believing the red. Cheap to
spot, expensive to chase — but re-running twice, or re-running a deterministic
assertion failure, is how a real regression gets talked away instead of fixed
(#24).

**Ambiguous-measurement naming.** When two tiers of a check share the same
shape, a measurement names the actual place it was read from — a path, not
just a tier label. Two totals that look alike by name but come from different
sources is exactly how a surefire/failsafe pair once had their totals swapped
without anyone noticing (#37).

**Honesty about agreed vs. inferred.** An implement prompt states AfkBuild's
own non-negotiables in full — which seams are agreed vs. inferred, commit
discipline, refactor-in-loop — rather than delegating them to an upstream
skill that might not carry them (#31). Review then checks seam placement only
where a human actually agreed the seams; an inferred ticket is forced to
`notChecked` by the script rather than judged as if consent had been given
(#32). Neither of these is optional politeness: a run that collapses "agreed"
and "inferred" reports a confirmation nobody gave.

**Non-destructive git use.** Git operations stay non-destructive — no `reset
--hard`, no `clean -f`, no `push --force`. Surface a blocker in the report
instead of pausing to ask; an unattended run cannot wait on an answer, and a
destructive git command is not a substitute for one (#7).

## See also

[`reference/unattended-agent-lessons.md`](reference/unattended-agent-lessons.md)
carries the full narrative behind every rule above — the worktree collision in
detail, the checks that could never fail, the judgment calls that resisted
being turned into rules at all (how wide to fan out, whether a red is
environmental, whether a report is worth believing).
