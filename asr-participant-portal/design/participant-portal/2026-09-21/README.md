# Participant Portal — delivery 2026-09-08

Revises the 2026-08-31 delivery. This delivery does **not** add new top-level
screens; it unifies the Applicant/Participant shell, fixes a document-upload
copy bug, ships an example editing interaction for My organisation (COMP-26,
scope not yet final), and extends the account menu. Onboarding and
self-service screen scope are otherwise unchanged from 2026-08-31.

Scope spans both phases of the portal:
- **Onboarding phase** (actor: Applicant).
- **Self-service phase** (actor: Participant).
- Suspended participants (account: **Participant — suspended**) get read-only
  access across the whole self-service phase — see Principles below.

## Purpose
The authenticated space where an applicant tracks and completes their
application(s), and — once admitted — where a participant views their
registered organisation and manages the systems that interact with the
Connected Trade Network.

## Screens in this delivery (`participant-portal.dc.html`)

### Onboarding phase (actor: Applicant)
- **Requests** _(was "My applications" until 09-18, COMP-730)_ — Default (one
  application), Multiple applications, Empty. Reachable via an account-scoped
  topbar icon rather than the sidebar, shown uniformly for Applicant and
  Participant account states — a pending request may not yet correspond to an
  organisation that exists in the ASR. Empty-state layout (icon well + heading
  + hint) is shared with My systems (Empty) — see Principles.
- **Application wizard — Step 1 Your details** — Default, Error, Returned with a note.
- **Application wizard — Step 2 Verification** — Default, DE variant (upload-only),
  **Upload: invalid file format** (new — non-PDF upload attempt, inline error),
  and three eHerkenning return states (identity verified / could-not-match /
  not-completed), Returned with a note. In **Returned with a note**, a
  previously-flagged upload slot now carries an amber **"Needs replacing"** tag
  and border (COMP-819) so the applicant can see at a glance which document to
  swap. The upload hint everywhere now correctly reads **"PDF · max 10 MB"**
  (previously listed JPG/PNG in error — relates COMP-901/COMP-930, PDF-only is
  the confirmed contract).
- **Application wizard — Step 3 Complete your application** — Default, Error (terms
  not accepted), Error (application incomplete), Error (submit failed), Returned
  with a note.
- **Application status** — In progress, Sent back, Needs review (post-submit
  landing), Declined, Cancelled, Archived.
- **Service unavailable** — Default (full-page, retry; see `error-states.md §1`).

> The prototype's Page selector still lists a "New application" state (a
> "Register your organisation" modal). This is inert leftover from the
> superseded COMP-835 adaptive-shell proposal — the real "New application"
> button opens the external public registration form. Flagged for removal
> from the prototype's control bar in a future pass.

### Self-service phase (actor: Participant)
- **Landing** — Default (placeholder), Organisation popover open. The active-org
  chip carries the "Sign out to switch" popover; one active organisation per
  session (no in-session switcher). The overview body is still a placeholder.
- **My organisation** (COMP-25) — view of the registered organisation across
  four tabs: Organisation details, Documents, Identifiers, Contact.
  - **General** fields (legal name, KvK number, participant reference, status)
    stay locked.
  - **Address, Other (website / nature / reason for joining) and Contact are
    now editable** via an Edit → inline fields → Save/Cancel pattern, with
    validation and inline errors (COMP-26). **This is an example interaction,
    not a finalised field list** — which fields ultimately stay editable is
    still to be decided with the PO/devs.
  - Identifiers remain read-only, consistent with the registry-identifier
    convention.
- **My systems** (COMP-39) — the participant's registered systems that interact
  with the CTN. States: Has systems (list + "Add system"), Empty, Add system
  (modal), Add system — error (name empty), Add system — action failed.
  Registering opens the Add system modal; the name is required, and a failed
  create shows an inline action-failed error while preserving input. Empty-state
  layout now matches My applications (Empty) — see Principles.
- **System detail** (COMP-42 view/edit, COMP-43 suspend/archive) — one
  status-driven screen. Statuses: **Active / Suspended / Archived**. Actions: Edit
  (name/note); Suspend; Archive. States: Active, Suspended, Archived, Suspend
  (modal), Archive (modal), Action failed.

## Requirements

### Onboarding phase
- Continue an application or cancel it; entered details are stored when leaving
  the wizard. Once submitted, no free changes except in Sent back (edit in place,
  the register-administrator's note surfaces at the top of the wizard, resubmit →
  Needs review). The registry identifier is editable only while Draft.
