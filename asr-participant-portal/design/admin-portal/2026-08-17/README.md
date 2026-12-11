# Admin Portal — delivery 2026-08-17

## Purpose
The internal register-admin tool where administrators assess onboarding requests.

## Screens in this delivery (`admin-portal.dc.html`)
- **Dashboard** — Default (summary + worklist; grows with future features).
- **Requests (review queue)** — tabs Needs action / Open / Recently closed /
  Archive; plus Empty. Status pills + Overdue / Flagged markers.
- **New request** — single form / bulk upload / bulk upload — error.
- **Request details** — one status-driven screen. Review states: Needs review —
  documents path / Needs review — eHerkenning path / Rejected — sanction-list hit.
  Lifecycle states: Created / In progress / Sent back / Approved / Declined / Archived.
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

Decision: Approve / Decline / Send back for more information. **Approve is always
available** — the admin can accept an organisation even when not all criteria are
verified; the override reason is recorded in the audit trail. A "How the review
works" help panel explains the criteria and decision options.

## Requirements
- The admin sees what needs doing — Needs action is the landing tab / work list.
- Workflow guidance lives in-portal, minimising external docs.
- Reviewing an application is easy and intuitive.
- Steps can be automated in future.
- Override-approve is **always available**: the admin can accept an organisation
  even when not all criteria are verified (a reason is recorded).
- **Multiple onboarding requests for one company can coexist** in the queue;
  de-duplication is deferred to the PO (bulk import does not block duplicates).

## Principles & design decisions
- Request details is one status-driven screen, not a page per status.
- New request has two modes (single form / bulk upload).
- Dashboard may overlap the queue by design and will be enriched later.
- Statuses, markers and tabs are separate concepts (see status-model.md).
- Archiving is **irreversible** — a request cannot be un-archived (agreed with
  devs); confirm before archiving.

## Changes since previous delivery
First delivery.

## Open questions / to be decided
- [ ] After-login routing + whether org-switching applies to admins — devs.

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../DESIGN-FEEDBACK.md`

