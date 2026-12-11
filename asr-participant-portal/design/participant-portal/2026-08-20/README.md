# Participant Portal — delivery 2026-08-20

Revises the 2026-08-17 first delivery with the 2026-08-20 dev session
(decisions recorded in `CONVENTIONS.md` + `error-states.md`).
Scope: the **onboarding phase** (actor: Applicant). Self-service / org-access
(actor: Participant) is parked.

## Purpose
The authenticated space where an applicant tracks and completes their
application(s) after activating an account.

## Screens in this delivery (`participant-portal.dc.html`)
- **My applications** — Default (one application), Multiple applications, Empty.
- **Application wizard — Step 1 Your details** — Default, Error,
  **Sent back (register-administrator note)**.
- **Application wizard — Step 2 Verification** — Default, DE variant (upload-only),
  and three eHerkenning return states: identity verified / could-not-match /
  not-completed.
- **Application wizard — Step 3 Complete your application** — Default, Error (terms
  not accepted), **Error (application incomplete — lists missing steps/fields)**.
- **Application wizard — Sent back variant** — when an application is in Sent back,
  the wizard surfaces the register-administrator's note ("Note from the register
  administrator", amber) at the top of the step so the applicant sees what to fix
  before resubmitting. Shown on Step 1 in this delivery; editing happens in place,
  resubmit → Needs review.
- **Application status** — In progress, Sent back, **Needs review (post-submit
  landing)**, Declined, Cancelled, Archived.
- **Service unavailable** — Default. Full-page, with Retry (see `error-states.md §1`).
- Desktop / Mobile view; language control EN / NL / DE.

## Requirements
- Continue an application or cancel it.
- Entered details are stored when leaving the wizard.
- Once submitted, no free changes — except in Sent back, where the applicant edits
  and resubmits. In Sent back the **register-administrator's note is surfaced at the
  top of the wizard** so the applicant knows what to change; resubmit → Needs review.
  The registry identifier is editable only while Draft.
- Verification offers two paths: eHerkenning and document upload. DE is upload-only
  (no eHerkenning).
- Verification is informational — it never gates Submit.
- The step rail is freely navigable (not strictly linear).
- **Required-field completeness** must read across the freely-navigable steps: a
  required-but-empty field is visibly marked on its step, and Step 3 lists which
  steps/fields are still incomplete and **blocks Submit with a clear message** —
  not a silent disabled button (`error-states.md §2`, 2026-08-20).
- **On Submit, the applicant is redirected to the Application status screen
  (Needs review)** — the status page is the post-submit landing, not an in-wizard
  success panel (2026-08-20).
- An applicant can hold several applications.
- The wizard captures the context used for the **right-fit** assessment (nature of
  the organisation, reason for joining, and additional details) — surfaced to the
  admin under review criterion 2. **Selecting "other" for the organisation type no
  longer opens a free-text context field** (2026-08-20, confirmed = wizard right-fit
  step); this reduces the right-fit context passed to criterion 2.
- If a service is unreachable, show the **Service unavailable** page; if a single
  action (submit / save) fails, show an inline error and preserve entered data
  (`error-states.md §1`).

## Principles & design decisions
- Applicant and Participant are distinct actors.
- Sent back → resubmit → Needs review (not back through In progress).
- No Approved view here — on approval the applicant becomes a participant.
- Submit's success is the (updated) status page, not a separate confirmation.

## Changes since previous delivery (2026-08-17)
- Submit now redirects to **Application status (Needs review)** (2026-08-20).
- Added Step 3 **Error (application incomplete)** and required-field marking
  across the wizard (2026-08-20).
- **"Other" organisation type** no longer asks for a free-text context field
  (2026-08-20).
- **Service unavailable** page added; inline action-failed handling (2026-08-20).
- The never-rendered onboarding-request open-text field was removed from code —
  **no GUI change** (2026-08-20, recorded for traceability).
- Added the wizard **Sent back variant** — the register-administrator's note is
  surfaced in-wizard (amber "Note from the register administrator") so the applicant
  can edit in place and resubmit (2026-08-20).

## Open questions / to be decided
- [ ] Applicant-facing status wording (post-activation labelling).
- [ ] Sent back variant: does the note persist on Steps 2–3 or only on the landing
  step, and is the Complete action re-labelled "Resubmit" in this variant?

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../error-states.md` ·
  `../../DESIGN-FEEDBACK.md` (items 7–14)
