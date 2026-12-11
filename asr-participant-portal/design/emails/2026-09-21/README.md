# Emails — delivery 2026-09-21

Revises the 2026-08-17 delivery. Adds two screens for the participant account
lifecycle (suspend / reactivate); the ten onboarding screens are unchanged.

## Purpose
Transactional mail across onboarding **and participant-account lifecycle**.
Three implementation tracks: Keycloak pages (activation / password), app
notifications for onboarding status changes, and app notifications for
account-level lifecycle events. Each onboarding mail maps to a status
transition; the two lifecycle mails map to a participant account action
(Suspend / Reactivate), not an onboarding-request status.

## Screens in this delivery (`emails.dc.html` — one Default state each, Desktop / Mobile)
1. **Activate your account** — self-registered → CREATED.
2. **Register invitation** — admin-created → CREATED.
3. **Reminder: activate your account**.
4. **Complete your application** — account active → IN PROGRESS (primary action = complete & submit).
5. **Reminder: complete your application**.
6. **Application received** — → NEEDS REVIEW.
7. **Application approved** — → APPROVED.
8. **Application declined** — → DECLINED.
9. **We need more information** — → SENT BACK.
10. **Application cancelled** — → CANCELLED.
11. **Participation suspended** _(new, 09-21)_ — sent when the register admin
    suspends a participant. States that connected systems have been suspended
    as well; credentials and data are kept.
12. **Participation reactivated** _(new, 09-21)_ — sent when the register
    admin lifts a suspension. Notes that connected systems are **not**
    automatically reactivated and must be reactivated individually in My
    systems.
13. **Confirm this application** _(new, 09-21)_ — sent when a new onboarding
    request is submitted using an **existing, already-active account's**
    email address (COMP-730) — the CREATED exception documented in
    `status-model.md`. CTA reads "Log in to review", not "Log in to confirm",
    so the mail itself never implies that logging in constitutes confirmation;
    the actual confirm/decline happens in the Requests topbar icon. Ignoring
    the mail does nothing — the request stays CREATED until acted on.

## Requirements
- Each onboarding mail is tied to a status transition (see mapping above).
  Reminders (#3, #5) align with the Overdue marker.
- The two lifecycle mails (#11, #12) are tied to a **participant account**
  action, not a request status — they fire from the admin-portal Suspend /
  Reactivate action on Participant detail, mirroring the connected-systems
  cascade described in `readme-admin-portal.md`.
- **Confirm this application** (#13) fires on the CREATED exception for an
  existing account (COMP-730) — see `status-model.md`, CREATED row — not on
  the ordinary self-registered/admin-invited CREATED path, which still uses
  #1/#2.
- No ARCHIVED mail — archiving is an internal admin action, not an applicant notification.

## Principles & design decisions
- Activation / password mails are Keycloak-hosted (`keycloak-theme/`); status
  and lifecycle notifications come from the app (EventDistributor).
- The CANCELLED admin notification is internal, separate from the applicant's
  "Application cancelled" confirmation (#10).
- Terminology is **"suspended / reactivated"** throughout, not "unsuspended" —
  matches the admin-portal and participant-portal wording (resolves COMP-30/31
  wording, 2026-08-31).
- Reactivation is **deliberately non-cascading**: the mail exists precisely to
  tell the participant that connected systems need manual reactivation, so it
  doesn't silently imply everything is back up.
- **"Confirm this application"'s CTA reads "Log in to review", never "Log in
  to confirm"** (09-11) — logging in must not read as the confirmation itself;
  confirming/declining happens explicitly via the Requests topbar icon after
  login.

## Changes since previous delivery (2026-08-17)
- Added **Participation suspended** and **Participation reactivated** screens
  for the participant account lifecycle (2026-09-21, relates COMP-30/31).
- Added **Confirm this application**, for the COMP-730 existing-account
  CREATED exception (2026-09-21).
- Onboarding screens (#1–10) are unchanged from 2026-08-17.

## Open questions / to be decided
Nothing at the moment.

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../DESIGN-FEEDBACK.md`

