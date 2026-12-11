# Auth — delivery 2026-08-17

## Purpose
The Keycloak-hosted pages shared by all users. Designed as a theme over the
**standard Keycloak page set** — same visual language, Keycloak-constrained
structure. Mirrors the repo's `keycloak-theme/`.

## Screens in this delivery (`auth.dc.html`)
- **Login** — Default; Error (invalid credentials).
- **Activate account / set password** — Default; Error (invalid / expired link);
  Field error.
- **Reset password** — Default; Sent (confirmation).
- Desktop / Mobile view.

## Requirements
- A single login page for all users; role (admin vs participant) is resolved
  after authentication, not on the login page.
- Account activation = the applicant's first login, where they set a password.
- Invalid fields render as a soft red outline (not PatternFly's default red fill).
- Structure is constrained by Keycloak; theme the standard pages, don't invent new ones.

## Principles & design decisions
- One login page (2026-08-06 decision).
- Theme over the standard Keycloak page set; `keycloak-theme/` is the base and the scope boundary.

## Changes since previous delivery
First delivery.

## Open questions / to be decided
- [ ] After-login routing — one login → role-based redirect (with devs).
- [ ] Does Reset password reuse the set-password UI, or a separate variant?

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../DESIGN-FEEDBACK.md` (items 1, 16)

