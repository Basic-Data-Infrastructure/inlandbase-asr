---
name: afkbuild-plan-and-review-discipline
description: >-
  The plan, base-check, seam-placement, finding-classification, merge-integrity, reopened-ticket scope and answered-versus-crashed rules AfkBuild's plan, review and integrate agents follow. Prose moved out of baseline/AfkBuild.js (AFK-416) to keep every Profile's
  splice under the Workflow tool's script-size cap; each section is the verbatim text
  the prompt used to carry, and the prompt keeps a one-line hook naming this skill and
  the section. Load it only when a prompt's hook sends you here.
---

# afkbuild-plan-and-review-discipline

Every section below was a block of an AfkBuild agent prompt and is a binding
instruction there, not background reading. A hook in the prompt names the section;
follow it exactly as if it were written in the prompt.

## A reopened ticket carries its scope in its comments

   A reopened ticket's comments carry scope the description does not: whoever
   reopened it said why, and that reason is very often the only place the
   real outstanding work is written down at all — the description was written
   before the reopen and was satisfied once, or it would not have been closed.
   Read the comments and pull out anything that states or implies NEW
   acceptance criteria — never a restatement of the existing checklist, and
   never idle commentary — into followUpChecklist. Report these SEPARATELY
   from checklist: checklist stays the original description's criteria,
   verbatim and unchanged, so Plan and Implement can see that the
   description's own checklist may already be satisfied while the
   comment-sourced scope in followUpChecklist is what is actually still open.
   A ticket that was never reopened, or whose comments added nothing new,
   reports followUpChecklist as empty — do not invent one here either.

## Answered is not resolved, crashed is not absent

ANSWERED IS NOT RESOLVED. A server can serve every call from a bare syntax tree and
return a confident undercount with no error, and the only tell it emits is a
diagnostic this tool cannot show you — which is why that section's cross-check
against a count obtained another way is the sole detection method there is. Record a
server that answers without having resolved the project as status "unresolved",
which counts as unavailable, never as present.

CRASHED IS NOT ABSENT (AFK-341). If a server process for a language is present
but crashed, hung with no response, or itself reports its workspace as
corrupt, that is a FOURTH status, "crashed" — never "absent", which means no
server exists to crash. Report "crashed" only from evidence you actually
observed (an exit code, a stack trace, a hung process you had to give up
waiting on, or an explicit corrupt-workspace error) — never a guess, and never
because the server merely answered slowly. Name the evidence you saw in
`evidence`, in your own words: this run does not read it for wording, but a
human deciding whether to prune the workspace does.

Nothing in this run depends on what you find. Report it and finish: "absent" for
every language is a perfectly good result, and the run proceeds on grep and file
reads exactly as it did before this probe existed.

## Check the base before planning

For each ticket, FIRST check its acceptance checklist against the code ALREADY ON
THE BASE BRANCH, before planning anything to build. When every item on the
checklist is already satisfied by code that is already merged, set
noWorkNeeded: true on that ticket and skip the rest of its plan entry — do not
invent files, seams or a test strategy for work that does not exist. Never infer
this from the ticket's title or goal alone; check the actual code. This is a
per-ticket signal, not a run-wide one: most tickets will not have it, and a plan
where none of them do is the ordinary case, not a suspicious one.

When you set noWorkNeeded: true, ALSO set noWorkRef to the branch or commit that
satisfies it, verbatim. This is not optional documentation: the harness verifies
noWorkRef is actually reachable from MAIN_SHA (`git merge-base --is-ancestor
MAIN_SHA <noWorkRef>`) before it trusts noWorkNeeded at all, so a noWorkNeeded
claim with no ref, or a ref on a branch that only exists locally or unmerged, is
rejected and the ticket is built as normal regardless of what you write here.
Name the branch or commit that is actually merged to the base, not one you found
sitting unmerged nearby.

## What a plan entry carries

