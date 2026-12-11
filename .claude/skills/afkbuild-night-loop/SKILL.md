---
name: afkbuild-night-loop
disable-model-invocation: true
description: >-
  How to run a NIGHT of AfkBuild — several tickets unattended in one session,
  where what each run leaves behind becomes the next run's input. Use when asked
  to build a list of tickets overnight or one by one, when a run has just
  returned open tickets, findings or questions and you are deciding what to do
  with them, or when a multi-run session is about to stop and report. The rule
  in one line: a night is a loop, not a list — you stop when the remaining work
  is not worth an unattended run, not when the seeded list is empty. NOT for a
  single ticket the user asked for by name (that is /AfkBuild, plus
  launch-afkbuild for the launch form).
---

# afkbuild-night-loop — a night is a loop, not a list

**Reachable only as `/afkbuild-night-loop`.** This skill is not model-invocable.
Everything below is imperative and addressed to whoever runs the night, so an agent
that loads it mid-task concludes it is that orchestrator: the one measured case was a
repo-derivation preflight agent that read this file, seeded a queue of its own, and
shelled out to a nested `claude /AfkBuild` which then wrote to the tracker. The person
driving the night types the command; sub-agents get their scope from their own prompt.

## The rule

**A run returning is not the night being done with its ticket.** A run leaves
things behind: a ticket it could not close, a red it attributed to something
else, findings no rework round applied, questions. Those are the next input to
the same loop. Seeded list empty is not the stop condition — *nothing left worth
an unattended run* is.

```
queue = [seeded tickets]
while queue:
    ticket = queue.pop()          # one run, one ticket
    run    = AfkBuild(ticket)
    verify the run from the branch, not from its report
    fix the false statements on the branch yourself
    queue += [what the run left behind that passes the triage below]
    record everything else in the handoff file
report what is left, and why each one is left
```

The failure this exists to close, measured on the reference night (2026-09-18/19,
the first consumer): four seeded tickets built, five follow-ups identified,
**zero built**, then a stop and a report. Four of those five were finishing or
protecting work that same night had just shipped. The night had hours left. The
operator's model is *keep building until the valuable work runs out*; a report
at the end of the seeded list reads as the job being done when it is a third of
the way through.

## What re-enters the queue, and who may put it there

A run files no tickets (see the harness README, "A run files no tickets"), and
neither do you by default. What a run leaves behind arrives in three shapes, and
each has its own route back into the queue:

1. **A ticket the run left open** (`handBack.toLeaveOpen`, or a ticket that
   simply did not close). The ticket already exists. If the `why` is something a
   fresh unattended run can address — an acceptance criterion shipped half-done,
   a mustFix that did not land — put the **same ticket** back in the queue. An
   unmet acceptance criterion is unfinished business, never new scope and never
   a nice-to-have.
2. **Something that blocks the queue** — the base branch is red, a prerequisite
   is missing. This is the one thing you file on your own: one ticket, built
   **first**, ahead of everything it blocks. Without it every later run measures
   the blocker instead of its own change.
