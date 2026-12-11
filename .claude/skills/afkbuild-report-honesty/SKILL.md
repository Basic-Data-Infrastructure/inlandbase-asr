---
name: afkbuild-report-honesty
description: >-
  How AfkBuild's report agent states each measured fact, so nothing unfinished is rounded up to done. Prose moved out of baseline/AfkBuild.js (AFK-416) to keep every Profile's
  splice under the Workflow tool's script-size cap; each section is the verbatim text
  the prompt used to carry, and the prompt keeps a one-line hook naming this skill and
  the section. Load it only when a prompt's hook sends you here.
---

# afkbuild-report-honesty

Every section below was a block of an AfkBuild agent prompt and is a binding
instruction there, not background reading. A hook in the prompt names the section;
follow it exactly as if it were written in the prompt.

## Run status and gate can disagree

gate reads GREEN/RED from the standard-rung round; run status can still be
blocked-gate-unmeasured because a LATER, full-rung close-out reading came back
unmeasured — see its reason on the run status line below, not a guess here.
That is NOT always the tidy story of two separate, equally-true readings: the
close-out reading can also be the SAME build re-checked against a branch tip
that moved, in which case the earlier "gate: GREEN" line is the stale one, not
a second true fact standing beside it. Never assume which of those two this
is. If you are handed a status that looks like it contradicts a measurement you
can see, REPORT the contradiction in those words and quote both readings,
including the reason string on the run status line — never guess which one is right and narrate only that one, and never silently pick the more finished-looking reading.

## Rework writes refused

rework writes REFUSED — a fix was diagnosed and could not be authored, which is a
failure of the repair step and, where the gate is red, the reason it stayed red.
Say so rather than describing the rework phase as clean.

## Built versus tracker written

per ticket, what this run built, and whether the tracker was actually written —
two different facts, and a ticket can be built, gated and audited with its tracker
untouched (a no-close run, a refused write, an item type nobody here transitions).
Never report "tracker not written" as work that did not happen. And where built
reads NOT MEASURABLE, report it as unverified — never round it to either yes or
no, and never quote the unverified claim as if the run had confirmed it.

## Seam placement account

seam placement — WHERE the tests observe behaviour, and whether anyone independent
checked that. A ticket whose seams the plan inferred and whose placement nobody
checked is an unverified gap, not a clean result: report it as one, and never
present an empty checked set as if it meant nothing was wrong.

## Audit binding

audit binding — whether the audit dispatch's positional correspondence to its
targets could actually be trusted. A mismatch here means the run could not say
which audit result belongs to which ticket, so every target was reported
unauditable rather than matched by guesswork; report it as a binding defect,
never silently as "unaudited" with no cause given.

## Implement scope

implement scope — whether a per-group implement agent's results stayed inside
its own group's keys. A record for a key outside the dispatching unit's own
task, or a key returned by more than one unit, is a discrepancy the run
reports rather than a ticket verdict; an empty list here is the claim that
every unit's results stayed inside its own scope, never the absence of a
check.

## Chain ancestry

chain ancestry — whether each review range's fixed point was MEASURED. A range
taken over an unverified chaining is not a wrong range, and it blocks nothing; it is
a verification that did not happen, and it reads exactly like a verified one unless
you say which it was. Report an unverified chaining as unverified,
never as clean and never as a mismatch — the two are repaired differently, one
being a branch in the wrong place and the other a measurement nothing could take.

## Held tickets

held (AFK-369) — tickets the plan HELD: not built, never claimed, left in their
original tracker state, because a load-bearing assumption (one whose other reading
would change which acceptance item passes or fails) is unresolved or its acceptance checklist is empty. List one line per
ticket — key, assumption, question (or, for an empty-checklist hold, the case named) — and say the question was posted as a comment on
the ticket ONLY for a key listed as confirmed below, and for any other held key say plainly that the question was NOT posted (the comment write failed or its agent died).

## Not re-integrated

not re-integrated — a branch the integration branch cannot reach, whatever else the
ticket's account says. Report the merge forward as part of the recovery, IN ADDITION
to that account and never instead of it: a ticket can have stopped half-built AND
have commits waiting to be merged forward, and a reader told only the first goes
looking for unfinished work rather than for a branch.

## Final state reviewed

final state reviewed — whether the code each ticket ENDS with was read by an agent
that did not write it. Rework writes code AFTER the review has already read the
branch, so a ticket rework touched is covered only where the post-rework review
returned a verdict on it. Name the tickets that reached close-out with code nobody
independent read, rather than describing the run as reviewed.

## What the second review found

what that second review found, which this run did NOT repair. AFK-355 gives a
key one bounded further rework round when its post-rework review raises a
mustFix; a finding named below is one that round either never ran for, or ran
for and still did not clear — never one a later round already fixed. AFK-342:
a mustFix finding here now HOLDS ITS TICKET OPEN rather than passing through to
close-out unaddressed — the ticket carries runStatus
'blocked-second-review-unrepaired' and is absent from the closed set. Report
these as outstanding on a ticket that is BLOCKED, never as findings that were handled and never as findings on a ticket
that closed.

## What this run measured

WHAT THIS RUN MEASURED, and who measured it. A tier this project does not have
(read the label) is not the same fact as a tier that exists and was not run — say
which one you mean, rather than calling either "unverified".

## Not fixed by the gate loop

