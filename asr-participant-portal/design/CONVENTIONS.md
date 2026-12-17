# Design conventions — naming contract

This file is the **naming contract** between design and code. Both sides bind to
the names below so that changes between design deliveries stay machine-readable:
a screen name that is identical on both sides is the "join key" a delta can be
matched against. Change names here deliberately and in agreement — never
silently inside a prototype.

_Last updated: 2026-10-02_

## Decisions

- **2026-09-18 — "Requests" replaces "My applications" as a topbar icon, not a
  sidebar item (COMP-730).** A pending request may not yet correspond to an
  organisation that exists in the ASR, so it cannot live in the org-scoped
  sidebar; it moves to an account-scoped icon in the topbar (checklist glyph),
  shown uniformly for Applicant and Participant account states. Badge is
  scoped to **SENT BACK status and unconfirmed COMP-730 pending items only**
  — not IN PROGRESS or NEEDS REVIEW. The onboarding-confirmation popup is
  **persistent/non-dismissible**. Declining a request ("No, this is not
  mine") sets it to **CANCELLED** and keeps it visible in the list; accepting
  routes to the list's normal state, not a forced "Empty" state. This
  **supersedes** the 2026-08-19 "My requests" sidebar-section language
  (COMP-653/669) and the 2026-09-08 "My applications hidden for Participants"
  rule below — both are left standing as history. The Screen names section is
  updated to match (see Participant Portal — onboarding phase, below).
- **2026-09-17 — Wizard validation moves from Submit to per step.** Instead of
  deferring completeness checks to Step 3 ("Complete your application"), each
  step validates its own required fields on its "Next" action (Step 3's Submit
  is its "Next"-equivalent) and blocks forward progress until resolved.
  **Backward navigation stays free** — this partially supersedes the
  "freely navigable rail" note (2026-08-17) for forward movement only. The Step
  3 "Error (application incomplete — lists missing steps/fields)" state is
  **dropped**: it can no longer occur once Steps 1–2 are gated. Full pattern in
  `error-states.md` §2.
- **2026-09-18 — The "N of 3 steps" meter is gone (COMP-1110).**
  `DESIGN-FEEDBACK.md` item 14 records the meter as *keep — design should absorb
  it*. The design did not absorb it: the 2026-09-08 participant-portal delivery
  draws a numbered step rail as the wizard's only progress affordance, and an
  applications row of organisation, status, reference and date. Neither surface
  carries a completed-step count. **The meter is removed from both**; item 14 is
  left standing as the record of what was agreed, and this note supersedes its
  meter clause.
  - **Ruled 2026-10-02: verification is Step 2's completeness.** It gates
    Step 3 and Submit; item 14's "verification never gates" is superseded
    (`DESIGN-FEEDBACK.md` item 65). Step 2's Next stays enabled and explains
    itself when pressed unverified (`error-states.md` §2).
  - **Why it had to go rather than be corrected.** The meter drew two different
    quantities as one control: the bars filled on the step being viewed, the
    text counted steps completed from persisted facts, so the two contradicted
    each other on every step reachable without having finished it.
  - **The card keeps a subtitle.** The meter line was the application card's
    only subtitle, and an applicant may hold several open applications at once,
    so it is replaced by the reference and date the design's row shows — not
    simply deleted. The status chip the design draws beside the organisation
    name ships with it.

- **2026-09-18 — Right-fit context is gone from the wizard (COMP-1127).** The
  2026-08-17 ruling below states that "the wizard captures extra context for the
  **right-fit** assessment (nature of the organisation, reason for joining, and
  additional details); Request details surfaces these under criterion 2". That is
  **no longer true and does not come back**: both questions are removed from the
  wizard, the API, the participant profile and the database. Request details
  shows no such rows. The entry below is left standing as the record of what was
  agreed on 2026-08-17 — this note supersedes it.
  - **The right-fit *decision* is untouched.** `right-fit-for-the-register` is an
    admin review attribute and a different thing that happens to share the name;
    it stays, now resting on register checks alone. Do not read the removal of
    the two questions as the removal of criterion 2.
  - **The delivered prototypes still show both questions**, in both portals and
    in the most recent drop of each, so they are stale on this point. Raised
    with design as `DESIGN-FEEDBACK.md` item 49. We do not edit delivered drops
    ourselves; they are incoming data.
- **2026-08-25 — Two stale prototype claims resolved against the code (COMP-727).**
  Raised with design; recorded here so the prototype and the build stop
  disagreeing. The bulk-import ruling below is settled (see its own note); the
  Overdue ruling may still be reopened with the designer if it is not wanted.
  - **Bulk import accepts `.xlsx` only — `.csv` is not supported.**
    `BulkUploadPanel.vue` sets `accept=".xlsx"` and the server parses XSSF
    workbooks only, rejecting anything else outright
    (`BulkImportService.parse` — "Only .xlsx files are accepted"). **`.xlsx`
    wins**: it is the shipped behaviour, and `.csv` support would be new
    scope, not a copy fix. `error-states.md` §3 names the accepted format
    explicitly. **Settled 2026-09-10 (COMP-740): we do not support `.csv`** —
    this item is closed, not open for reopening. Adding `.csv` would be a new
    feature request on the backend parser first. The prototype's stale
    "a .xlsx or .csv file" copy is **still outstanding on the design side**:
    it is requested in `DESIGN-FEEDBACK.md` item 48 and should land with the
    next admin-portal drop. We do not edit delivered drops ourselves — they
    are incoming data.
  - **The Overdue threshold is backend-owned and per status.** The prototype
    hard-codes "7 days or more". Since COMP-580 the frontend reads
    `settings.overdueThresholdDaysFor(status)`, fetched from the backend, with
    7 days only as the fallback default. **The per-status backend setting
    wins**; treat any number in a prototype as illustrative, never as the rule.
    This settles the DELTA-2026086 §9 "per-status Overdue thresholds" item.
- **2026-08-25 — `screenshots/` is not required per delivery (COMP-727).** The
  folder-structure block asked for a `screenshots/` folder in every dated
  delivery; no delivery has ever contained one, in either the 2026-08-17 or the
  2026-08-20 round. Rather than carry a rule nobody meets, the requirement is
  **dropped**: the `<product>.dc.html` prototype is the deliverable, and
  `screenshots/` is optional context when a still image helps.
- **2026-08-20 — Error/validation model + review-block categories (with devs).**
  Full patterns in **`error-states.md`**; the contract-level points:
  - **Service availability is two levels:** a full **Service unavailable** page
    when a service is unreachable, vs an inline / toast **Action failed** state
    when one action fails (entered data preserved). Public / Participant / Admin;
    the Keycloak/Auth pages are out of scope (Keycloak's own error pages).
  - **Never silently disable Submit.** On Submit, validate and show what is
    missing (inline field error + summary + focus first problem). Required fields
    are marked. In the wizard the final step lists incomplete steps/fields.
  - **Hard vs soft review blocks.** `BLOCKS_APPROVAL_HARD` is a **non-overridable**
    block (e.g. *an identifier already held by an active participant*): Approve is
    blocked and a **'special' blocking banner** shows on Request details (only
    Approve is blocked; Decline / Send back / Archive stay available). This is
    **distinct from** the soft, overridable criteria gaps — so "override-approve
    is always available" is scoped to **soft** gaps only (see the 2026-08-17
    review decision, amended below).
  - **On submit → status page.** After the applicant submits, they are redirected
    to the (updated) **Application status** screen (Needs review).
  - **Confirmation page:** the "open the activation email" button is removed
    (functionally impossible).
  - **Business type "other"** no longer asks for a free-text context field; and
    the never-rendered open-text field on the onboarding request is removed from
    code (no design change).
  - **Wizard Sent back variant.** When an application is in Sent back, the
    register-administrator's note surfaces at the top of the wizard (amber "Note
    from the register administrator"); the applicant edits in place and resubmits
    → Needs review. New state on Step 1: *Sent back [register-administrator note]*.

- **2026-08-17 — First full prototype delivery (all five products).** Each product
  is a single `<product>.dc.html` prototype with a control bar (Page / View
  [Desktop·Mobile] / State). The delivered page × state inventory is the Screen
  names section below. The admin review panel scores four acceptance criteria as
  cards (status pills Verified / To review / Rejected; attribute checklist ✓/✕/?)
  and adapts criteria 3–4 to the verification method (eHerkenning vs documents).
  SENT BACK → resubmit → NEEDS REVIEW (not via IN PROGRESS) confirmed with dev
  2026-08-07.
- **2026-08-17 — Review & lifecycle rules (with devs).**
  - The four acceptance criteria and their attributes are **illustrative** — they
    show how the review works; the final criteria/attributes are decided later.
  - Each **attribute** carries its own verdict (accepted or rejected); a criterion
    rolls up from its attributes.
  - The wizard captures extra context for the **right-fit** assessment (nature of
    the organisation, reason for joining, and additional details); Request details
    surfaces these under criterion 2.
  - **Override is always available for *soft* criteria gaps:** an admin can accept
    an organisation even when not all criteria are verified — a reason is recorded
    in the audit trail. This does **not** apply to a hard block
    (`BLOCKS_APPROVAL_HARD`, 2026-08-20), which cannot be overridden.
  - **Archiving is irreversible:** once archived, a request cannot be un-archived
    (confirm before archiving).
  - **Multiple onboarding requests for one company can coexist** in the queue;
    de-duplication is deferred to the PO.
- **2026-08-06 — "Participant" over "Member".** The user-facing / display term
  for a `deelnemer` is **Participant** (the requirements/user stories use
  "deelnemer" throughout; "member" only appears in the architecture docs and code
  as the name of a reused open-source *Member Portal* component). The portal is
  therefore the **Participant Portal**.
  _Still to confirm with the devs:_ whether the code identifier is renamed
  `member` -> `participant` too, or the code keeps `member` internally while the
  display name is "Participant". Until confirmed, treat `member` (code) and
  `Participant` (design/display) as equivalent — see the mapping in Actors below.
- **2026-08-06 — Applicant and Participant are distinct actors.** See Actors.
- **2026-08-06 — One login page.** There is a single login page for all users
  (Keycloak-hosted, one IdP). No separate admin login; the earlier "log in as
  admin" entry was a dev-only, localhost-only affordance and is not a product
  page. Role (admin vs participant) is resolved after authentication, not on the
  login page.
- **2026-08-06 — Dark mode dropped.** A single light theme across all portals.
  The admin portal is no longer dark-only; this feeds the theming work under
  `design-system/`.
- **2026-08-06 — EP01 screen inventory refined.** Key structural calls:
  - **Language ≠ country.** UI language (EN/NL/DE) and the country register variant
    (NL/BE/DE, which reshapes the form and identifier) are separate axes.
  - **Verification is wizard Step 2**, with eHerkenning + upload as paths inside
    it; **DE is a separate variant** (upload-only, single column, no eHerkenning).
  - **Request details is one status-driven screen**, not a page per status — the
    status decides which sections/actions render.
  - **New request has two modes** (single form / bulk upload); bulk upload is not
    a standalone screen.
  - **Override-approve:** an admin may approve an organisation even when evidence
    is not validated. (Distinct from reversing an end state / four-eyes, which stays
    open with PO/devs.)
  - **Auth pages theme the standard Keycloak page set** (`keycloak-theme/` in the
    repo is the base and the scope boundary), not bespoke pages.
- **2026-08-06 — Multi-tenant participant access.** One account can be linked to
  several participant organisations, but views **one active organisation at a
  time** and can switch at any moment. An always-available **org switcher** (in
  the topbar) is the constant; the login only sometimes shows a chooser:
  - one org -> straight in, no chooser;
  - several orgs with a usable previous selection -> land in the last active org (preselected), switcher available;
  - several orgs with no usable previous selection (first login, or the previous org is no longer accessible) -> show the **Choose organisation** screen.
  Edge states: access to zero orgs reuses the **No access** screen; losing access
  to the active org mid-session must be handled. The active org is a context that
  scopes everything and must be enforced server-side (BFF/API).
- **2026-08-19 — After-login routing, org switching, and active-org resolution
  (with devs, COMP-653).**
  **IMPLEMENTED (COMP-669)** — shipped, not open: the role-aware landing is
  `src/auth/landing.ts`, which cites COMP-669 in its own doc comment.
  - **After-login routing is role-aware, not hardcoded.** An admin lands in the
    admin shell; if she *also* holds open OBRs as a requestor, a side-menu entry
    for that appears (enabled) alongside the admin nav — same shell, not a
    separate space. A requestor/participant lands in a shell with the same
    side-menu shape as the admin shell (not the current bare
    `ApplicantShell`/`ParticipantShell` split):
    - exactly one OBR and no Participants -> no side-menu entries at all (go
      straight to that one request);
    - more than one OBR running -> one entry, **"My requests"**;
    - one or more activated Participants held -> a second entry at the top,
      **"My Participants"** (Chanell's copy groups requestors under
      "Participants" too — this is the GUI label, not a rename of the
      `applicant`/`member` code identifiers or the Actors table above).
    Today's hardcoded `memberLogin() -> /my-requests` (RegisterView.vue) and the
    localhost-only admin pill are both superseded by this — see the follow-up
    ticket.
  - **Org switching moves into Keycloak, for M1.** Rather than a client-side
    selector, the Keycloak login flow's organization-selection authenticator
    (KC26) forces a user who belongs to more than one organization to pick one
    at login. **Switching an org, for M1, is logout -> log back in and pick the
    other one** — there is no in-session switch. This retires the client-side
    `/participant/select` multi-org screen and the "Switch organisation" nav
    entry in `ParticipantShell.vue` for the multi-org case (the sole-participant
    bypass stays, trivially — nothing to choose). See the follow-up ticket.
  - **Active-org resolution follows from the above.** With the org choice forced
    at login, the active org is effectively fixed for the session at
    authentication time rather than picked by a route the client navigates to.
    The backend continues to enforce access via the token's `organization`
    membership claim (`OwnParticipantGuard`) regardless of which mechanism
    picked the active one.
- **2026-08-06 — The component library is read-only / generated.** The
  component-library bundle (COMP-240, `design-sync/`) flows code -> design and is
  regenerated by the devs from the real components — never edit it directly.
  Component optimisations and brand/theme changes are delivered design -> code as
  a normal dated snapshot under `design-system/<YYYY-MM-DD>/` (not inside a
  touchpoint folder). Distinguish two kinds: **theming/tokens** (colours,
  typography, radii, spacing, per-association branding — the visual-language layer
  the devs translate into a theme preset) and **component structure/behaviour**
  (the components themselves). Both go via a new folder + PR.
- **2026-07-28 — Status model revised (proposal).** A request now carries one
  **status** (with an owner: applicant / signatory / admin), separated from
  **markers** (attention flags — Overdue, Flagged — that don't change the process
  position) and **tabs** (saved views grouping by who has the ball). Discussed
  with PO & tech lead. **Status names are provisional** — the PO will optimise
  them. Full model in `status-model.md`. The canonical vocabulary below stays in
  force until the PO finalises the new names (then update here + align the code
  in the same round).

## Actors & roles

| Actor             | Term (nl)   | When                                   | Code identifier |
|-------------------|-------------|----------------------------------------|-----------------|
| **Applicant**     | aanvrager   | During onboarding, before activation   | `applicant`     |
| **Participant**   | deelnemer   | After activation (member of the network)| `member` (tbc) |
| **Administrator** | beheerder   | Association-side, reviews & manages     | `admin`         |

- The **Applicant** applies via the public register and, after activating an
  account, tracks and completes their application(s). They are not yet a
  Participant.
- The **Participant** is the activated organisation. Participant self-service is
  post-activation: viewing the organisation (read-only) and managing systems ship
  in the 2026-08-31 delivery; editing organisation details (identifiers, contacts,
  branding) remains parked pending a backing API.
- The Participant Portal spans both phases: an **onboarding phase** (actor:
  Applicant) and a **self-service phase** (actor: Participant).

## Products

The `design/` directory is organised **per product** (one top-level folder each).
Most are user-facing touchpoints; `design-system/` is a cross-cutting area, not a
touchpoint.

| Product            | Folder                | Description                                          |
|--------------------|-----------------------|------------------------------------------------------|
| Public             | `public/`             | Public, logged-out: register + confirmation          |
| Participant Portal | `participant-portal/` | Authenticated: onboarding (applicant) + self-service (participant) |
| Admin Portal       | `admin-portal/`       | Administration: dashboard, review queue, request detail |
| Auth               | `auth/`               | Keycloak-hosted pages: login, account activation, set password, error states |
| Emails             | `emails/`             | Transactional mail (Keycloak + app notifications)    |
| Design system      | `design-system/`      | Cross-cutting (not a touchpoint): component-library changes + theming / branding |

## Screen names

The join keys. Every product is a single `<product>.dc.html` prototype with a
control bar: **Page** (screens below), **View** (Desktop · Mobile — real
responsive layouts), **State**. The state names below are part of the contract.

> Note: the code component-library cards currently label the authenticated
> screens "Member portal — …". Aligning those card names to "Participant
> portal — …" is part of executing the 2026-08-06 naming decision (dev to-do),
> so the join key stays intact.

**Public** (actor: Applicant, anonymous) — `public.dc.html`; language control EN/NL/DE
_Delivery: 2026-08-20 (revises 2026-08-17). Each state below is tagged with the
delivery that introduced it._
- Public register — Netherlands  _(Default [08-17], Error [format + required fields — 08-17, widened to required fields 08-20])_
- Public register — Belgium  _(Default [08-17], Error [format + required fields — 08-17/08-20])_
- Public register — Germany  _(Default [08-17], Error [format + required fields — 08-17/08-20]; identifier 2×2 mints the EUID)_
- Registration submitted  _(Default [08-17] — no "open the activation email" button, 08-20)_
- Service unavailable  _(Default [08-20] — full-page, retry; see error-states.md §1)_

**Participant Portal — onboarding phase** (actor: Applicant) — `participant-portal.dc.html`; language control EN/NL/DE
_Delivery: 2026-08-20 (revises 2026-08-17)._
- Requests _(was "My applications" until 09-18, COMP-730 — a topbar icon now,
  not a sidebar item; see the 09-18 decision above)_  _(Default [one
  application], Multiple applications, Empty — all 08-17)_
- Application wizard — Step 1 Your details  _(Default [08-17], Error [08-17], Sent back [register-administrator note — 08-20])_
- Application wizard — Step 2 Verification  _(Default [08-17], DE variant [upload-only — 08-17], Upload: invalid file format [09-08, inline error, COMP-901], and three eHerkenning return states: identity verified / could-not-match / not-completed — 08-17; Returned with a note now shows an amber "Needs replacing" tag + border on the flagged upload slot — 09-08, COMP-819; upload hint corrected to "PDF · max 10 MB" everywhere — 09-08, relates COMP-930)_
- Application wizard — Step 3 Complete your application  _(Default [08-17], Error [terms not accepted — 08-17], Error [submit failed]; Error [application incomplete — lists missing steps/fields — 08-20] dropped 09-17, see Decisions)_
- Application status  _(applicant-facing: In progress, Sent back, Declined, Cancelled, Archived — 08-17; Needs review [post-submit landing] — 08-20)_
- Service unavailable  _(Default [08-20] — full-page, retry; see error-states.md §1)_

_Step rail allows free **backward** navigation; **forward** progress is gated
per step since 2026-09-17 (each step validates on its own Next; was fully
free before). The verification meter is informational (never gates
Next/Submit). In **Sent back**, the register-administrator's note surfaces at
the top of the wizard (amber "Note from the register administrator") and the
applicant edits in place; resubmit → Needs review. "No access" (zero-orgs /
forbidden) is not in this delivery._

**Participant Portal — self-service phase** (actor: Participant) — `participant-portal.dc.html`; language control EN/NL/DE
_Delivery: 2026-09-08 (revises 2026-08-31)._
- Landing  _(Default [placeholder — 08-31], Organisation popover open [active-org chip → Sign out to switch — 08-31])_
- My organisation  _(tabs: Organisation details / Documents / Identifiers / Contact — all 08-31; General fields locked; Address / Other / Contact now carry an example edit interaction — 09-08, COMP-26, final editable field list still open)_
- My systems  _(Has systems, Empty, Add system [modal], Add system — error [name empty], Add system — action failed — all 08-31; empty-state layout aligned with My applications [Empty] — 09-08)_
- System detail  _(status-driven: Active / Suspended / Archived; Suspend [modal, reversible] / Archive [modal, terminal] / Action failed — all 08-31)_
- Account: **Participant — suspended** _(09-08 — read-only across the whole self-service phase: My organisation editing and system Add/Suspend/Archive disabled, all systems shown Suspended; no separate "suspended applicant" state exists)_

_A system's participant-side lifecycle is **Active ⇄ Suspended** (reversible) or **→ Archived** (terminal, irreversible, confirmation-gated, logged — matches the product-wide ARCHIVED rule)._

_Applicant and Participant shells unified into one topbar + sidebar component. Requests is now a topbar icon shown uniformly for both account states (COMP-730, 09-18 — supersedes the 09-08 "My applications hidden for Participants" rule); the sidebar itself is hidden entirely when the account holds no accepted organisations, and otherwise shows Overview / My organisation / My systems. AccountMenu (shared design-system component) extended with a language switch (EN/NL/DE) alongside Log out (09-08, COMP-883)._

> Org switcher / "Choose organisation" remains out of scope — one active
> organisation per session; switching is sign-out-based (active-org chip →
> "Sign out to switch"). Starting a new registration from inside the portal
> remains out of scope — "New application" always opens the external public
> registration form (supersedes the 2026-08-31 COMP-835 adaptive-shell
> proposal, confirmed 09-08).

**Admin Portal** (actor: Administrator) — `admin-portal.dc.html`
_Delivery: 2026-08-31 (adds participant lifecycle screens; revises 2026-08-20 / 2026-08-17)._
- Dashboard  _(Default [08-17]; summary + worklist, grows with future features)_
- Requests (review queue)  _(tabs: Needs action / Open / Recently closed / Archive; plus Empty; status pills + Overdue / Flagged markers — all 08-17)_
- New request  _(modes: single form / bulk upload — 08-17; bulk upload — error [invalid format] and bulk upload — error [row-level issues] — 08-20; bulk upload — importing / imported / import failed / outcome unknown [10-23, COMP-1597, proposal; failure states 10-26, COMP-1766])_
- Request details  _(one status-driven screen; review states: Needs review — documents path / Needs review — eHerkenning path / Rejected — sanction-list hit — 08-17; Blocked — hard check [BLOCKS_APPROVAL_HARD] — 08-20; Action failed — 08-31; lifecycle states: Created / In progress / Sent back / Approved / Declined / Archived — 08-17)_
- Participants  _(Default [has participants], Empty, Action failed — all 08-31; organisations admitted to the network)_
- Participant detail  _(status-driven: Active / Suspended; Suspend [modal] / Reactivate [modal] / Action failed — all 08-31)_
- Service unavailable  _(Default [08-20] — full-page, retry; see error-states.md §1)_

_Participant lifecycle (08-31): a participant is **Active ⇄ Suspended** (reversible). Suspend is temporary — it pauses the participant's access **and** cascades to its connected systems (suspended with reason "participant suspended"); the participant is notified by email. **Reactivating does not auto-reactivate the systems** — those are reactivated manually (milestone 1). Terminology is **Suspended / Reactivate** throughout (not "Deactivated"), resolving the COMP-30 / COMP-31 wording question._

The **review panel** scores **four acceptance criteria** as cards, each with a
status pill (Verified / To review / Rejected) and an attribute checklist. Each
**attribute** can be accepted or rejected (✓ / ✕; ? = not yet reviewed), and a
criterion rolls up from its attributes. The four criteria and their attributes are
**illustrative** — they demonstrate the mechanism; the final set is decided later.
Criteria 3–4 adapt to the verification method: eHerkenning shows "Validated
through eHerkenning"; documents show the manual ID / authorisation checks.
Decision: Approve / Decline / Send back — **Approve is always available for soft
criteria gaps**, even when not every criterion is verified; the override reason is
recorded in the audit trail. A **hard block** (`BLOCKS_APPROVAL_HARD`) is the
exception: Approve is blocked and a 'special' blocking banner shows on Request
details (see `error-states.md`).

**Auth** (actor: all; Keycloak-hosted — theme over the standard Keycloak page set) — `auth.dc.html`
_Delivery: 2026-08-17; not revised in the 2026-08-20 round._
- Login  _(Default, Error [invalid credentials])_
- Activate account / set password  _(Default, Error [invalid / expired link], Field error)_
- Reset password  _(Default, Sent [confirmation])_

**Emails — onboarding** (delivery 2026-08-17, not revised in the 2026-08-20 round; `emails.dc.html`; one Default state each, Desktop/Mobile view; each tied to a status transition)
1. Activate your account  _(self-registered → CREATED)_
2. Register invitation  _(admin-created → CREATED)_
3. Reminder: activate your account  _(to do)_
4. Complete your application  _(account active → IN PROGRESS; primary action = complete & submit)_
5. Reminder: complete your application
6. Application received  _(→ NEEDS REVIEW)_
7. Application approved  _(→ APPROVED)_
8. Application declined  _(→ DECLINED)_
9. We need more information  _(→ SENT BACK)_
10. Application cancelled  _(→ CANCELLED)_

## Status vocabulary (request status)

The working vocabulary is the nine-status model in **`status-model.md`** (statuses
+ markers + tabs), now used across the prototype:
`CREATED · IN PROGRESS · WAITING (M2, out of scope) · SENT BACK · NEEDS REVIEW ·
APPROVED · DECLINED · CANCELLED · ARCHIVED`.

> ⚠ **Names pending final PO sign-off.** These names are in use but the PO has not
> confirmed them as final. The code already uses them as enum values, spelled in
> PascalCase since COMP-619 — `Created · InProgress · SentBack · NeedsReview ·
> Approved · Declined · Cancelled · Archived` (`status-model.md` calls the same
> spelling CamelCase) — on both sides: `OnboardingRequest.Status` in asr-service,
> and `lib/statusPresentation.ts` / `lib/requestQueue.ts` in the frontend, under
> a compile-time exhaustiveness guard. The SCREAMING_SNAKE
> spelling above is the design's **display** vocabulary, not an enum value.
> `WAITING` is M2 and has no enum value yet. `ARCHIVED` is a real status reached
> from any live status (COMP-572) — earlier code modelled it as an `archivedAt`
> marker with a reversible `unarchive` action; both are retired. Only the
> generated component library (`design-sync/`) is still stale, carrying some of
> the retired flat-set labels (`Submitted / UnderReview / ChangesRequested /
> Approved / Rejected`); regenerating it is COMP-729. Aligning the card labels
> (and any enum values the PO renames) is a dev to-do, done in one round once the
> PO signs off — that is the moment the join key changes.

Tabs (saved views): **Needs action · Open · Recently closed · Archive**. "Archive"
is the tab; `ARCHIVED` is the status. Full tab semantics in `status-model.md`.

## Identifiers & references

- **Request reference:** short form of the request UUID — first 8 hex characters,
  monospace (e.g. `3c9f21ab`). No invented numeric references.
- **Business identifier (per country):** NL = KvK number, BE = Ondernemingsnummer,
  DE = register court + type (HRA…GsR) + number (together they mint the EUID).
- The registry identifier is read-only by default and editable only while the
  request is `Created` or `InProgress` — the two pre-submission states. An
  identifier edit is **not** refused when another open request already holds
  the identifier: duplicate open requests are allowed, at intake and on edit
  alike, and admission settles them. Once the request leaves those two
  states — including `SentBack`, where the other scalar fields *are* editable —
  the identifier is frozen. (`Draft` / `Submitted` were the retired flat vocabulary; see
  `status-model.md` Mapping.)

## Folder structure & versions

Folders are organised **per product**; each delivery is a frozen dated snapshot.

```
asr-participant-portal/design/
  CONVENTIONS.md                 # naming contract (root, stable)
  status-model.md                # status / marker / tab model
  error-states.md                # cross-cutting error / validation model
  DESIGN-FEEDBACK.md             # from the devs

  public/2026-08-17/             # one snapshot per delivery
    README.md
    public.dc.html               # one control-bar prototype per product
  public/2026-08-20/             # the newest snapshot is the current version
    README.md
    public.dc.html
  participant-portal/2026-08-17/
    README.md
    participant-portal.dc.html
  participant-portal/2026-08-20/
    README.md
    participant-portal.dc.html
  admin-portal/2026-08-17/
    README.md
    admin-portal.dc.html
  admin-portal/2026-08-20/
    README.md
    admin-portal.dc.html
  auth/2026-08-17/               # not revised in the 2026-08-20 round
    README.md
    auth.dc.html
  emails/2026-08-17/             # not revised in the 2026-08-20 round
    README.md
    emails.dc.html

  design-system/                 # cross-cutting: component + theme/brand work
    2026-11-xx/                  # a later milestone
      README.md ...

  2026-07-15-onboarding/         # existing dev delivery — kept as history
    ...
```

- **Folder = product, subfolder = delivery (date).** The newest dated folder in
  a product is the current version; no separate `current/` folder is needed (the
  living version lives in Claude Design / Figma). A product not revised in a
  round simply has no folder for that date — Auth and Emails stand at 2026-08-17.
- **A `screenshots/` folder is optional**, not required (2026-08-25 decision):
  the `<product>.dc.html` prototype is the deliverable.
- **One feature increment can touch several products at once.** A change that
  spans e.g. Public + Participant + Admin lands as a single PR that adds a folder
  with the *same date* in each affected product. The feature framing lives in the
  commit message and the READMEs, not in the folder name.
- **Growth = a new frame, never an overwrite.** New functionality or revised
  decisions go in a new dated folder alongside the old ones.
- The delta between two deliveries = `git diff` between two dated folders of the
  same product.
- One prototype file per product, named `<product>.dc.html` (the control bar
  switches Page / View / State inside it). Screens and states live in the control
  bar, not as separate files.
- `design-system/` is its own product line for cross-cutting component and
  theme/brand work (see the 2026-08-06 decision). The generated component-library
  bundle stays read-only; changes are proposed here, not by editing the bundle.

## References

- Error / validation / service-availability patterns: `error-states.md`
- Status and reference conventions: `DESIGN-FEEDBACK.md`
- `DELTA-2026086.md` — delta against the 2026-08-06 export _(retired vocabulary
  — its `Draft / Submitted / UnderReview / ChangesRequested / Rejected` names
  are the retired flat set; see `status-model.md` Mapping)_
- ADR-00004 (naming follows glossary), ADR-00027 (BFF / Keycloak auth),
  ADR-00028 (frontend stack)
