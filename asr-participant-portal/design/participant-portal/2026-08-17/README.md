# Participant Portal — delivery 2026-08-17

Scope: the **onboarding phase** (actor: Applicant). Self-service / org-access
(actor: Participant) is parked.

## Purpose
The authenticated space where an applicant tracks and completes their
application(s) after activating an account.

## Screens in this delivery (`participant-portal.dc.html`)
- **My applications** — Default (one application), Multiple applications, Empty.
- **Application wizard — Step 1 Your details** — Default, Error.
- **Application wizard — Step 2 Verification** — Default, DE variant (upload-only),
  and three eHerkenning return states: identity verified / could-not-match /
  not-completed.
- **Application wizard — Step 3 Complete your application** — Default, Error (terms not accepted).
- **Application status** — In progress, Sent back, Needs review, Declined,
  Cancelled, Archived.
- Desktop / Mobile view; language control EN / NL / DE.

## Requirements
- Continue an application or cancel it.
- Entered details are stored when leaving the wizard.
- Once submitted, no free changes — except in Sent back, where the applicant edits
  and resubmits. The registry identifier is editable only while Draft.
- Verification offers two paths: eHerkenning and document upload. DE is upload-only
  (no eHerkenning).
- Verification is informational — it never gates Submit.
- The step rail is freely navigable (not strictly linear).
- An applicant can hold several applications.
- The wizard captures the context used for the **right-fit** assessment (nature of
  the organisation, reason for joining, and additional details) — surfaced to the
  admin under review criterion 2.

## Principles & design decisions
- Applicant and Participant are distinct actors.
- Sent back → resubmit → Needs review (not back through In progress).
- No Approved view here — on approval the applicant becomes a participant.

## Changes since previous delivery
First delivery.

## Open questions / to be decided
- [ ] Applicant-facing status wording (post-activation labelling).

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../DESIGN-FEEDBACK.md` (items 7–14)
