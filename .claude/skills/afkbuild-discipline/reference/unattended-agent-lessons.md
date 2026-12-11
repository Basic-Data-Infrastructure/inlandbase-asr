# Lessons from unattended agent work

What building and running an unattended multi-agent workflow taught, stated so it
holds for the next one. Nothing here is specific to one repository or one
tracker; the repo-specific half lives in each consuming repo's own operator
runbook, beside its profile.

**Why this file sits in the skill's `reference/`.** This knowledge was learned by
running one workflow in one repository, but none of it is *about* that repository,
and it began life in a per-project assistant memory store keyed to a single
checkout path on a single machine — where a colleague could not read it, another
assistant could not read it, and copying the skill elsewhere did not bring it.
Nothing announced the absence. Three homes were weighed:

- **A consuming project's `docs/`** — visible to colleagues and in git, but project-scoped: it
  moves the material from one place only this project can see to another.
- **A user-scope location** (`~/.claude/`) — travels across a person's projects
  and reaches no colleague at all, and never appears in a diff.
- **This skill's `reference/`** — travels with the skill, because the skill
  directory *is* the copy unit; versioned; reviewable in a diff. The general
  half's closest relative, the check-authoring rules in `verification-checks.md`,
  lived alongside this file when it was first written; AFK-3 moved that one to
  the repository's own top-level `reference/` when the skill it used to share a
  directory with was retired, but the argument for keeping THIS file inside a
  skill is unaffected — it is what a skill's `reference/` is for.

The third wins on the only test that matters: copy the skill to another repository
and this comes with it. The material is also the spec author's material, and the
spec author is who reads this directory.

---

## The expensive failures are reporting failures

Every mode that cost real time was a **reporting** mode, not a build mode. The
builds were honest. What broke was the chain *an agent ran → a fix landed → the
report says so*. Rank remediation by trust restored, not by build minutes.

**Silent success is the worst class**: the run reports green over work that is
absent or unverified. Observed, in descending cost:

1. **A shared working directory discards concurrent writes.** Per-ticket rework
   agents were given the same worktree and cycled it through every branch within
   minutes; each `git switch` silently dropped the others' uncommitted edits.
   Three of five verified fixes lost. One agent wrote and green-tested its fix
   twice and lost it both times. Only the agent that checked
   `git log --oneline -1 <branch>` rather than trusting the checked-out branch
   committed successfully.
2. **A completion flag that means "an agent was spawned".** Close-out read that
   flag as "the fix landed" and closed six tickets over the three lost fixes.
   Nothing re-read the findings afterwards.
3. **A degraded verdict overwriting a good one.** A second gate's minimal result
   replaced the first's, so the report was *poorer than reality* — it claimed
   browser tests had not run over a run whose journal proved eleven suites
   executed.
4. **A stop mid-work reported as a result.** A half-built unit passed downstream
   as complete and was integrated, gated, reviewed and closed one phase later.
5. **A mistyped argument swallowed in silence**, putting a whole run on the wrong
   base branch.

**False reds are cheap to spot and expensive to chase**: every test green beside a
`BUILD FAILURE`, or a failure at class construction rather than at an assertion.
Catalogue them per repository, re-run once, and name the signature if it recurs.

**Silent stalls produce no error, no log line and no red — only wall clock.** The
detector is timestamps: scan each agent transcript for the largest gap between
consecutive entries. A long gap with no build command before it is a stall; a long
gap straight after one is work.

---

## Rules for anything a run reports

**A green carries its numbers.** Make the evidence fields *required* by the
schema, not merely requested in the prompt. A schema requiring only `green: true`
does not merely permit an information-free answer — it teaches a validation retry
what the cheapest legal answer is, which is exactly how a browser-verified run
came back claiming nothing was verified. Derive what can be derived (`browserRan`
from a suite count) rather than asking an agent to assert it beside the
measurement that already says it.

**Merge verdicts, never replace them.** When a later stage re-measures, the newer
value wins per field, an omitted field keeps its standing value, and a measurement
the re-run could not repeat is recorded as dropped rather than carried forward.

**An inferred agreement is never reported as an agreed one.** Where a human is
meant to confirm something and no human is present, the run must record the
substitute *as* a substitute. Collapse the two and every run claims a confirmation
nobody gave. Make the provenance flag **fail safe**: anything that is not an
explicit "agreed" reads as inferred, so a dropped flag understates confidence
rather than overstating it.

**A field reporting what a run examined is derived from the answers received,
never from who was eligible to answer.** The eligible set is the precondition for
*asking*; it is not evidence of an answer. A run that skips the whole reviewing
phase still has eligible items, and a coverage line built from eligibility then
contradicts the verdict one field away.

**A stop mid-work is not progress.** Give the agent a way to say it stopped
*inside* a unit, and make every downstream set read completeness rather than
absence-of-blocker. Keeping an abandoned unit out of the retry loop is not enough
— the next set along will pick it up and roll it forward.

**Never ask an agent to fill a field nothing reads.** A declared, described,
prompted-for field with no consumer is worse than not asking: the prompt makes a
promise the workflow does not keep, and the agent cannot tell. This shape has
recurred four times here — evidence gathered and ignored by the verdict, a finding
class collected and never applied, two provenance fields written to nowhere. When
a change adds a field, wire the consumer in the same change.

---

## Concurrency: what isolation buys, and what it does not

A per-agent worktree buys **file isolation, and nothing else**. Everything else is
shared and has to be bounded explicitly:

- **The working directory of every agent that did not ask for a worktree.** Most
  agents inherit the session's cwd and are steered by prompt text alone —
  observed reading a *previous* run's worktree, so a plan's file lists came from a
  stale tree. Have every agent confirm where it is before its first write.
