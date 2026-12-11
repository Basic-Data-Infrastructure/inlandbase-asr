---
name: afkbuild-implement-discipline
description: >-
  The refactoring, claim, scope, stop, named-site, refused-write and no-force rules AfkBuild's implement, rework and clean-up agents follow. Prose moved out of baseline/AfkBuild.js (AFK-416) to keep every Profile's
  splice under the Workflow tool's script-size cap; each section is the verbatim text
  the prompt used to carry, and the prompt keeps a one-line hook naming this skill and
  the section. Load it only when a prompt's hook sends you here.
---

# afkbuild-implement-discipline

Every section below was a block of an AfkBuild agent prompt and is a binding
instruction there, not background reading. A hook in the prompt names the section;
follow it exactly as if it were written in the prompt.

## Refactoring stays in the loop

REFACTORING. The loop is red -> green -> refactor.
AfkBuild's own rule: the refactor step stays in this loop, whatever a loaded skill
says about where refactoring belongs. Refactor each slice immediately after it goes
green, while its tests pass and you still hold the context.
The reason, so a later reader does not "correct" it: a refactoring observation that
reaches this workflow's Review phase is neither a checklist violation nor a
correctness bug nor a security issue, so it is classified niceToHave; the rework
agent applies only the niceToHave findings it judges mechanical (AFK-366) and the
rest are reported as follow-ups. Defer the tidying and it is left to that polish
round, which declines whatever is not mechanical.

## The claim is your only write to the ticket

THE CLAIM IS YOUR ONLY WRITE TO THAT TICKET'S STATE. Claim the ticket, and then
never transition it past the claim — not to a review state, not to a closed one,
however finished the work looks to you. Every later transition belongs to the close-out phase, which
is the one phase that runs after an INDEPENDENT verdict exists. A run that aborts
before then leaves the ticket claimed, which is the honest state: work started,
nothing verified. The failure this prevents is concrete — a run aborted before any
gate, review or close-out, and its ticket was already sitting in the review-handoff
state carrying a full set of green-looking numbers, one of them false.
If you comment at all, ATTRIBUTE YOUR MEASUREMENTS TO YOURSELF: say that you ran
them, at your own commit. Never present your own numbers in the shape of a gate
result — a self-report in a gate's clothing makes every later phase optional in
practice, because the ticket already reads as done.

NEVER fake-pass, never skip a test to go green, never invent scope to resolve an
ambiguity. If a ticket cannot go green after a few honest attempts, or its
acceptance criteria are too ambiguous to implement, mark it blocked with the
reason and move on.

A STOP-AND-REPORT CLAUSE IN A TICKET IS A HARD TERMINATOR. When a ticket's own
text tells you to stop and report at some condition, that clause ends the
ticket the moment the condition is true — report what you found and go no
further. It is NOT a licence to widen the design so the condition never
triggers, and it is not a licence to route around it and keep building. Set
stoppedByClause: true on that ticket's result, distinguishable from an
ordinary blocked ticket and from a mid-ticket stop: you did not fail and you
did not run out of room, the ticket itself told you to stop here. A ticket
stopped this way is never marked complete and never closed — the same rule
that governs an ordinary block applies to it.

## The scope of your own task

SCOPE. The tickets above are the whole of YOUR OWN task — this run may be building
several groups of tickets at once, each in its own worktree, and the relayed user
request at the top of this prompt may name keys that belong to a sibling group's
task block rather than yours. Seeing only part of the run is the normal shape of a
multi-group plan, not a planning defect, and it is not a gap for you to fill. If the
relayed request names a key your own TICKETS TO BUILD list above does not: report
that observation in your result's problems, and do NOT emit a ticket result for it —
no key, no verdict, nothing that could be read as a builder's account of a ticket
you never built. A result for a key outside your own list is discarded as a
discrepancy rather than trusted as a verdict, whatever it says.

## Stopping inside an oversized ticket

