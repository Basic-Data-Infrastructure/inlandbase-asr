# Public — delivery 2026-08-17

## Purpose
The public, logged-out entry point where a prospective participant (the
*applicant*) registers their organisation, plus the confirmation shown after
submitting.

## Screens in this delivery (`public.dc.html`)
- **Public register — Netherlands / Belgium / Germany** — one page (content + form).
  Desktop: two columns; Mobile: single stacked column. The country selector
  reshapes the form and identifier fields and re-routes in place. States: Default,
  Error (format validation). Includes a link to the login page.
  - Identifier per country: NL = KvK number; BE = Ondernemingsnummer; DE = register
    court + type (HRA…GsR) + number as a 2×2 (mints the EUID).
- **Registration submitted** — Default. Points the applicant to the activation email.
- Language control: EN / NL / DE.

## Requirements
- An applicant can start an application for their organisation; it becomes a draft first.
- Capture the organisation's basic data and legal identifiers (per country).
- Per-country register variants (NL / BE / DE).
- Validation is format-only: check formats; do not check whether the KvK is
  registered or whether the org / email already exists.
- Multilingual UI: EN / NL / DE (separate axis from the country variant).
- Responsive: two columns on desktop, single stacked column on mobile.
- Links to the login page for users who already have an account.

## Principles & design decisions
- Landing and register are one page — no separate landing frame.
- Terms & conditions are not in the anonymous intake (they live in the wizard).
- No dev-only "log in as admin" pill.
- Language ≠ country.

## Changes since previous delivery
First delivery.

## Open questions / to be decided
- [ ] DE identifier 2×2 pairing is tentative — to refine.
- [ ] BE single-field relabel; multilingual is EN/NL/DE (no French) — language for a BE applicant?
- [ ] Does selecting a country also set the UI language?
- [ ] Validation / error-state behaviour (messages, on blur?).
- [ ] Registration submitted: show a request reference? exact instructions?

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../DESIGN-FEEDBACK.md` (items 5–8)
- Figma: <link to this round>
