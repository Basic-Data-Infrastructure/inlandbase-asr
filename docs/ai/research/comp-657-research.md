# COMP-657 — can a `BLOCKS_APPROVAL_HARD` check be overridden? (research notes)

Fact-finding subtask under story COMP-225 "Implement Onboarding Design". This ticket
does not decide anything — it establishes a fact the admin acceptance-card design
(COMP-643) assumed. These notes are the answer, sourced directly from code and tests.

## The ticket

Fetched via `acli-comp jira workitem view COMP-657`:

- **Type**: Subtask, part of story COMP-225.
- **Status**: To Do.
- **Summary**: "Confirm whether BLOCKS_APPROVAL_HARD checks can currently be overridden
  (missing-T&C OBR would not approve)".
- **Description**: an OBR (onboarding business request) with a BLOCKS_APPROVAL_HARD
  check failing (observed case: missing T&C) could not be pushed through Approve, despite
  COMP-643's admin acceptance-card design assuming Approve is always clickable and
  non-green decisions merely show as "problematic". Asks: is this a genuine backend hard
  block with no override path, or a GUI gap/oversight? Points at `Evaluation.java` /
  `CheckResult` severity handling and the admin review-panel code.

No comments, no linked PRs/issues on the ticket.

## Answer: genuine backend hard block, confirmed by both source and test

`Severity` (`asr-service/src/main/java/org/bdinetwork/asr/spi/Severity.java:9-22`) declares
four levels, strictest first, with the override rule stated directly in the class Javadoc
(lines 6-8):

> Approve requires no not-good check above `ADVISORY`, and only a block at exactly
> `BLOCKS_APPROVAL` is overridable.

`BLOCKS_APPROVAL_HARD` (line 15) is documented as "Blocks approval; no override." — one
level stricter than the overridable `BLOCKS_APPROVAL` (line 18).

The enforcement is in `Evaluation.approvalBlockers`
(`asr-service/src/main/java/org/bdinetwork/asr/spi/Evaluation.java:83-88`): an override only
clears a check via `isCleared` (lines 99-101), which requires
`check.severity() == Severity.BLOCKS_APPROVAL` exactly — a `BLOCKS_APPROVAL_HARD` check can
never satisfy that condition, so it always survives into the blocker list regardless of what
the admin overrides.

`InvalidOverrideException`'s Javadoc
(`asr-service/src/main/java/org/bdinetwork/asr/onboarding/exceptions/InvalidOverrideException.java:7-9`)
states this is enforced as a hard input-validation rule too: naming a
`BLOCKS_APPROVAL_HARD` (or `BLOCKS_SUBMIT`) check in an override is rejected outright as an
invalid override (400), separate from the 409 for a request still blocked after eligible
overrides are applied.

This is exercised directly by a passing test,
`OnboardingApproveOverrideTest.approve_overrideOfHardBlock_stillApprovalBlocked`
(`asr-service/src/test/java/org/bdinetwork/asr/onboarding/OnboardingApproveOverrideTest.java:93-109`):
overriding `identifier.available` (a `BLOCKS_APPROVAL_HARD` check, held by an active
participant) alongside an overridable `register.manual-judgement` block still throws
`ApprovalBlockedException`, naming `identifier.available` as the surviving blocker and
dropping `register.manual-judgement`; the request stays `NeedsReview`. The class Javadoc
(lines 42-48) states the same rule in prose: "`identifier.available` is
`BLOCKS_APPROVAL_HARD` (never overridable)".

**So: this is a genuine backend hard block with no override path today — not a GUI gap.**
COMP-643's design assumption ("Approve is always clickable... non-green decisions merely
show as problematic") does not hold for `BLOCKS_APPROVAL_HARD` checks: approve is
clickable, but the backend will refuse it (409) no matter what the admin overrides, and no
GUI change can make it succeed without a backend severity change.

## A wrinkle: the ticket's own example ("missing T&C") isn't actually `BLOCKS_APPROVAL_HARD`

Checking which checks are actually assigned `BLOCKS_APPROVAL_HARD` today
(`grep -rn "BLOCKS_APPROVAL_HARD"` across `asr-service/src/main/java`) turns up only
identifier/register-alias checks — `identifier.available` and the alias-scheme check, in
`DefaultOnboardingEvaluator.java:44,48` and each country evaluator
(`CtnNlOnboardingEvaluator.java:88,92`, `CtnBeOnboardingEvaluator.java:71,75`,
`CtnDeOnboardingEvaluator.java:57,61-62`). None of them are the terms/T&C checks.