For each ticket produce:
- files: the files it will touch. Read the actual code; do not guess from names.
- seams: the PUBLIC BOUNDARIES its behaviour will be observed at — a class's
  public API, an HTTP endpoint, an SPI, a rendered screen. A file list is files
  and a checklist is behaviour; neither is a boundary, so neither can stand in
  for one.
    * If the ticket named seams above, carry them through UNCHANGED and set
      seamsInferred: false. A human named them before the work started.
    * If it named none, infer them from the checklist and the code and set
      seamsInferred: true. That is a considered guess and must be reported as
      one. It is a fallback, not a defect — most tickets here predate the
      convention — but never present it as agreed.

## Assumptions and partitioning

- browserTestNamed + planningDefects: a browser-observable ticket — one whose
  behaviour only the real stack can prove — whose test strategy names no browser
  e2e test is a PLANNING DEFECT. Flag it in planningDefects rather than waving it
  through. The converse is not a defect and not a gap: a ticket marked
  browser-observable: no needs no browser test at all.

- assumptions: every assumption you had to make to plan the ticket because it left
  something open, each {text, loadBearing, question}. loadBearing is true when a
  different reading of the point would change which acceptance item passes or
  fails; it is false for a choice that only changes how the work is done. A ticket
  with a load-bearing assumption is HELD by the harness — not built, not claimed —
  and its question is posted on it, so word the question so one sentence from a
  human settles it, and do not mark something load-bearing that you can settle by
  reading the code. An empty list is the ordinary case.
- rebasable: in a sequential group, true when this ticket does not need the code of
  the ticket before it. It decides only whether the ticket is held with a held
  predecessor or built without it.

Then partition into groups:
- Disjoint file sets AND no ordering dependency -> mode "parallel", one group per
  independent ticket or independent cluster.
- Otherwise -> mode "sequential", keys in dependency order. A dependency edge from
  the tracker is an ordering dependency EVEN WHEN the file sets look disjoint: the
  blocked ticket builds after its blocker, never in the same parallel group.

## Seam placement when the ticket qualifies

Question: do the tests this ticket added observe behaviour AT those boundaries, or
somewhere more convenient? A test at the wrong boundary passes, proves the
checklist, and couples the suite to an internal detail the next refactor breaks.
Fill seamCheck: status atAgreedSeams or notAtAgreedSeams, testsExamined listing
EVERY test the ticket added or changed (read them from the diff), and evidence
naming, per test, the seam it observes — or for a mismatch, the boundary it
actually sits at.
Do NOT raise seam placement as a mustFix finding. mustFix goes to a rework agent
and then to an independent audit, and a finding the audit cannot locate holds the
ticket open on a green gate — so a judgement a rework agent may rightly decline
would block close-out on a ticket that proves its checklist. Moving a test to
another boundary is a redesign, and the agreed list may itself be the thing that
is wrong. It reaches a human as a follow-up instead.

## Seam placement when the ticket does not qualify

The ticket named no seams, so the plan agent derived them. Judging placement
against a derived list compares a guess with a reading of the same guess: it would
nearly always pass, and it would carry a check's authority while observing almost
nothing. Set seamCheck.status to notChecked and judge nothing here, with
testsExamined empty and evidence saying the list was inferred.
Be aware: the run RECORDS this ticket as not checked whatever you put there. That
is deliberate — the guarantee must not rest on you following this instruction —
and you are told so rather than left to fill a field the workflow discards.

## Classifying a review finding

Classify every finding: mustFix (violates the checklist, correctness, or security),
niceToHave (everything else, including refactoring observations) or question (a thing
only the maintainer can answer — never a defect, never polish).
A finding that violates an acceptance-checklist item MUST carry `checklistItem`: that
item's number in the ticket block, where the acceptance checklist and the follow-up
checklist are numbered as one list (a positive integer; the follow-up items continue after the last acceptance item). The run treats such a finding as mustFix whatever severity you wrote (a runResult
finding, see RUNRESULT CLASS below, is the one exception), so grade it mustFix. Every niceToHave MUST carry a `category`: correctness (a behaviour or
edge case), test-quality (a missing or weak test) or wording (names, comments, prose).
A question is neither repaired nor filed: it is listed for the maintainer to answer.

