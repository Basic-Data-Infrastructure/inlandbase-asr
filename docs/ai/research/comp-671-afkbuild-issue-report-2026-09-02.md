# Reporting an AfkBuild problem

Filled in per [`afkbuild-issue-template.md`](../../../bdi-core/docs/agents/afkbuild-issue-template.md), for COMP-671. Not emailed by
this agent — no email capability — left here as the deliverable for a human to forward, per that template's own
process, since `.claude/workflows/AfkBuild.js` is machine-vendored and this repo's own
[`afkbuild-update.md`](../../../bdi-core/docs/agents/afkbuild-update.md) says "never hand-edit it."

---

**Harness revision:** `06192bc44b96d7d1524afdd2ff1af183cc8e6105` (read from `HARNESS_REVISION` near the top of
`.claude/workflows/AfkBuild.js`, this repo's currently-vendored copy)

**Profile:** cncl-bdi

**What happened:**

COMP-671 reports: the green-gate phase's standard-rung verify agent reported a round as `UNMEASURED` after ~91
seconds despite a 16.8-minute wait budget, and the run's `reattachPlan()`/`reattachPrompt()` recovery step never
fired — no reattach agent appears in that run's journal, and no round 2/3 gate call was dispatched either. All four
tickets in that run had to be verified and closed by hand. Full original report, evidence and journal/script paths:
the COMP-671 Jira description (topsectorlogistiek.atlassian.net), reproduced in full in this repo's Jira history —
not duplicated here since it is long and already recorded there verbatim.

I (an agent picking up COMP-671 under a later AfkBuild run, 2026-09-02) investigated the CURRENTLY VENDORED copy of
`.claude/workflows/AfkBuild.js` (`HARNESS_REVISION` above) against the two concrete hypotheses COMP-671's own
"Suggested fix directions" named, and could not reproduce either as an active defect in this revision:

1. **pid/pidfile regex miss.** I ran `reattachTargetFrom`'s regex
   (`/\bpid[:\s]+(\d+)\b/i` and `/\bpid ?file[:\s]+(\S+)/i`) against the exact `buildLine` text quoted in COMP-671's
   description ("...pid 64479/64480 java process still alive at etime 01:31...log at
   /tmp/verify-standard-560-2.log, pid file /tmp/verify-standard-560-2.log.pid.") in an isolated Node REPL. Both
   regexes matched correctly (`pid: "64479"`, `pidfile: "/tmp/verify-standard-560-2.log.pid"` after
   `stripTrailingPunct` correctly strips the trailing period) — `reattachPlan()` returns a non-null target for this
   exact text in the current revision, so `needsReattach()` should evaluate `true` given an `UNMEASURED` verdict.
2. **Round-loop short-circuit.** Read through the `while (round < GATE_FIX_ROUNDS)` loop (~line 3331) and
   `recoverUnmeasured()` (~line 3271): in the current revision, `recoverUnmeasured(g, verdict, round, "Green gate")`
   is called unconditionally on every round, whether or not the gate agent "died", immediately after `verdict` is
   computed — the reattach step is not behind any conditional that could skip it for the scenario COMP-671
   describes (a live agent that returned an `UNMEASURED` report, not one that returned nothing).

I did find, and can confirm as fully consistent with COMP-671's evidence, why the round was classified
`UNMEASURED` in the first place: `gateVerdict()`'s `buildLineDisclaimed()` check (~line 551,
`NO_VERDICT_MARKERS`) matches the literal substrings `"still alive"` and `"actively running"`, both of which are
present in the quoted `buildLine` — so the round is correctly (by this harness's own design) read as unmeasured
rather than as a false green or false red. That part of the pipeline is working as intended; it is not the bug.

I also read the current `gatePrompt()`'s `WAIT_POLICY` prose in full: it already carries extensive, specific
reinforcement of exactly COMP-671's failure mode, including the sentence *"This ticket's own run reported
UNMEASURED after about a tenth of that, having blocked once. Keep waiting instead."* — which reads as if it were
already written in direct response to this exact incident. This strongly suggests the prompt-text half of
COMP-671's "Suggested fix directions" (item 3: strengthen the wait-policy prose) has already landed upstream,
between the 2026-08-19 incident and this `06192bc` revision.

Given (1) and (2) above did not reproduce, and (3) already looks addressed, I could not identify a concrete,
reproducible defect in the CURRENTLY VENDORED code to fix. Two explanations I cannot distinguish between from
inside this repo alone:

- The regex/control-flow bug COMP-671 hypothesised was never the actual root cause (a third possibility neither of
  COMP-671's two hypotheses named), and whatever caused the 2026-08-19 incident is not visible from a static read
  of this revision — it may be transient/environmental (e.g. `withBuildSlot()` concurrency, a `resilientAgent()`
  retry/timeout interaction, or the gate SUBAGENT's own live behaviour rather than this script's control flow).
- The bug was real in whatever revision ran on 2026-08-19 and has since been fixed upstream (in the `afkbuild`
  Bitbucket repo), and `06192bc` already carries the fix — in which case COMP-671 is stale against the currently
  vendored harness and should be closed as already-resolved-upstream, not built against.

**What you expected instead:**

Either a reproducible defect in the vendored harness I could point at and (per COMP-861's precedent) locally
splice a fix for, or confirmation that this was already fixed upstream so the ticket can close as resolved. Neither
is achievable from inside this repository: the harness source (the `afkbuild` Bitbucket package) is not checked out
here, this repo has no test harness for `.claude/workflows/AfkBuild.js` at all, and — most importantly — this
repo's own process documentation is explicit that this file must never be hand-edited outside the vendor/splice
tooling (`bdi-core/docs/agents/afkbuild-update.md`): *"`.claude/workflows/AfkBuild.js` here is generated — never hand-edit
it."* COMP-861's own commit history (`chore(COMP-861): re-splice the vendored harness after a plain re-vendor
reverted it`) is a concrete precedent of exactly what goes wrong when that rule is not followed: a local edit here
gets silently discarded by the next `vendor-afkbuild.sh --write`.

**How to reproduce it:** See COMP-671's own Jira description for the original run's exact reproduction (workflow
run `wf_0e56a066-72d`, base `main=feat/COMP-560`, integration branch `integration/COMP-560-2`, 2026-08-19). I did
not attempt to reproduce the live-agent race live: it requires an actual multi-hour AfkBuild run against a
standard/full-tier verify, which this investigation's context budget did not allow, and which — being a live-LLM
gate agent's own runtime decision to stop waiting — may not be reliably reproducible on demand regardless.

**Anything else worth knowing:**

- This ticket (COMP-671) is claimed ("Doing") but I am leaving it there deliberately, unbuilt, per this run's own
  operating rule: a claim is the only write this run makes to a ticket's tracker state, and every later
  transition belongs to close-out after an independent verdict exists — which cannot exist here, since there is
  nothing built to verify.
- If the AfkBuild maintainer confirms this is fixed upstream at or before `06192bc`, COMP-671 can likely close as
  resolved with no code change needed in this repo at all — just confirmation.
- If not, the concrete next step is almost certainly instrumentation upstream (a log line inside
  `recoverUnmeasured()`/`needsReattach()` in the `afkbuild` source, landing in a later HARNESS_REVISION) rather
  than a guess at a fix from outside that repository, since a static read of `06192bc` did not turn up the bug.
