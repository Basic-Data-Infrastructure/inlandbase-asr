# Participant Portal — delivery 2026-08-31

Revises the 2026-08-20 delivery with the 2026-08-31 dev session. This delivery
**un-parks the self-service phase**: the first authenticated screens for an
activated **Participant** (My organisation, My systems, System detail, Landing)
are now designed, alongside the existing onboarding phase.

Scope now spans both phases of the portal:
- **Onboarding phase** (actor: Applicant) — unchanged from 2026-08-20.
- **Self-service phase** (actor: Participant) — **new in this delivery.**

## Purpose
The authenticated space where an applicant tracks and completes their
application(s), and — once admitted — where a participant views their
registered organisation and manages the systems that interact with the
Connected Trade Network.

## Screens in this delivery (`participant-portal.dc.html`)

### Onboarding phase (actor: Applicant) — unchanged
- **My applications** — Default (one application), Multiple applications, Empty.
- **Application wizard — Step 1 Your details** — Default, Error, Returned with a note.
- **Application wizard — Step 2 Verification** — Default, DE variant (upload-only),
  and three eHerkenning return states (identity verified / could-not-match /
  not-completed), Returned with a note.
- **Application wizard — Step 3 Complete your application** — Default, Error (terms
  not accepted), Error (application incomplete), Error (submit failed), Returned
  with a note.
- **Application status** — In progress, Sent back, Needs review (post-submit
  landing), Declined, Cancelled, Archived.
- **Service unavailable** — Default (full-page, retry; see `error-states.md §1`).

### Self-service phase (actor: Participant) — new
- **Landing** — Default (placeholder), Organisation popover open. The active-org
  chip carries the "Sign out to switch" popover; one active organisation per
  session (no in-session switcher). The overview body is still a placeholder.
- **My organisation** (COMP-25) — **read-only** view of the registered
  organisation across four tabs: Organisation details, Documents, Identifiers,
  Contact. No edit affordances; **editing registered details (COMP-26) is out of
  scope** for this delivery. Identifiers are shown read-only, consistent with the
  registry-identifier convention.
- **My systems** (COMP-39) — the participant's registered systems that interact
  with the CTN. States: Has systems (list + "Add system"), Empty, Add system
  (modal), Add system — error (name empty), Add system — action failed.
  Registering opens the Add system modal; the name is required, and a failed
  create shows an inline action-failed error while preserving input.
- **System detail** (COMP-42 view/edit, COMP-43 suspend/archive) — one
  status-driven screen. Statuses: **Active / Suspended / Archived**. Actions: Edit
  (name/note); Suspend; Archive. States: Active, Suspended, Archived, Suspend
  (modal), Archive (modal), Action failed.

## Requirements

### Onboarding phase — unchanged
- Continue an application or cancel it; entered details are stored when leaving
  the wizard. Once submitted, no free changes except in Sent back (edit in place,
  the register-administrator's note surfaces at the top of the wizard, resubmit →
  Needs review). The registry identifier is editable only while Draft.
- Verification offers two paths (eHerkenning + document upload; DE is
  upload-only) and is informational — it never gates Submit.
- The step rail is freely navigable; required-field completeness reads across the
  steps and Step 3 blocks Submit with a clear message, never a silent disabled
  button (`error-states.md §2`).
- On Submit, redirect to Application status (Needs review). An applicant can hold
  several applications.

### Self-service phase — new
- **My organisation is read-only** this delivery: the participant views their
  registered details, documents, identifiers and contact, but cannot edit them
  (COMP-26 not yet implemented).
- **Register a system** via the Add system modal (COMP-39). Name is required;
  an empty name blocks the create with an inline error; a failed create shows an
  action-failed error and preserves input.
- **Edit a system** (name/note) from System detail (COMP-42).
- **Suspend a system is reversible** (COMP-43): a suspended system's credentials
  are paused, and it can be reactivated back to Active from System detail.
- **Archive a system is terminal** (COMP-43): it cannot be restored or
  reactivated, its credentials stop working, and it stays visible in the overview
  for the record. Archive requires a confirmation modal and is logged — consistent
  with the product-wide ARCHIVED-terminal rule (no undo).
- Single-action failures (add / suspend / archive) show an inline error and
  preserve state (`error-states.md §1`).

## Principles & design decisions
- Applicant and Participant are distinct actors; the portal spans both phases in
  one shell.
- Onboarding: Sent back → resubmit → Needs review; no Approved view (on approval
  the applicant becomes a participant); Submit's success is the status page.
- Self-service: **My organisation is view-only** this delivery (COMP-26 out of
  scope).
- A system's participant-side lifecycle is **Active ⇄ Suspended** (reversible) or
  **→ Archived** (terminal, irreversible, confirmation-gated, logged).
- One active organisation per session; switching is sign-out-based (active-org
  chip → "Sign out to switch"). No in-session org switcher.

## Changes since previous delivery (2026-08-20)
- **Self-service phase un-parked** — Landing, My organisation, My systems and
  System detail added (2026-08-31).
- **My organisation (COMP-25) shipped read-only**; editing (COMP-26) is out of
  scope and remains To Do (2026-08-31).
- **My systems (COMP-39)** — list, empty state, and the Add system modal with
  name-empty and action-failed errors (2026-08-31).
- **System detail (COMP-42 / COMP-43)** — Active / Suspended / Archived, with
  reversible Suspend and terminal Archive, plus modals and action-failed
  (2026-08-31).
- Onboarding-phase screens are unchanged from 2026-08-20.

## Open questions / to be decided
- [ ] Landing (self-service) — final overview content beyond the placeholder.
- [ ] How a participant-initiated system Suspend/reactivate relates to the
      admin-side cascade (a suspended participant suspends connected systems;
      reactivation does not auto-reactivate them — COMP-30 / COMP-31, milestone 1).
- [ ] Editing of organisation details (COMP-26) — deferred; revisit when a backing
      API exists.
- [ ] Sent back variant (onboarding): does the note persist on Steps 2–3 or only
      on the landing step, and is the Complete action re-labelled "Resubmit"?

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../error-states.md` ·
  `../../DESIGN-FEEDBACK.md`