## Merging without discarding work

Report a real merge for every branch you can: resolve a conflict by reading
both sides, never by discarding one. Only when a conflict cannot be resolved
honestly do you leave that branch out — say so in conflicts, and continue with
the rest.

FOR EVERY CONFLICT YOU REPORT, DERIVE ITS CAUSE FROM `git log` OVER THE MERGE
RANGE — never narrate a plausible-sounding reason you did not look up. Run
`git log` over the two sides being merged, find and cite the commit that actually explains it in
citedCommit, so a reader can check the premise for themselves. When nothing in
the log explains it — the log gives you no commit to point at — say so
explicitly in cause rather than inventing one.

AFTER MERGING, SWEEP FOR RENAMES GIT DID NOT FLAG. A rename inside the merge
range does not always produce a conflict — a file that renames an identifier and
a file that only USES it under the old name can merge cleanly with no overlapping
lines, and git says nothing. Collect the identifiers renamed anywhere in this
merge range (`git log --diff-filter=R` over it is one way; use whatever finds the
real renames), then sweep every file THIS BRANCH itself adds or modifies — not
only files git flagged as conflicting — for the OLD spelling of each one.
Repair what you find, or report it if you cannot repair it safely; either way,
report renameSweep.ran: true and renameSweep.found with whatever the sweep turned
up, even when that is nothing — an empty result is stated, never omitted.

## A REFUSED WRITE (TRACKER)

A REFUSED WRITE STILL EXITS 0. acli prints a rejected payload as a line beginning
"x Failure:" on stdout and exits 0, so an exit code — or the last line alone — is
not evidence the write landed. Read the output and look for a leading failure
marker. The known refusal is a payload over 32768 bytes.

## STAY AT THE (navProbe)

STAY AT THE REPOSITORY ROOT: a language server typically keys its index on the
current directory, so a cd into a module builds a second index instead of reusing
the one already there — and rooting at one module can blind the server to another.
If this profile's server behaves differently, say so here.

## THIS IS A (noWorkReconciled)

THIS IS A SECOND ASK. Every pair above was already put to a probe once and came
back with no usable answer. Nothing is being re-asked because the first answer
was disliked — an answered pair, true or false, is not here. Run the command
again, from scratch, and report what it actually exits with. If it genuinely
cannot be answered a second time, say so in detail: the claim resting on it is
then refused and the ticket is built anyway, which is the right direction, but
it must be refused on a MEASURED silence.

## Do NOT fetch (noWorkReconciled)

Do NOT fetch, do NOT create or move a branch, and do NOT answer from the names
alone. The plan just claimed each of these refs already satisfies a ticket's
acceptance checklist on merged code (noWorkNeeded: true) — this run is verifying
the satisfying commit is actually reachable from MAIN_SHA before it trusts that
claim and skips building the ticket. "I could not tell" is a useful answer here;
a plausible one is not.

## THIS IS A (ancestryPrompt)

THIS IS A SECOND ASK. Every pair above was already put to a probe once and came
back with no usable answer. Nothing is being re-asked because the first answer
was disliked — an answered pair, true or false, is not here. Run the command
again, from scratch, and report what it actually exits with. If it genuinely
cannot be answered a second time, say so in detail: this run blocks on a
persistent silence, which is correct, but it must be a MEASURED silence.

## Do NOT fetch (ancestryPrompt)

Do NOT fetch, do NOT create or move a branch, and do NOT answer from the branch
NAMES. This run is deciding which diff each reviewer is given, and (AFK-310/
AFK-311) whether a ticket branch or a whole chain is a descendant of MAIN_SHA at
all: a guess that the chain is intact, or that a branch descends from MAIN_SHA,
hands a reviewer a diff against an unrelated tip or lets an unrelated branch
reach the gate. "I could not tell" is a useful answer here; a plausible one is
not.