- **The container daemon.** A concurrency ceiling that counts *agents* is not a
  ceiling on containers: one building agent can boot a whole service stack. Bound
  the builders, and know that an in-process semaphore bounds one run and not two.
- **Ports**, until the test framework is made to bind `0`. Once it is, a
  port-collision signature stops meaning "too much concurrency" and starts
  meaning "one fixed port escaped the sweep" — which is a better error.
- **A shared local dependency cache** (`~/.m2/repository` and its siblings for
  other build tools). AFK-10: two AfkBuild runs building against one local repo
  concurrently can each kill or interrupt the other's in-flight download,
  leaving a truncated, zero-length jar behind for every later run to trip over
  as "zip file is empty" — a fault in the shared cache, not in either run's
  code. Operator precondition: **do not run two AfkBuild runs against one
  local repository concurrently.** Giving each run its own local repository
  would remove the sharing outright, but is out of scope until its per-run
  re-resolve cost (minutes of network per agent, on a Maven-shaped project) is
  actually measured.

**Two concurrent writers in one directory is the failure to design against.**
Fanning out read-only work is free; fanning out writes needs either a directory
each or serialisation within a directory.

**Prove the fix, do not assume it.** A sequential green run cannot demonstrate
that a collision is gone. Run the overlapping case and count.

---

## Waiting on long work

An agent given a long build and no discipline spends its remaining turns on filler
(`true`, `echo waiting`, re-reading a log) and **dies mid-poll**. That is not
merely waste: the workflow then crashes with a schema error at zero agent errors,
which reads as a crash rather than as a starved agent.

Start detached, record the pid, and block **once**:

```bash
nohup <build> > log 2>&1 & echo $! > pid
timeout 570 bash -c 'while kill -0 $(cat pid) 2>/dev/null; do sleep 20; done'
```

**The orphan is your friend.** A detached process survives the workflow's death,
so a crashed run usually leaves a finishing build behind — find it, wait it out,
and read its log rather than re-running the work.

**Read the result from the build's own success line, not from an exit code** — a
`tee` wrapper reports an empty code on success.

---

## Checks that cannot fail

A verification check that has only ever been seen passing has demonstrated
nothing, because *a check that cannot fail also passes*. Six registered checks
have shipped in that state here; each mode, and the negative-control precondition
that now governs registration, is recorded in
[`verification-checks.md`](../../../reference/verification-checks.md) under *Registering a new check*.
Read it before adding one anywhere.

Three of its rules generalise past this registry:

- **A check that reaches a claim proves the check can fail; it says nothing about
  whether the claim is true.** Trace a claim about a workflow's own behaviour —
  through the classification, the filter and the consumer — before pinning it.
  A perfectly-controlled check once pinned a false sentence and would have held
  it in place indefinitely.
- **No check can verify a judgement.** Pin the machinery around it: that the
  question is asked, that the answer is recorded and read, that it reaches the
  right consumer, that its coverage is named, and — the load-bearing one — that
  the run *cannot claim a judgement it never made*.
- **A prose claim gets no check; the code fact under it does.** If the honest
  answer is that a claim cannot be meaningfully asserted, say so and record the
  rule instead. A row that could only ever have passed reads as coverage.

---

## Retiring a rule

An operating rule outlives its evidence easily, because the rule is memorable and
the reason is not. Two failure shapes, both seen:

- **A rule kept after its defect was fixed**, costing caution nobody needs. It
  survives because nobody re-derives a rule they are obeying.
- **A rule kept for a reason that no longer applies**, which is worse: the
  conclusion happens to still be right, so nothing forces a re-examination, and
  the next change to the *real* reason goes unnoticed.

So when a rule is retired, record it **as retired, with what replaced it** —
someone is still obeying it and needs to be able to correct their memory against
the written record. And when a rule survives a change to its justification, state
the surviving reason every time you repeat it.

Keep one copy. Two copies of an operating rule drift, and text still describing
something that changed underneath it is the defect this whole strand has been
correcting.

---

## What resisted being written down

These are judgement calls. Written as procedure they read as rules, and an agent
deep into a run will follow them. They are named here so nobody mistakes them for
settled.

**How wide to fan out.** Too coarse and an agent carries work it cannot finish
within its turns; too fine and integration becomes the hard part, with more
handoffs and more places for a claim to degrade. There is no rule. What is known
is which way the last mistakes went: coarse, and the tell was an agent stopping
mid-unit.

**Whether a red is environmental.** The known signatures are cataloguable and
worth cataloguing; the next one will not be in the catalogue. What generalises is
the shape and the single re-run. Re-running twice, or re-running a deterministic
assertion failure, is how a real regression gets talked away.

**Whether a report is worth believing.** The checklist tells you where to look,
not what will be wrong. The useful questions are structural: does the claim carry
numbers or an adjective; does the evidence come from a committed ref or from a
working directory; could this field have been derived instead of asserted.

**When an unattended run should stop rather than decide.** A run cannot ask, so
every question it meets is answered by guessing or by stopping. Stopping is
cheap and legible; guessing is cheap and *illegible*, and it goes green. Push the
decisions upstream — into the ticket, into the spec — so the run meets fewer of
them, and accept that the remainder are handled by a default, not by a rule.

**Whether the input itself is true.** A ticket asserting a framework default has
been wrong in a way that would have re-introduced the bug it was filed to fix. An
unattended run's one defence is a planning stage that reads the claim against the
world before anyone builds on it — so read the plan's stated approach even on a
green run. That is where corrections to your own input surface.