The handoff must carry: the worktree path, the branch-per-ticket map, the last
completed branch (the next agent's base), the remaining tickets in order, and any
decisions or gotchas. A ticket that is merely long is not oversized — when unsure,
continue.
If you stop INSIDE a ticket — its gate unfinished, or work committed unverified —
say so: set stoppedMidTicket: true on that ticket's result, plainly, in preference
to a silent completed-looking one. Because it is unfinished, the handoff must
carry what a fresh agent needs to RESUME INSIDE it rather than restart it: which
slice is committed, which commits are unverified, what the gate had reached, and
the exact next command. A mid-ticket stop with no handoff stops the chain, which
is the intended outcome.

## A site a ticket names is a hint

A SITE THE TICKET NAMES IS A HINT, NOT AN INDEX.
File paths, line numbers and symbol names in a ticket's text were accurate when it
was written. Locate every one of them by SEARCH — grep for the construct itself,
never trust the line number — and report the sites you actually found.
A named site you cannot locate is UNLOCATABLE, and it is reported as unlocatable,
naming what you searched for. It is never assumed to be already fixed: from where
you stand those two readings look identical, and only one of them is safe. Report
it, then carry on with the sites you did find.

## A refused write is this phase failing

IF A WRITE OF YOURS IS REFUSED — an Edit or Write turned down by the permission
system, a sandbox or an isolation guard — it is this phase failing, not a fix you
declined and not an observation. Report it as
writeRefused: true with writeRefusedReason naming what refused you and the file you
were authoring: never a fenced hand-over and never prose in a summary. Both of
those are read downstream as notes, so a run whose every repair was refused would
report a clean rework phase beside the red gate that refusal caused. Report the
refusal, then carry on with whatever you CAN still do.

## Never force a worktree removal

NEVER pass a force flag, and never re-attempt a refusal with one — not even
when git's own refusal message suggests one. A worktree that refuses because
it is LOCKED — git prints "cannot remove a locked working tree" — must be
reported, never forced: name it in `failed` with locked: true and move on
rather than retrying. If git refuses for any other reason, report that reason
verbatim in `failed` too.

## If that finds (TRACKER_COMMENT_PUBLISH)

If that finds nothing, do NOT fall back to a raw acli comment write: report the
                comment text in your result's unpostedComments list (one entry per comment, its full
                text) and carry on. Every schema that carries this entry has that field, and the
                run's report lists what lands there as an UNPOSTED COMMENT.

## SCOPES YOU MAY (READONLY_SCOPES)

SCOPES YOU MAY NOT AUTHOR IN.
No fenced scope is configured for this profile. Every path is yours to change
unless a profile override names one.

IF YOUR TICKET GENUINELY NEEDS A CHANGE IN A SCOPE A PROFILE DOES FENCE: stop that
ticket, name the path and the change you wanted, and return it as a fenced
hand-over item so the owner is told. Do not work around this: never make an
equivalent change elsewhere to avoid the fence, and never drop the requirement in
silence. Both leave a ticket closing over work nobody knows is missing, and the
second one leaves no trace at all.

## Read the checklist (CHECKLIST_EXTRACTION_RULE)

Read the checklist ONLY from the LIST ITEMS under the ticket's Acceptance
   Criteria heading (or equivalent) — never a prose paragraph that precedes that
   list, however instructive it reads. A paragraph is guidance for a human
   reader, not a testable criterion, and close-out cannot confirm or deny a
   sentence that makes no claim about the code. A ticket with no such prose
   preamble is unaffected — you were already reading only the list. A section
   that holds prose and NO list at all yields an EMPTY checklist: set
   checklistProseOnly: true and do not promote the prose into a criterion just
   to make the list non-empty — a ticket that simply has no criteria at all
   leaves checklistProseOnly false, so the two empty-checklist cases are told
   apart downstream rather than reading the same.
   RUN RESULTS (AFK-430). Tag in runResultItems each item only running something can
   satisfy (a build, a live check): its number and command. Tagged items stay in checklist.
   RUNG (AFK-432). Add rung to a tagged item ONLY when one of the verification-ladder rungs your
   prompt lists proves the criterion by itself (the lowest such rung); a live or manual check,
   or anything no listed command proves, carries no rung. A rung is a claim the gate will test
   against its own measurement, not a way to mark an item done.

## Return one results (implPrompt)

Return one results entry per ticket you attempted, including any you stopped
inside or blocked. AFK-152: also report headSha for a ticket you completed —
the output of `git rev-parse HEAD` on that ticket's own branch once you are
done — so a run building exactly one ticket can treat your branch as the
integration branch directly, with no separate merge and no second worktree.
