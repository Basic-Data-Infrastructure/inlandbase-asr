# Status model — Onboarding requests (EP01)

Agreed with PO & tech lead. A richer model than the flat five-status vocabulary:
statuses + markers + tabs. Now used across the 2026-08-17 prototype delivery.

> ⚠ **Status names pending final PO sign-off.** The names are in use across the
> prototype, but the PO has not confirmed them as final. The code already uses
> them as enum values (see "Mapping"), so a PO rename means a code + design
> alignment round, not a design-only one.

_Source: "Statuses, markers and tabs — Proposal", 2026-07-28. Recorded 2026-08-06; in use from the 2026-08-17 delivery. CREATED/CANCELLED updated 2026-09-21 for the COMP-730 existing-account confirm/decline path (decided 09-18)._

## The model in one line

A request has **exactly one status** at any moment ("where is this in the process, and who has the ball?"). On top of
that it can carry **markers**
(things that don't change its place in the process). **Tabs** are saved views that group requests by who needs to act
next.

## 1. Statuses (one per request, mutually exclusive)

The *owner* is the party that has to act for the request to move on.

| Status (provisional) | Owner     | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
|----------------------|-----------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `CREATED`            | Applicant | Request exists but the account is not active yet (admin-invited or self-registered). **Exception (COMP-730, 09-18):** when the request is submitted against an *existing, already-active* account's email, the account-active precondition doesn't apply — instead the request sits `CREATED` until that account's holder explicitly **confirms or declines** it via the Requests topbar icon (not via account activation). Declining sends it to `CANCELLED`; confirming moves it to `IN PROGRESS` as usual. |
| `IN PROGRESS`        | Applicant | Account active; applicant is filling in the application and uploading documents.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `WAITING`            | Signatory | **Milestone 2 — out of scope for now.** Application must be signed by someone other than the filler; signing link sent, awaiting the authorised signatory.                                                                                                                                                                                                                                                                                                                                                             |
| `SENT BACK`          | Applicant | Admin returned the request with a question or document request. Distinct from *In progress*: it was already submitted once, and the admin's note travels with it.                                                                                                                                                                                                                                                                                                                                                      |
| `NEEDS REVIEW`       | Admin     | Everything is in; an admin must evaluate. The only status where the register team owns the work.                                                                                                                                                                                                                                                                                                                                                                                                       |
| `APPROVED`           | —         | End state. Approved requests become a participant in the register.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `DECLINED`           | —         | End state. Keeps its reason and audit trail.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `CANCELLED`          | —         | Withdrawn before a decision. Two triggers reach the same status: (1) the applicant withdraws from their own application status page, or (2) an existing account holder **declines** a request submitted against their email ("No, this is not mine") via the Requests topbar icon (COMP-730, 09-18) — stays visible in the Requests list rather than disappearing. Admin is notified; a fresh application can be started. |
| `ARCHIVED`           | —         | End state, admin-only. The admin's **soft reject**, reached from any open status (`CREATED`, `IN PROGRESS`, `SENT BACK`, `NEEDS REVIEW`): this applicant will not onboard now, but may apply again later — as against `DECLINED`, which says the applicant is not acceptable, and against `APPROVED`, which archiving would erase. **Irreversible** — once archived it cannot be un-archived (confirm before archiving). Deleting is a separate, confirmed action, and `ARCHIVED` is the only status it is legal from. |

## 2. Flow

Happy path (solid): `CREATED` → account activated → `IN PROGRESS` → request submitted → `NEEDS REVIEW` → request
evaluated → `APPROVED`.

Exits and the one loop (dashed):

- `NEEDS REVIEW` → more info needed → `SENT BACK` → resubmitted → `NEEDS REVIEW` (the loop). The applicant edits
  directly in `SENT BACK`; resubmit goes straight to `NEEDS REVIEW` and does **not** pass back through `IN PROGRESS`. _(
  Confirmed with dev, 2026-08-07.)_
- `NEEDS REVIEW` → not approved (permanent) → `DECLINED`.
- Any live request → by applicant → `CANCELLED`.
- Any open request → by admin, not proceeding for now, may re-apply (soft) → `ARCHIVED`. _(COMP-572 narrowed this from "
  any request, by admin": archiving an `APPROVED` request would have erased the admission it records, and an admin
  tidying a closed queue is not a decision. COMP-684 review feedback then widened it back from "`NEEDS REVIEW` only" to
  every open state.)_

### Where each status surfaces (2026-08-17 prototype)

- **Applicant — Application status** (participant portal): In progress, Sent back, Needs review, Declined, Cancelled,
  Archived. No `APPROVED` view — on approval the applicant becomes a participant; no `CREATED` — that is pre-activation.
- **Admin — Request details**: Created, In progress, Sent back, Needs review (documents / eHerkenning paths), Approved,
  Declined, Archived, plus the Rejected — sanction-list-hit review state. `WAITING` is M2, not built.

## 3. Markers

Markers sit next to the status pill and never replace it; a request can carry both. Deliberately quieter than the
status: small tinted icons with a tooltip, in the table and on the detail card.

- **Overdue** — set automatically when a request sits in the same status without activity beyond that status's
  threshold. Clears on next activity. Live requests only (never closed/cancelled/archived). Enables "Send reminder".
- **Flagged** — set by hand by an admin, with a reason, visible to every admin (e.g. unreachable signatory, suspected
  duplicate). Stays until an admin removes it; recorded in the activity feed (who + why). Marks attention, not a process
  step — never moves the request.

## 4. Tabs (saved views over statuses)

Four views over the same list, split by who has the ball. Every request appears in **exactly one** tab, so the counts
add up to the whole register. Status filter and search work inside the selected tab.

| Tab             | Contains                                                                     | Why                                                                                                                                                                                                                            |
|-----------------|------------------------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Needs action    | Needs review, plus any live request that is overdue or flagged.              | The admin's work list and landing tab. Nothing here waits on anyone else.                                                                                                                                                      |
| Open            | Created, In progress, Sent back (and Waiting from M2) — admin not blocking.  | Running requests to monitor, not work on. Overdue items are promoted into Needs action.                                                                                                                                        |
| Recently closed | Approved, Declined, Cancelled — every one, with no automatic move elsewhere. | The record of decisions made. There is no age-based archiving, and only a *live* request can be archived (see §1) — a closed Approved/Declined/Cancelled request can never move to `ARCHIVED`, so it simply stays in this tab. |
| Archive         | Every request with status `ARCHIVED`.                                        | Long-term record: searchable / exportable, read-only apart from delete. Archiving cannot be undone.                                                                                                                            |

("Archive" is the tab; `ARCHIVED` is the status. Earlier drafts of this model also auto-moved old closed requests into
the Archive tab after a look-back window — that look-back/marker mechanism is retired along with the FE `unarchive`
action; see the Mapping section.)

## Mapping to the code

The code (backend `OnboardingRequest.Status` and the generated frontend types)
already uses this model's names, in CamelCase since COMP-619: `Created ·
InProgress · SentBack · NeedsReview · Approved · Declined · Cancelled ·
Archived`. One deliberate deviation remains:

| Model status | In code                        |
|--------------|--------------------------------|
| `WAITING`    | Not implemented — Milestone 2. |

`ARCHIVED` was a second deviation, carried as an `archivedAt` marker beside the status, settable from any terminal
status and clearable again via an
`unarchive` action — both the marker and `unarchive` are retired. COMP-572 made it a real terminal state, and COMP-684
review feedback broadened the edge from `NeedsReview` alone to every open status, so the model and the code agree.

For traceability to the retired flat set (`Submitted / UnderReview /
ChangesRequested / Approved / Rejected`): `SENT BACK` was `ChangesRequested`,
`NEEDS REVIEW` merged `Submitted` + `UnderReview`, `DECLINED` was `Rejected`.

**Join-key note:** the component-library cards still carry some of the old labels ("Changes requested", "Rejected").
Once the PO finalises the new names, update `CONVENTIONS.md` and align the card labels (and any renamed enum values)
in the same round — that is the moment the naming contract changes, not now.