3. **Open nice-to-haves and questions** (`openNiceToHaves`, `questions` in the
   run's result). These are the operator's to choose from. **Do not file them
   and do not build them**, unless the operator said in this session that the
   night may — see the grant below. Run the triage on each anyway and write the
   verdict into the handoff, so the choice in the morning is a yes/no per line
   rather than a re-read of every review.

**The grant.** If the operator says, in the session, that the night may file and
build its own follow-ups, shape 3 opens up: file the ones the triage marks
*build now*, queue them, and leave the rest in the handoff. Record the grant —
quote it — in the handoff file. Without it, a night that files tickets is the
ticket avalanche the no-filing rule exists to stop: measured 2026-10-13, a run
that filed three follow-ups on its own, read by the operator as "we did not
quench the ticket avalanche, but enhanced it".

## Triage: build now, or hold for a human

Apply this to everything a run leaves behind, whether or not you may act on the
verdict tonight.

**Build now** when the item:
- **unblocks the queue** — highest priority, ahead of the thing it blocks;
- **finishes declared, unfinished business** of a ticket already built — an
  acceptance criterion that shipped half-done is not new scope;
- **protects work the night just shipped** — a guard over a load-bearing line
  that nothing currently pins.

**Hold for manual review** when the item:
- needs a **human design decision** — where a seam belongs, what the shape of a
  refactor should be;
- needs a **real browser or real stack** to see it working, which no tier gives
  you unattended;
- has **acceptance criteria you cannot verify unattended**. Say so explicitly in
  the handoff. Building against criteria you cannot check produces a green that
  measures nothing — see `afkbuild-discipline`, "evidence behind a verdict".

The five real cases from the reference night, and why each landed where it did:

| Shape | Verdict |
|---|---|
| The base branch was red on a cold type-check, which blocked **every** frontend ticket in the queue | build now, first. (Fixed by hand mid-session, and only because it was blocking.) |
| Two load-bearing build-file properties pinned by no test: delete either line and the bug returns with the suite fully green | build now — a guard that cannot fail, over work shipped hours earlier |
| Nothing tested that a component starts and stops a background task: deleting the one line that starts it left all 1833 tests green | build now — same shape |
| A handler treated one of two status codes as transient; the acceptance criterion named both and only one was honoured | build now — a **declared** criterion of the ticket just built, shipped half-done. Unfinished business, not new scope |
| Three screens kept byte-identical copies of the same wiring, with a fourth spelling elsewhere | hold — a real refactor whose shape is a judgement call about where the seam belongs |

## Loop shape

**One run per ticket, sequential.** Never one run for all of them.

- The post-processing **between** runs is what feeds the queue. A single run
  over four tickets has no between.
- Each run carries its own `module=` and `main=`.

**`module=` is not cosmetic.** The profile keys the mandatory tier off it. A
ticket launched under the wrong module is gated on the wrong module's tier and
measured on a test total for a diff that contains none of that module's code — a
green that proves nothing about the change. Measured on the reference night: a
frontend-only ticket launched without its `module=` was gated as the backend.
Read the module off the ticket's own diff, per run.

## Per-run disposition of what the review found

Decided per finding, before the next run starts:

1. **A comment or doc that states something FALSE → fix it on the branch now.**
   Commit with a `docs(<TICKET-KEY>):` scope. This is cheap and it does not
   survive a handoff. Four real ones in the reference night: a guard comment
   asserting a config mechanism that does not exist; a config header still
   claiming tests auto-start a container; a comment claiming two status codes
   reach recovery when only one does; a comment naming one test where nine
   exist.
2. **A mustFix that did not land → the ticket is not done.** Do not close it;
   it goes back in the queue (shape 1 above).
3. **Everything else → collect, de-duplicate, prioritise into a durable handoff
   file**, each with its triage verdict. A finding that exists only in the
   transcript is lost when the session ends.

## Guards that cannot fail

The recurring theme of the whole reference night — three separate instances, in
three separate tickets. The question that finds all of them:

> **Delete the line this test is meant to protect. Does the suite still pass?**

Three shapes seen for real:

- A **substring assertion over a token list** — asserting a class string
  contains `flex` is satisfied by a co-present `flex-col`. Assert on whole
  tokens.
- An **existence check on a lookup that throws on a miss** — the assertion can
  only ever be true.
- A test that pins the half of a fix which is **not** load-bearing, leaving the
  half that actually matters unguarded.

**A mutation proof must have its RED observed.** The first attempt at one on the
reference night silently failed: the pattern did not match, the mutation never
applied, and the suite came back green — read as "the guard holds". An
unobserved red is indistinguishable from a mutation that never happened. Print
the mutated hunk, or diff the file, before running the suite.

## Verify, do not trust the report

- Check every `mustFix` against `git show <branch>:<file>`, never against the
  run's prose.
- An **unmeasured** count is not zero and not failed. Check for a live build
  process before believing one.
- For a tier whose evidence is a set of result files, assert that each one
  records at least one test. Counting result *files* passes on a suite that ran
  nothing.

## Traps, each of which cost real time

1. **The Workflow tool derives its toplevel from the current working
   directory.** Launching run 2 from inside run 1's worktree derived that
   worktree as the repo root. `cd` to the repo root immediately before every
   launch, and check `pwd` in the same command.
2. **A gate red on a file the ticket does not own: check the base branch
   first.** An incremental build keyed on a cache hides a real error in a warm
   tree that every fresh worktree finds. Measure from a cold cache or it is not
   a measurement.
3. **A retained worktree's staged change may be BEHIND the branch tip, not
   ahead.** One held a change that would have REVERTED a landed rework fix. The
   question is "is this ahead of the tip or behind it?", never "is there
   uncommitted work?".
4. **A monitor pipeline must flush per line.** A trailing block-buffered filter
   produced 30 minutes of silence that looked exactly like a stalled run. Use a
   filter that flushes on every line (`awk` with `fflush()`); macOS has no
   `stdbuf`.
5. **Silence is never success.** What resolved that false stall was external
   evidence — `git worktree list`, and a live build process in `ps` — not the
   monitor's own narrative.

## Closing the tickets

`launch-afkbuild` states that an agent-launched run always carries `no-close`,
because the safety classifier refuses a sub-agent's tracker writes when no user
invocation is visible.

**An explicit in-session grant changes that.** On the reference night the
operator said, in the session, that the runs were permitted to close tickets.
The four runs were launched **without** `no-close` and every close-out tracker
write succeeded — no refusal, across four runs. Record that grant in the session
where it was given; it is what makes the flagless launch safe. It is a separate
grant from the one that lets the night file follow-ups: neither implies the
other.

The fallback is unchanged and still applies the moment a refusal appears: do the
tracker writes yourself, in the session the operator spoke to, and pass
`no-close` on every remaining run. A refusal is a question for the operator, not
a prompt to re-word.

## Housekeeping to leave behind

- **A durable, prioritised handoff file** — what landed, what is left open and
  why, the open nice-to-haves and questions with their triage verdicts, what
  needs a human at a browser, and any grant the operator gave, quoted.
- **Local branches each with their own upstream.** One left tracking the base
  branch's remote will push there.
- **Leftover worktrees identified but NOT deleted.** Some belong to peer
  sessions; list them with their owner and leave them.
- **Anything a guard hook blocked you from doing, flagged explicitly for the
  human** — a stash entry you cannot drop is not housekeeping you completed.

## See also

- [`launch-afkbuild`](../launch-afkbuild/SKILL.md) — the launch form
  (`scriptPath`, not `name`), the `no-close` rule and the `handBack` contract.
- [`afkbuild-discipline`](../afkbuild-discipline/SKILL.md) — fail-closed
  reporting, evidence behind every verdict, proving work from the branch ref.
- The consuming repository's own operator runbook, if it keeps one — its
  pre-launch prerequisites, its stack's non-defect red signatures and its
  tracker's quirks are the project's, and do not belong here.