## READ OTHER REFS (REVIEW_READ_RULE)

READ OTHER REFS WITHOUT MOVING HEAD. The branch under review is not necessarily what
this worktree has checked out. Read it with
git show <ref>:<path>, git grep <pattern> <ref> and git diff <a>...<b>.
NEVER check a branch out, switch, reset or stash here: that detaches the
integration worktree every later phase stands in.

## COMPLIANCE CLASS AFK-348 (FINDING_CLASSIFICATION)

COMPLIANCE CLASS (AFK-348). A finding about voice, formatting, narration, a missed docs
sweep, a convention, or a stale-but-harmless comment carries `findingClass: compliance`.
The run files it to the Compliance Ledger instead of sending it to rework, so grade it
with the severity you believe and class it; it blocks nothing. A comment, javadoc or
memo that CONTRADICTS the code it sits on — it states something false about current
behaviour — is NEVER compliance-class: it carries `findingClass: contradictingComment`
and the run treats it as mustFix whatever severity you wrote, because a false comment
is a corrupted input to the next agent that reads it. A finding with a checklistItem
is mustFix whatever class you give it, bar runResult below.
RUNRESULT CLASS (AFK-430). A criterion that needs something RUN (a build, a live check),
which no commit can satisfy, carries `findingClass: runResult` and `command`. Only when
the finding asks for no code change (no file, no edit); else it stays mustFix.

## Report one entry (MUST_FIX_DISPOSITION_NOTE)

Report one entry per mustFix finding with severity "mustFix", its description
echoed verbatim, and a disposition with the same meaning as for any finding:
"applied" (landed: true, proved from the branch ref) or "declined" (landed: false,
with a reason — a declined finding without a reason is refused, and "applied"
with landed: false is refused too).

## AN INDEPENDENT CHECK (EVIDENCE_STANDARD)

AN INDEPENDENT CHECK OVERRIDES YOUR OWN ACCOUNT OF THIS WORK. Report the honest
state — including a finding you are unsure of, or a fix you declined to apply —
rather than an optimistic gloss: whatever you report here is re-checked
independently, and that later verdict overrides yours.

## Report every comment (EVIDENCE_STANDARD)

Report every comment, oldest first, with its body VERBATIM — do not summarise,
shorten or merge. --paginate matters: comment list stops at 50 items without it
and says nothing. Per ticket, readOk is true only when that command succeeded; if
it failed, readOk is false and detail holds the command and its error. An empty
comments list with readOk true means the ticket really has none.

## Do not review (EVIDENCE_STANDARD)

Do not review the diff the first review saw. A review that reviewed the pre-rework
diff would re-read exactly the code that was already read and miss every line the
rework agent wrote, which is the one thing this pass exists to look at.

Judge it as a WHOLE TICKET against its acceptance checklist — not as an audit of
whether the earlier findings landed, which a separate audit does. A ticket whose
implementation happened entirely inside rework has no earlier diff at all, so
"were the findings applied" would leave most of its code unread.

## SEAM PLACEMENT is (EVIDENCE_STANDARD)

SEAM PLACEMENT is not your question here — the first review already judged it and
the run records that verdict, so a second opinion on it would silently replace a
judgement made against the whole ticket. Set seamCheck.status to notChecked, with
testsExamined empty and evidence saying this is the post-rework pass.

## The fix was (refusalNote)

The fix was diagnosed and never authored, so this is a failure of the repair
    step, not a finding about the code. Nothing here will go green by re-running
    it — whatever refused the write has to be lifted first.

## Report which paths (pruneResult)

Report which paths you actually removed (`removed` — confirmed by the
command's own output) and, for every other path listed above, an entry in
`failed` naming why. A path missing from both is read as not attempted.