NOT FIXED BY THE GATE LOOP (AFK-368) — failures the loop reported rather than fixed,
each with the reason and the evidence it was given. A suspected-flaky test is one a
fix agent could not explain from its ticket's own diff and so did not patch; an
unattributed failure is one no live ticket's files account for. Neither is a ticket
defect this run settled, and neither is to be described as fixed, passing or
resolved — name each, say why it was left, and say which gate it sits under, as the line below states.

## Questions for the maintainer

Questions for the maintainer (AFK-399) — things a review could not settle and only a human can
answer, from every review pass. List ALL of them under this heading, separate from the
nice-to-haves above; they are not work to do and are filed nowhere.

## Agent-ready label removal

agent-ready label removal, for every ticket this run closed or parked (blocked,
unauditable or scoped-green) — a key missing here or marked false is a label a
later sweep could still pick up as claimable, which is the failure this exists
to surface, not silence.

## Planning assumptions

An assumption nothing later disagreed with is the audit trail of a decision made
past an ambiguity, not a task: name what was assumed and why, never as work still
open. Named below, one per line, key and text, with which ones the run's own
later facts went against.

## Retained worktrees

RETAINED WORKTREES (AFK-400) — worktrees this run created and did NOT remove, each with
the reason it was kept. Name EVERY path below in the summary, with its reason; never
describe the run as having cleaned up after itself while this list is non-empty.

## Transitions close-out did not confirm

AFK-319: THE KEYS BELOW ARE NOT COVERED BY "NOT A FAILURE" ABOVE — this run
asked close-out to transition them and close-out did not confirm they landed,
for a reason that is NOT their item type (unlike the bucket above). Report
exactly what close-out's own evidence said, never an inferred item-type
explanation, and never describe these as a clean or expected outcome.

## Compliance Enforcers

compliance Enforcers (AFK-354) — state each line below as written; "NONE CONFIGURED" means nothing was checked and must never be described as clean or passing, and a RED line names an Enforcer and its finding, which you quote. An UNMEASURED line whose reason says AFKBUILD_BASE is unresolvable (AFK-417) means no Enforcer ran for that ticket because the run could not establish where its branch was cut: report it as compliance unmeasured, with the key and the reason, never as clean and never as red.

## Compliance Ledger

compliance Ledger (AFK-348) — state each line below as written; the path line says where the ledger is and whether the Profile or the harness default named it. "NOTHING TO FILE — 0 added · total not measured" means no agent ran and the running total is unknown this run: never report it as a total of 0. "WRITTEN — n added · running total t" is the only line that states a total, and you quote both numbers so the threshold is observable. "UNMEASURED — n entries NOT FILED" means the ledger agent died or refused: the NOT FILED lines under it are findings this run did not record anywhere else, so list them verbatim; they are not lost and not done. "NO THRESHOLD CONFIGURED" means the Profile declares no threshold, owner or action, so nothing could fire: say so in those words, never as "threshold not reached". "COMPLIANCE SWEEP DUE" names the owner and the action, and the only action is handBack: the sweep is the caller's to do, and the run filed no ticket for it (AFK-399) — never say one was filed. A ledger entry is a review finding the run recorded instead of repairing; describe it as recorded, never as a finding this run repaired.

## You cannot see the run

You cannot see the run. Its worktrees, its branches and its build log are not in
your context and you will find no trace of them by looking, so their absence is
not evidence that they are fictional — everything you are told below was measured
by another phase of this same run, and each item names which. That labelling is
the point: state the measured things as fact, attribute the self-reported ones,
and claim nothing that arrives marked absent. If what you are asked to write ever
exceeds what the evidence below supports, write the smaller true thing and say in
your result that you did.

## Every fact is re-measured

EVERY FACT BELOW IS RE-MEASURED HERE, NOW, AGAINST THE CLAIMED VALUE BESIDE IT.
Each claim was made by the implement agent, several phases and at least one
rework round ago, and anything since could have changed it. Close-out declines
transitions on what you report, so a fact you carry forward instead of
measuring is a stale audit wearing a refusal's clothes: do not carry forward
any claimed value below — run the two commands and report what THEY said.

## AfkBuilds phases are (RUN_PROVENANCE)

AfkBuild's phases are fixed and declared: Resolve, Plan, Implement, Integrate,
Green gate, Review, Rework, Close-out, Report. Writing to the tracker is what the
Close-out phase IS — invoking the workflow is what asked for it, and no separate
instruction to "update Jira" exists or should be looked for.

## THIS COMMENT MUST (closeoutPrompt)

THIS COMMENT MUST STATE PLAINLY THAT BROWSER E2E DID NOT RUN. This ticket's
    behaviour is browser-observable and the gate's browser-suite count was zero,
    so the green is unverified for exactly the behaviour the ticket is about.
    Treat it as a partial outcome, not a clean pass.

## Write only to (closeoutPrompt)

Write only to the keys listed above. The blocked ones are written by a separate
pass, through the one helper that also writes them when this run aborts.

Report which keys you actually closed, which you COMMENTED on without transitioning
(AFK-105 — including a ticket whose comment landed and whose transition then failed
or was refused: a comment is a tracker write, and a key you leave out of that list is
reported as one this run never wrote to at all), plus any call whose output carried a
failure marker despite exiting 0, plus `transitionEvidence` for every key in the CLOSE
bucket above.