For NL specifically (`CtnNlOnboardingEvaluator.java:38-41,108-109`):
- `terms.signed` sits at **`BLOCKS_SUBMIT`**, not `BLOCKS_APPROVAL_HARD` — the class Javadoc
  explains why: "accepting the terms is the applicant's own act, and nothing downstream can
  supply it for them." A request with terms not signed cannot be submitted at all, so it
  can never reach `NeedsReview`/admin-approve with that check failing.
- `terms.signatory-authorized` sits at **`ADVISORY`** (line 40-41: "still reports
  `AWAITING_JUDGEMENT` for every request and so stays at `Severity.ADVISORY` — at a
  blocking severity it would refuse every approval") — advisory blocks nothing.

So, per the current code, "missing T&C" cannot itself be the `BLOCKS_APPROVAL_HARD` case the
ticket describes — either the observed case predates this severity assignment (e.g. seeded
data from before the requirements were tightened), or "missing T&C" was really shorthand for
a different check (most likely `identifier.available`/alias-scheme, i.e. the identifier
being taken by an active participant, which genuinely is `BLOCKS_APPROVAL_HARD`). COMP-657
itself says it isn't deciding anything — this discrepancy is exactly the kind of detail the
subtask exists to surface, and the codebase evidence points at the hard-block mechanism
being real, just not on the terms checks as literally described.

## Reflection in the BE demo run

`inlandbase/docs/arc42/07-deployment/dev-demo-walkthrough.md` documents this refusal behaviour directly, in the "Admin
portal walkthrough" section (lines 164-174):

> **Request details** — ... status-gated decisions on a NeedsReview request: *Approve* /
> *Reject* / *Send back* ... On most seeded NEEDS REVIEW requests **Approve is refused** —
> identifier verification and terms checks stay pending, so asr-service answers 409 and the
> portal shows the admission-gate message; **that refusal is correct behaviour, not a
> bug.** The **Groene Hart Approvable Demo B.V.** request is the exception, seeded with its
> one identifier already `Verified` so it clears every hard approval blocker — use it to
> demo a **successful** Approve without an override.

Golden path 1 (`inlandbase/docs/arc42/07-deployment/dev-demo-walkthrough.md:68-89`) walks through the one criterion NL's
evaluator treats as approval-blocking (`identifier.verified`, overridable `BLOCKS_APPROVAL`,
cleared by the admin's real KvK-verify action) and shows Approve then succeeding with no
409 — i.e. the demo run exercises the *overridable* block, not the hard one.

The walkthrough's phrase "identifier verification **and terms checks** stay pending" is
imprecise against the code: as shown above, the only NL terms check that can be "pending"
in a way that matters, `terms.signatory-authorized`, is `ADVISORY` and blocks nothing by
itself; it is `identifier.available`/alias-scheme (`BLOCKS_APPROVAL_HARD`) and
`identifier.verified` (`BLOCKS_APPROVAL`) that actually drive the 409 on the seeded
requests. No demo step specifically demonstrates the hard-block-survives-every-override
case (`approve_overrideOfHardBlock_stillApprovalBlocked` is a unit/integration test only,
not part of the manual walkthrough).

## Gaps / what's not found

- No commit, branch (local or remote, `git log --all`), code comment, or doc anywhere in
  this repo references "COMP-657" directly — the ticket exists in Jira only; no code has
  been written against it yet (expected, since it's a fact-finding subtask, status To Do).
- No admin frontend ("review-panel", "acceptance card") code exists in this repo
  (`CNCL-BDI`) — `find -iname "*review-panel*" -o -iname "*AcceptanceCard*"` found nothing.
  The admin GUI COMP-643 refers to lives in the sibling `asr-frontend` repo
  (`/Users/hartmut/workspaces/BDI/CNCL-BDI/asr-frontend`), out of scope for this research
  pass.
- COMP-643 ("Frontend override-approve UX", Status: Done) confirms the backend-side
  premise in its own description: "Backend already supports per-check `overrides` on
  approve (Evaluation.java, CheckOverrideReq)... Decide the UI: Approve stays always
  available." It does not itself address the `BLOCKS_APPROVAL_HARD`-cannot-override case —
  that's exactly the gap COMP-657 was opened to close.
