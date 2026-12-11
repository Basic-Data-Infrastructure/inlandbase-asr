# Public — delivery 2026-08-20

Revises the 2026-08-17 first delivery with the 2026-08-20 dev session
(decisions recorded in `CONVENTIONS.md` + `error-states.md`).

## Purpose
The public, logged-out entry point where a prospective participant (the
*applicant*) registers their organisation, plus the confirmation shown after
submitting.

## Screens in this delivery (`public.dc.html`)
- **Public register — Netherlands / Belgium / Germany** — one page (content + form).
  Desktop: two columns; Mobile: single stacked column. The country selector
  reshapes the form and identifier fields and re-routes in place. States: Default,
  Error (**format + required fields**). Includes a link to the login page.
  - Identifier per country: NL = KvK number; BE = Ondernemingsnummer; DE = register
    court + type (HRA…GsR) + number as a 2×2 (mints the EUID).
- **Registration submitted** — Default. Points the applicant to the activation
  email. **No "open the activation email" button** (functionally impossible).
- **Service unavailable** — Default. Full-page, with Retry (see `error-states.md §1`).
- Language control: EN / NL / DE.

## Requirements
- An applicant can start an application for their organisation; it becomes a draft first.
- Capture the organisation's basic data and legal identifiers (per country).
- Per-country register variants (NL / BE / DE).
- Validation is format-only for the identifiers: check formats; do not check
  whether the KvK is registered or whether the org / email already exists.
- **Required-field completeness** stacks on top of format validation: the Register
  button is **not silently disabled** — on submit, validate and **mark any missing
  required field** (e.g. email) with an inline error plus a short summary, and move
  focus to the first problem (`error-states.md §2`).
- If a service is unreachable, show the **Service unavailable** page; if a single
  action (submit) fails, show an inline error and preserve entered data
  (`error-states.md §1`).
- Multilingual UI: EN / NL / DE (separate axis from the country variant).
- Responsive: two columns on desktop, single stacked column on mobile.
- Links to the login page for users who already have an account.

## Principles & design decisions
- Landing and register are one page — no separate landing frame.
- Terms & conditions are not in the anonymous intake (they live in the wizard).
- No dev-only "log in as admin" pill.
- Language ≠ country.
- The confirmation page cannot open the user's mail client — it instructs, it
  doesn't launch email.

## Changes since previous delivery (2026-08-17)
- Register Error state now covers **format + required fields**; submit is no
  longer silently disabled when a required field (email) is blank — the missing
  field is marked instead (2026-08-20).
- **Service unavailable** page added; inline action-failed handling on submit
  (2026-08-20).
- Removed the **"open the activation email"** button from *Registration submitted*
  (2026-08-20).

## Open questions / to be decided
- [ ] DE identifier 2×2 pairing is tentative — to refine.
- [ ] BE single-field relabel; multilingual is EN/NL/DE (no French) — language for a BE applicant?
- [ ] Does selecting a country also set the UI language?
- [ ] Registration submitted: show a request reference? exact instructions?

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../error-states.md` ·
  `../../DESIGN-FEEDBACK.md` (items 5–8)
- Figma: <link to this round>