- Verification offers two paths (eHerkenning + document upload; DE is
  upload-only) and is informational — it never gates Submit. Uploads only
  accept PDF; a non-PDF attempt shows an inline "not supported, upload a PDF"
  error and leaves the slot empty (COMP-901).
- The step rail allows free **backward** navigation; **forward** progress is
  gated per step (2026-09-17) — each step validates its own required fields on
  "Next" and blocks forward progress until resolved, never a silent disabled
  button (`error-states.md §2`). The Step 3 "application incomplete" summary
  state no longer occurs, since Steps 1–2 are gated before it's reachable.
- On Submit, redirect to Application status (Needs review). An applicant can hold
  several applications.

### Self-service phase
- **My organisation**: Address, Other and Contact can be edited inline
  (COMP-26, example interaction — scope of editable fields not yet final);
  General stays locked. Editing is disabled entirely while the organisation's
  participation is suspended (see Principles).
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
- **Suspended participation** (account: Participant — suspended): a persistent
  banner explains the suspension; My organisation editing and Add/Suspend/
  Archive on systems are all disabled; all systems show as Suspended. Read-only
  across the self-service phase — matches the admin-side cascade decision
  (COMP-30/31).

## Principles & design decisions
- Applicant and Participant are distinct actors; the portal spans both phases in
  **one unified shell** (topbar + sidebar). Requests lives in the topbar as an
  account-scoped icon, shown uniformly for both account states (COMP-730,
  09-18 — supersedes the 09-08 "My applications is not shown to Participants"
  rule). The sidebar itself is hidden entirely when the account holds no
  accepted organisations; otherwise it shows Overview / My organisation / My
  systems.
- Empty-state layout (icon well + heading + hint text) is shared between
  Requests (Empty) and My systems (Empty).
- The account menu (shared design-system AccountMenu component) carries
  identity, Log out, and — new — a language switch (EN/NL/DE), wired to the
  header avatar trigger.
- Onboarding: Sent back → resubmit → Needs review; no Approved view (on approval
  the applicant becomes a participant); Submit's success is the status page.
- Self-service: My organisation's General fields stay locked; Address/Other/
  Contact have an example edit interaction (COMP-26, scope open).
- A system's participant-side lifecycle is **Active ⇄ Suspended** (reversible) or
  **→ Archived** (terminal, irreversible, confirmation-gated, logged).
- One active organisation per session; switching is sign-out-based (active-org
  chip → "Sign out to switch"). No in-session org switcher.
- Suspended participants get read-only access across the whole self-service
  phase; there is no separate "suspended applicant" state — suspension only
  applies once an organisation is an admitted participant.
- Starting a new registration from inside the Participant Portal is **not**
  supported; "New application" always opens the external public registration
  form (supersedes the 2026-08-31 COMP-835 adaptive-shell proposal).

## Changes since previous delivery (2026-08-31)
- **Applicant/Participant shell unified** — one topbar + sidebar component with
  conditional nav items (2026-09-08).
- **Empty-state layout made consistent** between My applications and My systems
  (2026-09-08).
- **Upload-hint copy corrected** to PDF-only, plus a new "Upload: invalid file
  format" state with inline error (COMP-901, relates COMP-930) (2026-09-08).
- **"Needs replacing" tag** on a flagged upload slot in the wizard resume state
  (COMP-819) (2026-09-08).
- **AccountMenu** extended with a language switch (EN/NL/DE) alongside Log out
  (COMP-883) (2026-09-08).
- **My organisation**: example edit interaction added for Address, Other and
  Contact (COMP-26) — scope of the final editable field list is still open
  (2026-09-08).
- Confirmed: no new-registration entry point inside the portal; "New
  application" always redirects externally (supersedes COMP-835) (2026-09-08).

## Open questions / to be decided
- [ ] Landing (self-service) — final overview content beyond the placeholder.
- [ ] How a participant-initiated system Suspend/reactivate relates to the
      admin-side cascade (a suspended participant suspends connected systems;
      reactivation does not auto-reactivate them — COMP-30 / COMP-31, milestone 1).
- [ ] Editing of organisation details (COMP-26) — which fields end up editable
      is not yet decided; revisit scope with PO/devs before implementation.
- [ ] Sent back variant (onboarding): does the note persist on Steps 2–3 or only
      on the landing step, and is the Complete action re-labelled "Resubmit"?
- [ ] Prototype cleanup: remove the inert "New application" Page/state left
      over from the superseded COMP-835 proposal.

## References
- `../../CONVENTIONS.md` · `../../status-model.md` · `../../error-states.md` ·
  `../../DESIGN-FEEDBACK.md` · `../../design-drop-log.md`
