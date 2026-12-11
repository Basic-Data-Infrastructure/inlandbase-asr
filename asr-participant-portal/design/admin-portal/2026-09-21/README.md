# Admin Portal — delivery 2026-08-31

Revises the 2026-08-20 delivery with the 2026-08-31 dev session. This delivery
adds the **participant lifecycle** screens: administrators can now view admitted
participants and **suspend / reactivate** them (COMP-30 / COMP-31).

## Purpose
The internal register-admin tool where administrators assess onboarding requests
and manage admitted participants.

## Screens in this delivery (`admin-portal.dc.html`)
- **Dashboard** — Default (summary + worklist; grows with future features).
- **Requests (review queue)** — tabs Needs action / Open / Recently closed /
  Archive; plus Empty. Status pills + Overdue / Flagged markers.
- **New request** — single form / bulk upload / bulk upload — error (invalid
  format) / bulk upload — error (row-level issues).
- **Request details** — one status-driven screen. Review states: Needs review —
  documents path / Needs review — eHerkenning path / Rejected — sanction-list hit /
  Blocked — hard check (`BLOCKS_APPROVAL_HARD`) / **Action failed** (08-31).
  Lifecycle states: Created / In progress / Sent back / Approved / Declined / Archived.
  **CREATED copy (2026-09-17)** — Status guide modal (Requests review queue) and
  the CREATED banner on Request details both read: *"The request has been
  created, but the account isn't active yet — the applicant hasn't confirmed it
  yet."* Not yet in the prototype; pending CD prompt / drop.
- **Participants** (new, COMP-30 / COMP-31) — Default (has participants), Empty,
  Action failed. Organisations admitted to the network.
- **Participant detail** (new, COMP-30 / COMP-31) — one status-driven screen:
  Active / Suspended, with Suspend (modal), Reactivate (modal) and Action failed.
- **Service unavailable** — Default. Full-page, with Retry (see `error-states.md §1`).
- Desktop / Mobile view; the sidebar is dark by design.

## The review model
The review panel scores **four acceptance criteria** as cards, each with a status
pill (Verified / To review / Rejected) and a checklist of attributes; each
attribute can be **accepted or rejected** (✓ / ✕; ? = not yet reviewed). The four
criteria and their attributes below are **illustrative** — they demonstrate how
the review works; the final set is decided at a later stage:
1. **Valid, registered company** — KvK register + sanction-list screening (automatic).
2. **Right fit for the register** — the applicant's answers (manual review).
3. **Contact person's identity** — email-domain match (automatic) + eHerkenning
   ("Validated through eHerkenning") or a document ID check.
4. **Authorised to sign** — eHerkenning, or the authorisation form (volmacht).

**Two categories of check gate the decision differently** (`error-states.md §4`):
- **Soft** — criteria gaps. **Approve stays available** even when not all criteria
  are verified; the override reason is recorded in the audit trail.
- **Hard** — `BLOCKS_APPROVAL_HARD`. **Cannot be overridden.** Approve is blocked
  and a prominent **'special' blocking banner** shows on Request details stating
  the reason (e.g. *an identifier already held by an active participant*). The
  request stays viewable. The concrete list of hard checks is defined with dev/PO
  (illustrative for now). **Only Approve is blocked** — Decline / Send back /
  Archive stay available.

Decision: Approve / Decline / Send back for more information. A "How the review
works" help panel explains the criteria and decision options.

## Participant lifecycle (new)
Once an organisation is admitted it appears under **Participants**. An
administrator can suspend and later reactivate it from **Participant detail**.

- **Status is Active ⇄ Suspended** — the participant side is reversible; there is
  no terminal "deactivated" state here. Terminology is **Suspended / Reactivate**
  throughout (this resolves the earlier Suspended-vs-Deactivated wording question,
  COMP-30 / COMP-31).
- **Suspend is temporary.** It pauses the participant's access **and cascades to
  its connected systems**, which are suspended with the reason *"participant
  suspended"*. The participant is **notified by email**. Suspend is
  confirmation-gated (Suspend modal).
- **Reactivate returns the participant to Active** — but **does not
  auto-reactivate the systems**; those are reactivated manually (milestone 1
  scope). Confirmation-gated (Reactivate modal).
- Single-action failures (suspend / reactivate, or loading the list) show an
  inline error and preserve state — the **Action failed** states on Participants
  and Participant detail (`error-states.md §1`).

## Requirements
- The admin sees what needs doing — Needs action is the landing tab / work list.
- Workflow guidance lives in-portal, minimising external docs.
- Reviewing an application is easy and intuitive; steps can be automated in future.
- **Override-approve is available for soft criteria gaps** (a reason is recorded);
  it does **not** apply to a **hard block** (`BLOCKS_APPROVAL_HARD`), where Approve
  is blocked with no override; Decline / Send back / Archive stay available.
- **Bulk import error reporting**: reject an invalid file format with a clear
  message; for a valid file with incomplete / unprocessable content, report **per
  row** what to fix and block the import until resolved (`error-states.md §3`).
- **Multiple onboarding requests for one company can coexist** in the queue;
  de-duplication is deferred to the PO.
- **An admin can suspend an admitted participant and reactivate it** (COMP-30 /
  COMP-31). Suspending cascades to connected systems and notifies the participant
  by email; reactivating does **not** auto-reactivate the systems (manual).
- If a service is unreachable, show the **Service unavailable** page; if a single
  action fails, show an inline error and preserve state (`error-states.md §1`).

## Principles & design decisions
- Request details is one status-driven screen, not a page per status; likewise
  Participant detail is one status-driven screen.
- New request has two modes (single form / bulk upload).
- Dashboard may overlap the queue by design and will be enriched later.
- Statuses, markers and tabs are separate concepts (see `status-model.md`).
- A **hard block is not a soft criterion with a strong warning** — it is a
  categorically different, non-overridable gate, visually heavier than the
  Overdue / Flagged markers and than a soft warning.
- Archiving a request is **irreversible** (confirm before archiving). Suspending a
  **participant** is the opposite — **reversible** by design; the two must not be
  conflated.
- **Participant reactivation is deliberately non-cascading**: systems are
  reactivated manually, so a reactivated participant does not silently re-enable
  connections (milestone 1).

## Changes since previous delivery (2026-08-20)
- Added **Participants** and **Participant detail** screens — admit-side
  suspend / reactivate with the connected-systems cascade and email notification
  (COMP-30 / COMP-31, 2026-08-31).
- **Resolved the Suspended-vs-Deactivated wording** — the participant lifecycle
  uses **Suspended / Reactivate** throughout (2026-08-31).
- Added an **Action failed** state to Request details (2026-08-31).
- Review model and onboarding-review screens are unchanged from 2026-08-20.

## Open questions / to be decided
- [ ] After-login routing + whether org-switching applies to admins — devs.
- [ ] The concrete list of `BLOCKS_APPROVAL_HARD` conditions — with dev/PO.
- [ ] Overdue tooltip copy — separate from the CREATED-copy update above; tied
  to COMP-727 (backend-owned per-status threshold decision).

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../error-states.md` ·
  `../../DESIGN-FEEDBACK.md`
