# Admin Portal — delivery 2026-08-20

Revises the 2026-08-17 first delivery with the 2026-08-20 dev session
(decisions recorded in `CONVENTIONS.md` + `error-states.md`).

## Purpose
The internal register-admin tool where administrators assess onboarding requests.

## Screens in this delivery (`admin-portal.dc.html`)
- **Dashboard** — Default (summary + worklist; grows with future features).
- **Requests (review queue)** — tabs Needs action / Open / Recently closed /
  Archive; plus Empty. Status pills + Overdue / Flagged markers.
- **New request** — single form / bulk upload / **bulk upload — error (invalid
  format)** / **bulk upload — error (row-level issues)**.
- **Request details** — one status-driven screen. Review states: Needs review —
  documents path / Needs review — eHerkenning path / Rejected — sanction-list hit /
  **Blocked — hard check (`BLOCKS_APPROVAL_HARD`)**.
  Lifecycle states: Created / In progress / Sent back / Approved / Declined / Archived.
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

## Requirements
- The admin sees what needs doing — Needs action is the landing tab / work list.
- Workflow guidance lives in-portal, minimising external docs.
- Reviewing an application is easy and intuitive.
- Steps can be automated in future.
- **Override-approve is available for soft criteria gaps**: the admin can accept
  an organisation even when not all criteria are verified (a reason is recorded).
  This does **not** apply to a **hard block** (`BLOCKS_APPROVAL_HARD`), where
  Approve is blocked with no override (2026-08-20); Decline / Send back / Archive
  stay available.
- **Bulk import error reporting** (2026-08-20, BUG): reject an **invalid file format**
  with a clear message; for a valid file with **incomplete / unprocessable
  content**, report **per row** what to fix (row number + field + reason) and
  block the import until resolved (`error-states.md §3`).
- **Multiple onboarding requests for one company can coexist** in the queue;
  de-duplication is deferred to the PO (bulk import does not block duplicates).
- If a service is unreachable, show the **Service unavailable** page; if a single
  action fails, show an inline error and preserve state (`error-states.md §1`).

## Principles & design decisions
- Request details is one status-driven screen, not a page per status.
- New request has two modes (single form / bulk upload).
- Dashboard may overlap the queue by design and will be enriched later.
- Statuses, markers and tabs are separate concepts (see `status-model.md`).
- A **hard block is not a soft criterion with a strong warning** — it is a
  categorically different, non-overridable gate, and must read as visually heavier
  than the Overdue / Flagged markers and than a soft warning.
- Archiving is **irreversible** — a request cannot be un-archived (agreed with
  devs); confirm before archiving.

## Changes since previous delivery (2026-08-17)
- Added **Blocked — hard check** review state and the hard/soft check distinction;
  scoped "override-approve" to soft gaps (2026-08-20).
- Split bulk-upload error into **invalid format** and **row-level issues** states
  (2026-08-20).
- **Service unavailable** page added; inline action-failed handling (2026-08-20).

## Open questions / to be decided
- [ ] After-login routing + whether org-switching applies to admins — devs.
- [ ] The concrete list of `BLOCKS_APPROVAL_HARD` conditions — with dev/PO.

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../error-states.md` ·
  `../../DESIGN-FEEDBACK.md`
