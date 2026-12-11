# Emails — delivery 2026-08-17

## Purpose
Transactional mail across onboarding. Two implementation tracks: Keycloak pages
(activation / password) and app notifications (status changes). Each mail maps to
a status transition.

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

## Requirements
- Each mail is tied to a status transition (see mapping above).
- Reminders (#3, #5) align with the Overdue marker.
- No ARCHIVED mail — archiving is an internal admin action, not an applicant notification.

## Principles & design decisions
- Activation / password mails are Keycloak-hosted (`keycloak-theme/`); status
  notifications come from the app (EventDistributor).
- The CANCELLED admin notification is internal, separate from the applicant's
  "Application cancelled" confirmation (#10).

## Changes since previous delivery
First delivery.

## Open questions / to be decided
Nothing at the moment.

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../DESIGN-FEEDBACK.md`

