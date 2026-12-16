# Design feedback — Onboarding Associatieregister (export 2026-07-15)

Feedback from the implementation side on the Claude Design prototype in
[`2026-07-15-onboarding/`](2026-07-15-onboarding/). Decisions referenced:
ADR-00028 (frontend stack), ADR-00027 (BFF auth), ADR-00004 (naming follows
glossary).

> **Superseded in part.** The `2026086-Onboarding-Associatieregister/` export
> (2026-08-06) replaces the status vocabulary and the queue tabs of item 2, and
> gives the Users screen of item 4 a designed placeholder. See
> [`DELTA-2026086.md`](DELTA-2026086.md), which states per item which side wins.

## What this file is — read it before removing anything

**This is the register of deliberate dev-vs-design divergences.** Every numbered
item below is something the running product does that the export does not show,
recorded on purpose, with the COMP ticket or ADR that justifies it.

**A design-alignment pass must consult this file BEFORE removing anything it
does not recognise.** A screen element with no counterpart in the export is not
automatically drift: it may be an ADR- or ticket-backed decision, and deleting
it silently undoes work somebody agreed to. If it is listed here, do not remove
it without reversing the decision named in its entry.

Each item carries one **disposition**:

| Disposition | Meaning |
|-------------|---------|
| **keep — design should absorb it** | Shipped and correct. The next export should show it. |
| **keep for now — design owed** | Shipped because something was needed; a designed treatment is still owed and will replace it. |
| **drop once the design lands** | A stand-in or dev affordance. Remove it when the designed version arrives. |

**Ratified in COMP-815.** COMP-815 ratified **these 15, listed here** — items
5, 7, 8, 10, 11, 12, 13, 16, 18, 19, 20, 21, 22, 24, 25 — **as a class**: their
written disposition is the decision of record, and no further per-item ruling is
owed on them. **The list is the ratification, not the disposition.** More items
carry *keep — design should absorb it* today than COMP-815 ratified, because
later passes kept adding them; anyone who counts the disposition instead of
reading this list will over-count. An item not named above still owes whatever
ruling its own entry says it owes. COMP-815 also ruled the one
*drop* item it declined to drop: **item 26 (the Users coming-soon screen) is
held deliberately.** Removing the placeholder would leave the Users nav entry
pointing nowhere — exactly the defect COMP-426 built it to avoid — so it stays
until the designed Users screen replaces it.

An item marked **GAP** is *not* an exception: it is a genuine defect measured
against a rule design and dev both agreed, and it is owed a fix, not a defence.

**Item numbers are stable** — code comments cite them. Never renumber; new
items append at the end.

**The following path rule covers `_Where:_` lines only.** In a `_Where:_` line
a path starting `src/` is relative to `asr-participant-portal/src/main/webui/`, a bare
`*.md` names a sibling of this file in `asr-participant-portal/design/`, and every other
path (`keycloak-theme/`) is already root-relative — prefix the first two with
their directory to open them from the root.

**Three invariants of this file are checked mechanically**, by
`asr-participant-portal/src/main/webui/src/__tests__/designFeedback.spec.ts` in the
ordinary webui unit suite: item numbers are unique and contiguous; every `#N` /
`§N` / `item N` citation elsewhere in the repo resolves to an item that exists;
and every backticked path and code symbol in a `_Where:_` block still exists in
this checkout. **A `_Where:_` block may open with `[unlanded: COMP-N]`**, which
exempts its code symbols from that last check and says out loud that the block
describes code the named ticket has not yet merged here — the one honest way to
record a forward-looking `_Where:_` instead of a false one. Its paths are still
checked.

Paths in ordinary prose follow no single rule and are read in their own
context: the export links in the intro are relative to this file's own
directory, while the component-library section spells every path out
root-relative (`asr-participant-portal/src/main/webui/design-sync/…`), because the `npm`
script that writes those outputs runs from `asr-participant-portal/src/main/webui/` and a
bare `design-sync/dist/` would read as a sibling of this file. The one value
there that is not root-relative is the `/design-sync` plan's `localDir`, and its
own convention is stated where it appears.

Items **1–4** are the original *requests to design*, not divergences, and carry
no disposition.

## How we work with your exports

- Your export is the **visual and interaction spec**. We rebuild the screens in
  Vue 3 + PrimeVue; we never import the exported HTML directly. Each export is
  versioned in this `design/` directory as `YYYY-MM-DD-<topic>/`.
- We translate your visual language (colors, IBM Plex, radii, spacing) **once**
  into a PrimeVue theme preset. After the first screens stand, we push the real
  component library back into a Claude Design design-system project so you can
  compose future screens from the actual components.
- Admin portal ships **dark-only** for now, exactly as designed. If a light
  scheme is ever wanted, it comes from you, not from us improvising one.

## Changes needed in the design

1. **Login screen**: login will happen on a **Keycloak-hosted page** (security
   architecture, ADR-00027), not on an in-app email+password form. The Login
   screen should be (re)designed as the Keycloak login theme — same visual
   language, but it is a separate page we implement in `keycloak-theme/`, and
   Keycloak constrains its structure (username/password form, error states,
   optional IdP buttons).
2. **Status vocabulary**: the canonical request statuses are `Submitted`,
   `UnderReview`, `ChangesRequested`, `Approved`, `Rejected`.
   - "Declined" → **Rejected**.
   - **`ChangesRequested` is missing** from the design and needs a state chip +
     queue presence: it is the "sent back to the applicant, waiting for
     resubmit" state and a core part of the flow.
   - Tab semantics we will implement: *Open* = Submitted + UnderReview +
     ChangesRequested; *Needs review* = Submitted + UnderReview.
3. **"Reference #328049328"**: no such numeric reference exists in the system.
   We will show the request ID short form (first 8 hex chars of the UUID,
   monospace, e.g. `3c9f21ab`). If you want a friendlier business identifier on
   the row, the real one is the company's registry identifier (e.g. "KvK
   68750110").
4. **Participants and Users screens**: parked. There is no backing API for
   either yet (participant records are not yet created on approval; users live
   in Keycloak). We build Dashboard, Requests, Request details, New request and
   Bulk upload first. Keep the designs — they define the target.

## As-built adaptations since the 2026-07-15 export (2026-07-22)

Deviations from the prototype that emerged while building the public and
member-portal screens. Each is *what the design showed* → *what we shipped* →
*why*, so the next export can absorb (or overrule) them. Numbering continues
from "Changes needed" above.

5. **Landing and register are one page.** The prototype has a separate minimal
   landing (select country + Register + Log in) that leads into the two-column
   intake. As built, `/` and `/register/:country` render the *same* rich
   two-column register page — the standalone landing frame is gone. The country
   selector on that page reshapes the right-hand form and re-routes in place.
   There is no separate landing screen to maintain.
   _Where: `src/views/public/RegisterView.vue` (COMP-285/COMP-286). Disposition:
   **keep — design should absorb it**._
6. **~~Dev-only "Log in as admin" pill.~~ REMOVED — do not restore from this
   document.** This item used to describe a floating "Log in as admin · test
   only" pill and a localhost-gated language button row on the public page.
   **Both are gone**: COMP-669 (`f4f9bf1a`) made the public login entry
   role-aware and dropped the admin door, and COMP-667 (`e1034834`) put the real
   language selector in the public header on every surface. There is no
   admin-login affordance at all. `src/components/__tests__/PublicShell.spec.ts` and
   `src/views/public/__tests__/RegisterView.spec.ts` ("offers no localhost-only
   admin entry") lock that in. The design was always right here — both website
   logins land on `/my-requests`, and an in-product admin entry, if ever wanted,
   is a separate decision. Kept as item 6 only so the numbering stays stable.
   _Disposition: n/a — nothing to keep or drop._
7. **Terms & conditions are not in the anonymous intake.** The register form
   dropped the T&C / mandate block; terms now live in the authenticated wizard's
   "Complete your application" step (a checkbox gating Submit). Design the terms
   step in the wizard, not on the public register.
   _Where: `src/views/applicant/wizard/StepComplete.vue` (COMP-314). Disposition:
   **keep — design should absorb it** (the 2026-08-17 export already shows the
   terms step in the wizard)._
8. **Per-country identifier fields.** The register/edit identifier area is
   per-country: NL = KvK number, BE = Ondernemingsnummer (a one-field relabel),
   DE = register court + type (HRA…GsR select) + number as a **2×2** (the
   prototype collapsed DE to a single "Handelsregisternummer"). The three DE
   fields are needed to mint the EUID. The DE pairing is tentative and yours to
   refine. (See the three "Public register" cards.)
   _Where: `src/views/public/RegisterView.vue` + the per-country identifier
   fields (COMP-289). Disposition: **keep — design should absorb it**; the DE
   2×2 pairing is the part design is still owed a ruling on._
9. **Dev-only country tag in the edit wizard.** A compact NL/BE/DE flag pill sits
   *behind* the wizard step eyebrow ("Step 1 of 3  🇳🇱 NL"), so during demos it is
   obvious which country-specific editor you're in. A demo/dev affordance, not in
   the design — it currently ships; keep or drop as you like. (See "Country tag".)
   **Design ruling on record: "keep or drop as you like."**
   **DROPPED 2026-08-28 (COMP-818).** Acting on that ruling, the tag is gone:
   `src/components/CountryTag.vue`, its spec, its design-sync card
   `design-sync/country-tag.html` and the `<CountryTag>` in the wizard were all
   removed in one change, so the `country-tag` test id left the SPA and every
   locator side together. The item number stays — numbers here are load-bearing
   in code comments — but nothing is owed on it any more. Which national
   onboarding is being edited is still proven by the wizard's per-country
   fields, not by a pill.
   _Where: was `src/components/CountryTag.vue`, rendered behind the step
   eyebrow in `src/views/applicant/wizard/ApplicationWizardView.vue`
   (COMP-289, dropped COMP-818). Disposition: **dropped — nothing owed**._
10. **Multiple applications + free-jump step rail.** The prototype implies one
    application per applicant and a linear wizard. As built (product decision):
    the applicant can hold several applications (the "My applications" list), and
    the 3-step wizard's steps are freely navigable via a clickable step rail, not
    strictly linear. Design for a list of applications and a navigable step rail.
    _Where: `src/views/applicant/MyRequestsView.vue` (COMP-411) and the wizard's
    step rail, `src/views/applicant/wizard/ApplicationWizardView.vue` (COMP-410).
    Disposition: **keep — design should absorb it** (the 2026-08-17 export does)._
11. **Representative role & phone: DECIDED — STORE (COMP-525).** Previously shown
    but not stored: Wizard Step 1 rendered "Role" and "Phone number" per the
    design with a "(optional)" + "the register can't store this yet" tooltip, and
    each was dropped on submit. Every export since (including 2026086) keeps
    showing both fields on wizard step 1 AND the admin request detail, and
    DELTA-2026086 §6 lists them as a gap to close, not a design error — dropping
    them would contradict the export. Both scalars are now optional columns on
    `onboarding_request`, carried through create/edit on all three countries and
    surfaced on the admin Overview; the tooltip and "cannot store this yet" copy
    are gone from the wizard.
    **Design ruling on record: DECIDED — STORE.**
    _Where: `onboarding_request.representativeRole` / `representativePhone`,
    wizard step 1 and the admin Overview (COMP-525). Disposition: **keep —
    design should absorb it**; both fields are genuinely optional, not unstored
    (see what was `error-states.md` §2, now `bdi-core/portal-shared/design/DESIGN.md`
    § Form validation)._
12. **Registry identifier: read-only, editable only before submission.** The
    identifier is shown read-only as context; while the request is in `Created`
    or `InProgress` the applicant may change it via a dashed "change the register
    identifier" panel in national format (validated inline on blur, and
    duplicate-guarded server-side against other open requests); from `NeedsReview`
    onwards — and in `SentBack`, where the other fields *are* editable — it is
    frozen. The identifier needs a read-only state plus a pre-submission-only
    "change identifier" affordance. (Written against the retired `Draft` /
    `Submitted` vocabulary; the live names are `Created` / `InProgress` — see
    what was `status-model.md` Mapping, now `bdi-core/portal-shared/design/DESIGN.md`
    § Statuses.)
    **Design ruling on record: the change panel is design-requested.**
    _Where: the identifier panel in wizard step 1, guarded server-side by
    `OnboardingTransitionsImpl.applyIdentifierEdit`. Disposition: **keep —
    design should absorb it**._
13. **German verification drops eHerkenning.** The verification step offers two
    paths (eHerkenning + document upload) for NL/BE; Germany has no eHerkenning,
    so the DE step shows **document upload only** and collapses to a single
    column. Design the DE verification as upload-only. (See "Wizard verification
    step".)
    _Where: `src/views/applicant/wizard/StepVerification.vue` (COMP-261/COMP-262).
    Disposition: **keep — design should absorb it**._
14. **Verification is informational; step-up has three return states.** The
    "N of 3 steps" meter and verification never gate Submit (informational only —
    the meter shouldn't read as a hard gate). On return from an eHerkenning
    step-up the step renders one of three banners — identity verified (matched) /
    could-not-match (mismatch) / not-completed (abandoned, with retry).
    _Where: `src/views/applicant/wizard/StepVerification.vue` (COMP-329).
    Disposition: **keep — design should absorb it** — the could-not-match
    banner's red/rejected tone is confirmed correct (it reflects a failed
    attempt, not a Submit block); no design change needed. Ruled 2026-09-08
    (COMP-819)._
    **The meter clause is superseded (COMP-1110).** The design did not absorb
    the "N of 3 steps" meter: the 2026-09-08 participant-portal delivery draws a
    numbered step rail and an applications row of organisation, status,
    reference and date, and no completed-step count anywhere. The meter is
    removed from the wizard and the application card; see the dated decision in
    what was `CONVENTIONS.md`, now `asr-participant-portal/design/DESIGN.md`
    § Application wizard. **The rest of this item stands**: verification still
    never gates Submit, and the three step-up return banners are unchanged.
15. **Flagged/expired document "Replace" on the status page.** When a review
    flags or expires a document, the applicant status page lists it in an amber
    row with a "Replace" action.
    _Where: `src/views/applicant/MyRequestDetailsView.vue` (COMP-528).
    Disposition: **keep — design should absorb it** — the amber `DocumentRow`
    treatment is confirmed designed, unchanged since the 2026-08-17 export.
    Related wizard-resume gap found on review (the flagged slot wasn't
    distinguished from a normal upload when the applicant reopens Step 2 after
    "Sent back") was designed and shipped in the 2026-09-08 participant-portal
    drop: an amber "Needs replacing" tag + border on the affected slot only.
    Same drop also corrects the upload-slot hint copy, which incorrectly listed
    JPG/PNG as accepted — evidence uploads remain PDF-only (COMP-930). Ruled
    2026-09-08 (COMP-819)._
16. **Activation / set-password is a Keycloak page too.** Like Login (item 1),
    the account-activation set-password screen is a Keycloak-hosted page in
    `keycloak-theme/` ("Activate your account" heading + lead, new/confirm
    password, submit), same visual language, Keycloak-constrained structure. We
    render invalid fields as a soft **red outline**, not PatternFly's default red
    fill.
    _Where: `keycloak-theme/` (ADR-00027). Disposition: **keep — design should
    absorb it**; the 2026-08-17 Auth delivery does._

## Further divergences inventoried 2026-08-25 (COMP-728)

Everything the running product shows that the export does not, found by walking
the built screens against the 2026-08-17 / 2026-08-20 deliveries. Numbering
continues; items 1–16 keep their numbers.

17. **Admin Settings screen (Terms & conditions).** No Settings screen exists in
    any export. As built there is an admin **Settings** page whose only tab
    today uploads and versions the participant-facing terms & conditions PDF per
    locale, and lists the published versions.
    _Where: `src/views/admin/SettingsView.vue` +
    `src/views/admin/TermsAndConditionsTab.vue` (COMP-527, COMP-531).
    Disposition: **keep for now — design owed** — the capability is real and
    backed; its visual treatment is a stand-in._
18. **Request details — Notes tab.** Free-text admin notes on a request,
    separate from the decision note: a note never changes status, and every
    admin sees every note, not only its author. The export's Request details has
    no Notes tab.
    _Where: `src/views/admin/NotesTab.vue` (COMP-423). Disposition: **keep —
    design should absorb it**._
19. **Queue row menu and selection pruning.** The queue offers per-row Flag /
    Send back / Archive / Delete behind a row menu, which the 2026-07-15 export
    does not show. Checkbox row selection drives the bulk **Send reminder / Archive /
    Delete** toolbar, which the 2026-09-21 drop draws as a floating dark pill.
    Selection is pruned to the visible rows on every tab, filter or search
    change, so a bulk action can never reach a row the admin can no longer see.
    _Where: `src/views/admin/RequestsListView.vue` (COMP-415, COMP-417,
    COMP-494, COMP-495, COMP-515). Disposition: **keep — design should absorb
    it**._
20. **Status guide panel on the queue.** A dialog listing every status and every
    marker with its meaning, opened from the queue. It deliberately **corrects**
    the M1 prototype's own guide panel, which omitted `SENT BACK`, `Cancelled`
    and `ARCHIVED` and defined `WAITING` as a catch-all; per DELTA-2026086 §2/§7
    every status is listed and `WAITING` names only the milestone-2 signatory
    wait.
    _Where: `src/components/StatusGuidePanel.vue` (COMP-416, COMP-489, COMP-492,
    COMP-511). Disposition: **keep — design should absorb it**, and the
    prototype's own guide panel should be corrected to match._
21. **Overdue is a backend setting, not a fixed 7 days.** The prototype hard-codes
    "7 days or more". The build reads a **per-status** threshold fetched from the
    backend, with 7 days only as the fallback default, so the Overdue marker can
    differ per status and per environment.
    _Where: `src/stores/settings.ts` `overdueThresholdDaysFor`,
    `src/components/RequestMarkers.vue` (COMP-580; settled 2026-08-25 in what was
    `CONVENTIONS.md`, now `bdi-core/portal-shared/design/DESIGN.md` § Markers).
    Disposition: **keep — design should absorb it**: treat any number in a
    prototype as illustrative._
22. **Decision stoplight + evidence popup on Request details.** Each acceptance
    decision renders a green/amber/red light taken straight from the backend's
    `suggestedRollup` — never recomputed in the screen — and clicking it opens a
    popup listing that decision's own evidence. Nothing renders when the backend
    offers no suggestion. Not in any export.
    _Where: `src/components/DecisionLight.vue`, `src/components/CheckOutcomeIcon.vue`
    (COMP-656, COMP-419). Disposition: **keep — design should absorb it**._
23. **Document preview modal.** Preview-without-download for an uploaded
    document, reachable from both the wizard's upload step and the applicant
    status page: PDFs render inline, any other content type degrades to a
    download-only panel.
    _Where: `src/components/DocumentPreviewModal.vue` (COMP-428, COMP-511, and
    DELTA-2026086 §8). Disposition: **keep — design should absorb it** — the
    modal shipped in the 2026-09-08 participant-portal drop. Evidence uploads
    are contractually PDF-only (COMP-930), so the download-only/non-PDF degrade
    path has no live case to design for. Ruled 2026-09-08 (COMP-819)._
24. **Queue load-error state.** When the shared onboarding queue cannot be
    fetched, every screen reading it shows the same explanatory block instead of
    a silently empty list. This is the queue-level instance of what was
    `error-states.md` §1 level A, which the export covers only as a full
    **Service unavailable** page.
    _Where: `src/components/QueueLoadError.vue` (COMP-239; see what was
    `error-states.md` §1, now `bdi-core/portal-shared/design/DESIGN.md`
    § Service availability). Disposition: **keep — design should absorb it**._
25. **No-access / forbidden screen for the admin area.** A signed-in user
    without the admin role was routed to a dedicated forbidden screen rather
    than a blank page or a redirect loop. The admin portal now signs in against
    its own realm, where every account is an administrator, so there is no one
    left to shut out: a person without the role has no account to sign in with,
    and the realm's login refuses them. The screen and its guard went with the
    split. The item number stays — numbers here are load-bearing in code
    comments — but nothing is owed on it any more.
    _Where: was `src/views/admin/ForbiddenView.vue` + the admin router guard
    (COMP-238, ADR-00027; dropped COMP-951, ADR-00033). Disposition: **dropped
    — nothing owed**._
26. **Users screen is a coming-soon placeholder.** Item 4 parked Participants and
    Users; the Users nav entry nonetheless resolves to a real "coming soon"
    screen rather than a dead link, because a nav entry that goes nowhere reads
    as a bug.
    _Where: `src/views/admin/UsersView.vue` (COMP-426). Disposition: **drop once
    the design lands** — it is a stand-in for the designed Users screen._
27. **Participant status chip uses an invented placeholder palette.** The
    `Participant.Status` chip (Active / Suspended) is deliberately a separate
    component from the onboarding `StatusChip`, because the two vocabularies are
    different lifecycles. Keeping it one component is what makes a repaint one
    file.
    _Where: `src/components/ParticipantStatusChip.vue`, `src/lib/participantStatusTone.ts`, `bdi-core/portal-shared/src/theme/tokens.css`
    (COMP-128). Disposition: **keep — design should absorb it** — the palette
    now uses real status tokens (Active on `--color-status-approved`,
    Suspended on `--color-status-review`, both defined in `tokens.css` and
    consumed via the `bg-status-approved-soft`/`text-status-approved` and
    `bg-status-review-soft`/`text-status-review` Tailwind utilities in
    `participantStatusTone.ts`, which the chip reads); no placeholder remains. Ruled 2026-09-08 (COMP-819)._
28. **Language selector lives in the public header.** The public surface carries
    a real EN/NL/DE selector in its header (see the correction in item 6).
    _Where: `src/components/PublicShell.vue`, `src/components/LocaleSelector.vue`
    (COMP-667). Disposition: **keep — design should absorb it** — a designed
    header control shipped (globe icon + language code + chevron, pill-bounded,
    top-right beside the brand mark). Ruled 2026-09-08 (COMP-819)._

## Genuine gaps — defects, not exceptions

Measured against rules design and dev both agreed. These are owed a fix; do not
read them as divergences to preserve.

29. **GAP — Submit stays unreachable on wizard Step 3 instead of
    reachable-and-explaining.** What was `error-states.md` §2 and the
    2026-08-20 decision in what was `CONVENTIONS.md` both say **never silently
    block Submit** (now `bdi-core/portal-shared/design/DESIGN.md` § Form validation):
    keep the action reachable and, on activation, say what is missing.
    Step 3's Submit button is bound to
    `:disabled="saving || !!legalNameError || (termsRequired && !termsAccepted)"`.
    Each blocking condition IS named somewhere on the step: a too-long legal
    name shows its own message under the field
    (`data-testid="error-summary-legal-name"`), and an unaccepted terms document
    shows "You have not yet accepted the terms & conditions." in the terms-status
    panel, beside a **Review & accept** action. The gap is what the rule actually
    asks for: the action stays **unreachable** rather than reachable-and-
    explaining. Nothing ties either message to the button — no error styling on
    the button, no `aria-describedby`, no focus move to the missing control — so
    an applicant who has scrolled past the terms panel still meets a dead button
    with no reason next to it, and a screen reader gets no announcement at all.
    _Where: `src/views/applicant/wizard/StepComplete.vue`, the Submit button and
    the `terms-status` panel above it. Not an exception — a defect, and it is
    already ticketed as **COMP-791**: that ticket quotes the binding at
    `StepComplete.vue:301` verbatim, scopes dropping the completeness
    conditions from it, and consumes the marker primitives COMP-790 left
    behind. Do not file a duplicate._

## Further divergences inventoried 2026-08-27 (COMP-817, COMP-799, COMP-802)

Everything the running product shows that the export does not, found in a second
pass over the same screens and over the participant-portal drops. These are
divergences to preserve — not defects, and not part of the gap section above:
every item here carries a *keep* disposition, and two of them (34, 35) are
COMP-795 rulings in which **the design yields** — still a divergence to
preserve, not a fix owed by dev. Three tickets contributed: **COMP-817** items
30–33, **COMP-799** items 34–35 (ruling COMP-795), **COMP-802** items 36–38.
Numbering continues; items 1–29 keep their numbers.

30. **Sign-out control in the nav account footer.** The single side nav's
    account footer carries a sign-out affordance — a small icon button linking
    to the BFF's `/logout` — beside the user's name and initials. The export
    draws no such control anywhere. **This is an ADR-00027 requirement, not a
    dev flourish: RP-initiated logout has to be reachable, so it cannot be
    dropped without reversing ADR-00027.** A pass that normalises the footer
    back to the export removes the only way a signed-in person can end their
    session. **Paired with item 38, not duplicated by it:** this entry is why
    the control cannot be dropped; item 38 records what the participant-portal
    drops draw in its place and what design is owed.
    _Where: `src/components/AccountMenu.vue`, the account popover the topbar
    avatar opens (COMP-1023) — the `/logout` anchor carrying
    `data-testid="nav-logout"` (ADR-00027, COMP-238).
    Disposition: **keep — design should absorb it** — the design owes a drawn
    sign-out control; the capability itself is not negotiable._
31. **The Identifiers card is the one control that verifies an identifier.**
    On the request-details screen every Pending identifier carries its own
    Verify / Reject action. It calls the admin identifier verify/reject
    endpoints and moves that identifier's `validationStatus` along
    `AttributeLifecycle`'s only manual edges, `(Pending, verify) -> Verified`
    and `(Pending, reject) -> Rejected`; both are final, so the action is gone
    once the identifier leaves Pending. The Decision panel's Yes/No is a
    different control: every decision row is answered alike, the answer is
    stored as an Onboarding Decision Attribute and stays revisable, and it
    never touches an identifier (item 50 covers that answer and its override).
    **The hazard is folding the card away.** It is the only GUI path that moves
    an identifier out of Pending before approval: an evidence verdict changes
    only the evidence, and Approve promotes the remaining Pending identifiers
    to Verified only after the approval gate has passed (TDR-CORE-0071). The
    per-scheme identifier checks read that status (TDR-MARKETPLACE-0056), and what breaks
    without the card depends on the intake country's evaluator. In
    `CtnDeOnboardingEvaluator`, `identifier.euid.verified` is `BLOCKS` on the
    accept axis and above the evaluator's `ADVISORY` override ceiling, so a
    German request becomes unapprovable. `CtnBeOnboardingEvaluator` sets
    `identifier.kbo.verified` to `ADVISORY`, and `CtnNlOnboardingEvaluator`
    declares no primary identifier-verified check, so Belgian and Dutch
    requests are unaffected. A pass that merges the card into the Decision
    panel's uniform rows, or drops it, therefore silently removes German
    approvability.
    _Where: since COMP-1974 there is no Identifiers card (it and its
    runIdentifierAction were removed): the same verify and reject are the
    Accept / Reject of the German EUID check in step 1 of the review, still the
    one GUI path that moves the identifier out of Pending —
    `src/views/admin/ReviewSteps.vue` (`IDENTIFIER_CHECK_ID`, answered through
    `verifyIdentifier` / `rejectIdentifier`) (COMP-420; per-scheme checks
    TDR-MARKETPLACE-0056; decision answers ADR-00032, COMP-1235, COMP-1237). Disposition:
    **keep — design should absorb it** — and the design should draw the
    identifier's Verify / Reject as the one action that commits, distinct from
    the decision answers._
32. **Per-evidence-item Approve / Reject / Expire on the Documents tab, plus
    the eHerkenning control-evidence summary.** Each uploaded evidence row
    offers the admin verdicts legal from that row's own status, behind the
    row's kebab: `Pending -> approve/reject`, `Approved -> expire`, with
    `Rejected` and `Expired` terminal. The enabled set is read from one shared
    table mirroring the backend's `EvidenceLifecycle` edges, so a disabled
    affordance here can never contradict a live one there. **The backend owns
    the edge and its 409 boundary**: a verdict the lifecycle does not allow is
    refused with `409 Conflict`, so the greyed-out affordance is a courtesy and
    not the guard. Above the document
    list sits a control-evidence summary block with three states — matched /
    flagged / not yet verified — derived from the eHerkenning evidence
    details. **This entry owns the edge table** — item 35 cites it rather than
    restating it, so a backend edge change has exactly one place to land here.
    **SUPERSEDED 2026-11-11 (COMP-1974, PR 1083), a design ruling owed.** The
    request-details redesign replaced the control-evidence summary and the
    per-card Approve / Reject with the review steps: a verdict on a document is
    answered on the check it backs, and a document card offers only Expire.
    The *keep — design should absorb it* disposition below is superseded by
    that redesign; the designer is owed the ruling that confirms it. The edge
    table this entry owns still holds, and item 35 still cites it.
    _Where: since COMP-1974 the Documents tab is the review's Documents
    column, and the control-evidence summary is gone: a document card offers
    only Expire, `src/views/admin/RequestDetailsView.vue` (`cardVerdicts`,
    written through `runEvidenceVerdict`); Approve / Reject on the terms and
    conditions signature are its check's Accept / Reject in the review steps,
    and a matched eHerkenning reads as confirmed on the signatory check,
    `src/views/admin/ReviewSteps.vue` (`SIGNATURE_CHECK_ID`,
    `recordEvidenceVerdict`, `eHerkenning`) — plus
    `src/lib/evidenceVocabulary.ts` (`LEGAL_EVIDENCE_VERDICTS`) (COMP-524;
    kebab placement COMP-720; see `DELTA-2026086.md` §9 for the
    persisted-verdict decision and how this relates to COMP-419's Yes/No
    criteria list). Disposition: **keep — design should absorb it**._
    **Source update 2026-11-17 (COMP-1974):** the PO-approved review treats
    recorded terms acceptance as signed, rather than asking for a separate
    signature verdict. `SIGNATURE_CHECK_ID` now lives in
    `src/lib/reviewSteps.ts`; the check is hidden there. Document expiry and
    the existing edge table still apply. The manual identity assessment is
    separate from signing authority.
33. **Participant "My systems" screen and the system detail screen.** A
    "My systems" screen lists the organisation's linked endpoints and M2M
    clients with a count; a row opens a full system detail screen with
    rename, suspend/unsuspend, archive, creation and archival dates, and the
    system's own audit trail. Neither appears in the export, which shows no
    participant self-service surface at all.
    _Where: `src/views/participant/ParticipantSystemsView.vue`
    (`data-testid="participant-panel-systems"`), routed as `participant-systems`
    at `/participant/systems/:participantId?` (COMP-956 relocated this off
    ParticipantProfileView.vue's tab set onto its own route), and
    `src/views/participant/SystemDetailView.vue`, routed as `system-detail` at
    `/participant/systems/detail/:systemId` (COMP-39; dates COMP-576; suspended
    state COMP-578). Disposition: **keep — design should absorb it**._

34. **The prototype's per-evidence "Accepted" yields to the code's
    "Approved".** The admin prototype labels an evidence row's positive
    verdict *Accepted* — **exactly one** site in the 2026-08-20 admin-portal
    drop, the evidence row's own verdict expression
    (`verdict: eff==='ok' ? 'Accepted' : eff==='fail' ? 'Rejected' : 'To
    review'`, the same row that carries `acceptGo: 'evid:'+id+':ok'`). The
    substring `Accepted` occurs 12 times in that drop, but 6 are the state
    field `termsAccepted`, 4 the local `dashAccepted`, and 1 an unrelated
    participant-status sentence ("Accepted — the organisation is now a
    participant in the register"); those are identifiers and a different
    concept, not labels for this verdict. The divergence is therefore **scoped
    to the evidence row**: the same drop already writes *Approved* for the
    request-level status (14 capitalised occurrences). The register calls the
    evidence verdict **Approved**, and that is the label that stays.
    **Ruling (COMP-795): the design yields.** The evidence is that the code's
    word is not a choice made in the frontend — it is the wire contract,
    derived from the backend enum, so renaming it in the UI would put the
    screen at odds with the payload it renders and with the backend lifecycle
    that enforces it. `bdi-core/portal-shared/openapi/openapi.json`
    declares the evidence status enum (`EvidenceStatus`) as
    `Pending | Approved | Rejected | Expired`, and
    `evidenceVocabulary.ts` keys its class maps and its legal-transition table
    off exactly those four values. Note also that *Approved* is the
    **evidence-row** vocabulary, deliberately distinct from the
    **attribute** vocabulary `Pending | Verified | Rejected` — a comment on
    `ATTRIBUTE_STATUS_CHIP` records that its key type "cannot be written with
    Approved/Expired", which is what stops the two being confused. Renaming
    either one collapses that distinction.
    _Where: `bdi-core/portal-shared/openapi/openapi.json` (`EvidenceStatus`) and
    `src/lib/evidenceVocabulary.ts` — `EVIDENCE_STATUS_TEXT`,
    `EVIDENCE_STATUS_CHIP`, `LEGAL_EVIDENCE_VERDICTS`, `ATTRIBUTE_STATUS_CHIP`
    (COMP-795, built by COMP-524). Disposition: **keep — design should absorb
    it** — the next drop should say *Approved* on the evidence row._
35. **The design has no Expired state; the register keeps it.** *Expire*
    appears **0 times** in the 2026-08-20 admin-portal drop, while the
    register treats it as a first-class lifecycle edge — **item 32 holds the
    edge table and the `EvidenceLifecycle` provenance; this entry does not
    restate them**, so a backend edge change is edited in one place.
    **Ruling (COMP-795): Expire is kept, and the design must absorb it.** The
    evidence is that the state is reachable on the backend regardless of what
    the drop draws — `Expired` is one of the four values of the evidence
    status enum, so a screen without it cannot render a row it will be handed.
    **What the design must add, concretely:** (1) an **Expired status chip**,
    a fourth chip family beside Approved / Pending / Rejected — the register
    currently paints it with the sent-back token pair
    (`bg-status-sentback-soft text-status-sentback`) as a stand-in, and a
    designed colour is owed; and (2) **Expire as a verdict item in the
    document row's kebab menu** — the same kebab COMP-720 introduced for
    View / Download and the verdicts — shown only for a row whose status is
    `Approved`, since no other status has that edge.
    _Where: `src/lib/evidenceVocabulary.ts` (`EvidenceVerdict`,
    `LEGAL_EVIDENCE_VERDICTS`, `EVIDENCE_STATUS_CHIP`) and
    `src/views/admin/RequestDetailsView.vue` (`runEvidenceVerdict`, the
    document row kebab) (COMP-795; built by COMP-524, kebab COMP-720).
    Disposition: **keep — design should absorb it** — specifically the chip and
    the kebab placement named above._

36. **Retired: the signed-in frame follows the 2026-09-21 drop's topbar and
    participant sidebar.** The item number is permanent and the entry is
    retired in place: it no longer records a divergence.
    The 2026-08-17 and 2026-08-20 participant-portal prototypes framed the
    authenticated applicant space with a 60px top header (brand mark, EN/NL/DE
    language control, avatar) and no navigation. The 2026-09-21 drop draws a
    topbar (brand, active-organisation chip, Requests icon, avatar) plus a
    sidebar that only a participant gets (Overview / My organisation / My
    systems), and the product now renders that frame.
    *What dev does:* `AppShell.vue` is the topbar, the optional sidebar and the
    routed screen. A caller who holds an accepted organisation gets the sidebar.
    A caller who holds none gets the topbar only, and no sidebar element is
    rendered. The Requests icon links to the requests list for every caller and
    carries a dot exactly while a request awaits the applicant's answer, meaning
    a request that is sent back or created and not yet confirmed. The
    `applicant-shell` and `participant-shell` test ids stay on the root.
    _Where: `src/components/AppShell.vue`, `src/components/AppTopbar.vue`,
    `src/components/ParticipantSidebar.vue` and
    `src/composables/useNavEntries.ts` (`buildNavEntries`); drop
    `asr-participant-portal/design/participant-portal/2026-09-21/participant-portal.dc.html`
    (COMP-1333). Disposition: **retired — the drop now shows it**._
37. **One rail, geometry shared by every signed-in audience; its tone is
    admin-vs-rest.** Recorded here so the next drop does not re-derive the
    applicant chrome by copying the admin prototype and guessing.
    *What dev did, in two steps.* COMP-669 collapsed the old per-audience
    shells into exactly **one** 216px rail, painted `bg-sidebar` dark for
    admin, applicant and participant alike — that is the state this entry was
    first written against, and it is still the state on any branch predating
    the COMP-801 merge. **COMP-801 then toned that one rail by audience:**
    `AppNav.vue` derives `railClass` from `auth.isAssociationAdmin` — the
    register admin keeps the dark rail of the design export, every other
    audience gets a **white rail** with a `border-line` edge, `text-ink-secondary`
    entries and an `bg-accent-soft text-accent` active row, and the brand mark,
    account footer and locale selector follow the same tone. Geometry and the
    entry set stayed shared; only colour moved. So the sentence "there is no
    white rail in the product" was true when written and is **false** once
    COMP-801 lands — reconciled here rather than left to be discovered.
    **What that does to the token names:** the shared block labelled *"sidebar
    zone (dark, AdminNav)"* and the design-sync swatch card *"Sidebar zone
    (dark)"* are **correct again** — after COMP-801 the dark surface really is
    the admin signature. Read them as admin-signature tokens, not as
    audience-neutral chrome; the light zone tokens (`canvas`, `surface`, `ink`)
    still cover the content area, and the non-admin rail is plain white plus a
    line, not a second token family.
    *What the design should change:* draw the signed-in chrome **once**, saying
    per audience which surfaces are dark, so a future audience is not given a
    colour by accident. **Whether the chrome should be audience-scoped at all
    is design's call and is not settled here** — dev improvised the non-admin
    white rail against the standing rule in *How we work with your exports*
    (a colour scheme comes from design). That open question has its own tracker
    home: **COMP-875**. Do not re-litigate it inside this entry.
    **Amended (COMP-1333): the rail this entry describes is replaced.** The
    signed-in frame is a topbar plus a participant-only sidebar (item 36), both
    painted white. The dark surface remains the admin signature and this entry's
    token reading stands.
    _Where: [unlanded: COMP-801] — the three names below are the post-COMP-801
    shape and do not exist on a ref predating that merge.
    was `src/components/AppNav.vue` (`railClass`, `activeRowClass`,
    `idleRowClass`; COMP-1333 deletes that file, so COMP-801 lands against the
    topbar and sidebar instead), `bdi-core/portal-shared/src/theme/tokens.css` (the `--color-sidebar*` block) and
    `asr-participant-portal/src/main/webui/design-sync/colors.html` (the "Sidebar zone (dark)" card)
    (COMP-669, then COMP-801; open question COMP-875). Disposition: **keep —
    design should absorb it**._
38. **A dedicated sign-out control sits beside the avatar; the design's avatar
    is inert.** In both participant-portal drops the header is a brand mark, an
    EN/NL/DE `<select>` and a bare `<span title="{{ person }}">` — a 28px accent
    circle showing initials, with a tooltip and no interactivity. **Scope of the
    claim:** what these drops draw carries no sign-out control. They do **not**
    show that the design has none: their header pulls its pieces from a shared
    module by reference (`x-import component-from-global-scope=
    "BDIAssociationRegisterDesignSystem_969c0f.…"`), and that module's source is
    not in the bundle, so it cannot be searched from here. The drops' own token
    block in fact reserves one — `--radius-icon:8px; /* small icon wells,
    sign-out target */` — which is design-side evidence that a sign-out target
    is anticipated, not noise. Anything stronger than "these drops draw none"
    needs the design-system module itself, which this repo does not hold — so
    that question has its own tracker home, **COMP-883**, and is not settled
    here. Until it is answered this entry's claim stays scoped to the drops.
    *What dev did:* ADR-00027 requires RP-initiated logout to be reachable, so
    the nav account footer carries an explicit sign-out **icon button**
    (`data-testid="nav-logout"`, `href="/logout"`) next to the avatar; the
    avatar circle itself stays decorative and `aria-hidden`, with the
    accessible name on the button. Making the avatar the control was
    considered and not done: an unlabelled circle is not a discoverable way to
    end a session, and a screen reader would announce nothing.
    *What the design should change:* draw a sign-out control as an interactive
    element in its own right — either the icon button dev built, or an avatar
    turned into a real menu whose first item is Sign out. Either way it must
    carry a visible or accessible label.
    **Resolved:** the design system does define one — `AccountMenu`, a shared
    component (`BDIAssociationRegisterDesignSystem_969c0f.AccountMenu`) wired
    with an identity header, a data-driven sections region, and a fixed
    Log out footer (`on-sign-out`). It replaces the dev-authored `nav-logout`
    icon button and lands in the 2026-09-08 participant-portal drop, wired in
    the header's user-menu trigger (COMP-883). Closes on merge of that drop.
    **Not a duplicate of item 30, and neither is deleted.** The two record
    different facts about the same control, and the split is deliberate:
    **item 30 is the dev side** — the control exists and ADR-00027 makes it
    non-negotiable, so a design-alignment pass may not remove it. **This entry
    is the design side** — what the participant-portal drops draw instead, and
    what design is therefore owed. Item 30 is the reason it cannot be dropped;
    item 38 is the reason the next drop has to draw it.
    _Where: `src/components/AppTopbar.vue`, the account trigger (the decorative
    avatar span that opens the sign-out popover); drops
    `asr-participant-portal/design/participant-portal/2026-08-17/participant-portal.dc.html` and
    `asr-participant-portal/design/participant-portal/2026-08-20/participant-portal.dc.html`
    (ADR-00027, COMP-238). Disposition: **keep — design should absorb it**._

## Further divergences inventoried 2026-08-28 (COMP-811)

Both entries answer the German register-court field in the public register
prototype. Decided by COMP-807. **Drop attribution, confirmed:** the court
sample and the court `Select` are in both public deliveries (2026-08-17 and
2026-08-20); 2026-08-20 is the current one and is what these entries measure
against.

**Heading attribution, confirmed:** items 39 and 40 are the two entries COMP-811
asks for — its summary is "DESIGN-FEEDBACK: the court sample's codes are
invented, and 116 options needs a filter", and its Entry 1 / Entry 2 are these
two — so the `(COMP-811)` in the heading is the originating ticket, not a guess.

39. **The prototype's court sample is not data — 7 of its 8 codes are
    invented.** Recorded so no later pass copies a code out of the prototype
    believing it is a register value.
    The prototype's `COURTS` array holds 8 entries. Charlottenburg's `F1103R`
    is **real** and matches our table exactly; the other seven are that same
    code with a mnemonic last letter substituted — `F1103V` (Hamburg),
    `F1103M` (München), `F1103F` (Frankfurt am Main), `F1103K` (Köln),
    `F1103D` (Düsseldorf), `F1103U` (Duisburg), `F1103S` (Stuttgart). None of
    those seven is a register value. The real codes for exactly those courts
    are Hamburg `K1101R`, München `D2601V`, Köln `R3306`, Düsseldorf `R1101`,
    Duisburg `R1202`, Stuttgart `B8534`, Frankfurt am Main `M1201` — so the
    suffix letter is not derivable from another court's code, which is what the
    substituted sample implies.
    *What dev did:* ships all **116** courts from the XUnternehmen
    `Registergerichte` codelist (version 18, KoSIT XRepository, resolved
    2026-06-22), held on the backend as the `bris-court-codes.csv` resource
    behind `BrisCourtCodes` and enforced on intake by
    `@ResolvableRegisterCourt`, so a court the table does not know is rejected
    rather than stored.
    *What the design should change:* mark the array as placeholder, or drop the
    `code` column from the prototype entirely — a fabricated identifier that
    looks real is worse than an obvious stub, because it invites exactly the
    copy this entry exists to prevent.
    _Where: prototype `asr-participant-portal/design/public/2026-08-20/public.dc.html`
    (drop 2026-08-20; the same array is in the 2026-08-17 drop
    `asr-participant-portal/design/public/2026-08-17/public.dc.html`); dev side
    `asr-service/src/main/java/nl/ctn/asr/onboarding/BrisCourtCodes.java` and
    `asr-service/src/main/resources/nl/ctn/asr/onboarding/bris-court-codes.csv`
    (COMP-457, COMP-807). Disposition: **keep — design should absorb it**._
40. **116 options needs a filter the design does not draw.** The prototype
    draws a plain `Select` whose first option is "Select a court" and whose
    remaining options come from the 8-entry sample. At 8 entries a plain select
    is fine; at the real 116 it is not — an unfiltered 116-row native list is
    not a usable way to find one court.
    *What dev did:* the option label form the prototype uses — the prefixed
    **`Amtsgericht München`**, not the bare location — is adopted as
    delivered: the intake descriptor's court options carry it as their
    label (`Amtsgericht München`) over a bare-location value (`München`).
    The admin court select's `newRequest.fields.registerCourtPlaceholder`
    is a prompt to choose (`"— Registergericht wählen —"`, in the type select's pattern), never a court name — a
    court name in an empty select reads as a court already chosen.
    There is no `public.register.fields.registerCourtPlaceholder` key, and the
    public register's DE `registerCourt` field shows **no placeholder at all**:
    `RegisterView.vue` emits a placeholder `<option>` only inside its
    `v-if="idField.options"` branch, and the `DE.idFields` `registerCourt`
    entry carries no `options`, so the field falls through to the bare
    `<input>`. The 116-court list is the backend table above; dev's committed
    direction for presenting it is a **filterable** select over that table, not
    a plain one. **As-built vs agreed target — read this before treating the entry as
    delivered.** *As-built on this branch:* the DE `registerCourt` field is a
    plain free-text `<input>` — `DE.idFields`' `registerCourt` entry carries no
    `options`, there is no courts endpoint in `openapi.json` or in any Java
    under `asr-service` / `asr-frontend`, and the 116-court table is
    server-side validation data only. *Agreed but unbuilt here:* everything
    about serving those 116 as selectable options, and the filter over them.
    **COMP-809 has since built the option-serving half** — a provider declares
    its intake fields' fixed options and the descriptor serves the German
    courts — but on `integration/COMP-808-809`, a different unmerged branch, so
    it is not visible from here. Reconcile this entry when those branches meet;
    the **filter affordance itself is still owed by design** either way.
    *What the design should change:* draw the search affordance on this field
    (a filter input inside the option list, or a typeahead), and show the
    option label in the prefixed form. Both sides must use the same prefixed
    form: the table keys on the bare location (`Hamburg`), so a value carrying
    the `Amtsgericht ` prefix has to be normalised before lookup — a
    prefixed label with a bare-location key is a mismatch waiting to happen and
    the design's label form is what fixes it, once, in one place.
    _Where: prototype `asr-participant-portal/design/public/2026-08-20/public.dc.html`
    (the court `Select` and its "Select a court" placeholder option; the same
    select is in the 2026-08-17 drop, and 2026-08-20 is the current public
    delivery — both were confirmed to carry it); dev side
    `bdi-core/portal-shared/src/lib/registrationCountries.ts` (`DE.idFields`)
    and `bdi-core/portal-shared/src/i18n/locales/*.json`
    (`newRequest.fields.registerCourtPlaceholder`, admin-side only) (COMP-807). Disposition: **keep for now —
    design owed**._

## Further divergences inventoried 2026-08-28 (COMP-814)

Both entries answer the bulk-import (spreadsheet) step of the admin New request
screen.

41. **Bulk-import results are post-submit; there is no pre-submit check step.**
    Most of the design is **adopted**, and this entry is about the sequence
    only.
    *What the prototype draws:* validation happens on pick. Choosing a file
    produces `bulkTotalText: '8 rows found'` beside a "checked just now"
    timestamp, and with `bulkAllValid` true, "All 8 rows passed validation and
    are ready to submit." Submit then only submits an already-checked file.
    *What dev did:* dev does not build the check step. The sequence is **pick a
    file → Submit → results**: the sheet is parsed and validated server-side by
    the submitting call, and the created list, the warnings and the row-error
    list all arrive as that call's answer. There is deliberately no client-side
    re-parse, so there is one validator to keep in sync with the column
    contract rather than two.
    *Why — cost, not the architecture rule:* a pre-persistence dry-run cannot
    produce the whole report. Exactly **one** thing that fails a row is
    inseparable from persisting: Keycloak account provisioning, which happens
    in `provisionAll` after the rows are written. Everything that *rejects* a
    row is already pre-persist — per-column Bean Validation and the
    no-active-participant rule both live in `rejectInvalidRows`, which runs
    **before** any persist and writes nothing, so both could honestly be lifted
    into a dry run. The COMP-15 duplicate-open-request guard is a third case
    and is **not** a rejection at all: inside `buildAndPersist` it only sets a
    `warning` string, returned through `OnboardingReqResp.forConfirmation`, and
    the row is persisted either way. It is still something a dry run would have
    to **omit**, because it is only evaluated at persist time. That is the
    problem — a dry run would repeat the checks the submitting call already
    makes, and still not tell the admin what provisioning would fail on or
    which rows would come back carrying a duplicate warning, so it would report
    part of the answer in the shape of the whole verdict. Nor can the missing
    part be had by rolling back a real run: Keycloak provisioning is **not
    transactional**, and `importAll` is atomic only because it explicitly
    compensates the accounts it created before rethrowing — a dry-run would
    have to create and delete real accounts to learn anything.
    *What the design should change:* drop the `bulkAllValid` and "checked just
    now" states, and show the row-error list as the **result of Submit** rather
    than as a pre-flight verdict.
    *Adopted as delivered:* the outcome model itself — all-or-nothing, nothing
    persisted on failure, and a per-row `{ row, field, reason }` error list.
    The design's failure copy — verbatim from the 2026-08-20 drop, **"Import
    blocked — 3 rows contain errors. Upload a corrected file to continue."** —
    is adopted in substance; dev ships it as the pair
    `bulk.errorsTitle` ("{count} rows need attention — nothing was imported")
    plus `bulk.errorsFootnote` ("Fix these rows in your sheet and upload the
    whole file again; the import is all-or-nothing"). Only the sequence
    changes.
    _Where: prototype `asr-participant-portal/design/admin-portal/2026-08-20/admin-portal.dc.html`
    (the `bulkTotalText` / `bulkAllValid` / `bulkValidText` states; the same
    states are in the 2026-08-17 drop); dev side
    `asr-admin-portal/src/main/webui/src/views/admin/BulkUploadPanel.vue` (header
    comment) and
    BDI Core's [OnboardingRequestServiceImpl.java, method importAll](https://github.com/Basic-Data-Infrastructure/bdi-core/blob/main/bdi-core-runtime/src/main/java/org/bdinetwork/asr/onboarding/internal/OnboardingRequestServiceImpl.java)
    (COMP-175, ADR-00024, COMP-432). Disposition: **keep —
    design should absorb it**._
42. **The result model needs a third, warning tier — created-with-warnings.**
    The prototype's `bulkClean` is a boolean, so the screen has exactly two
    outcomes: clean or blocked. The real contract has **three**, because a row
    that trips the COMP-15 soft duplicate guard is **created** and warned about
    — the guard is advisory, not a rejection.
    *What dev did — behaviour confirmed, not changed:* `BulkImportSucceededResp`
    carries `created` **plus** `warnings`, and its own doc states that "a
    warned row is also in `created`", so the same row appears in both lists; `BulkImportService.importParsedRows` builds the
    warning list alongside `created` from the persisted rows. The panel already
    renders those warnings as a **non-blocking advisory block** beside the
    success line (`v-if="result?.warnings?.length"`,
    `data-testid="import-warnings"`, `bulk.warningsTitle` = "{count} rows
    imported with a warning") — visually distinct from the error block, which
    is the one that means nothing was persisted.
    *What the design should change:* draw the **created-with-warnings** state,
    so a later pass does not mistake advisory warnings for blockers and
    "correct" the screen into refusing an import that in fact succeeded. A
    boolean `bulkClean` cannot express it; the state model needs the third
    tier.
    _Where: prototype `asr-participant-portal/design/admin-portal/2026-08-20/admin-portal.dc.html`
    (`bulkClean`); dev side
    `asr-service/src/main/java/nl/ctn/asr/onboarding/dto/BulkImportSucceededResp.java`,
    `asr-service/src/main/java/nl/ctn/asr/onboarding/dto/RowWarningResp.java`,
    `asr-service/src/main/java/nl/ctn/asr/onboarding/BulkImportService.java`
    (`importParsedRows`) and
    `asr-admin-portal/src/main/webui/src/views/admin/BulkUploadPanel.vue` (the
    `import-warnings` block) (COMP-15, COMP-175). Disposition: **keep —
    design should absorb it**._

## Mobile-fidelity rulings from the COMP-821..824 review (2026-08-28)

Design rulings on the mobile-fidelity questions the COMP-821..824 review raised
and COMP-844 / COMP-845 recorded. Numbering continues; items 1–42 keep their
numbers. Three carry a **GAP** disposition — the shipped behaviour diverges from
the ruling and is owed a fix in a named follow-up ticket, so read those under the
same terms as the "Genuine gaps" section above — and one is verified-no-action.

43. **NL/BE single-field identifier rows collapse on mobile (COMP-844).** Item 8's
    per-country identifier block puts the Country selector beside the single NL KvK /
    BE Ondernemingsnummer field as a two-up row. Below the TDR-CORE-0048 breakpoint that
    holds two controls at ~150px each toward the 320px end. COMP-822 collapsed the
    German 2×2 to one column (`--idcols: 1fr`) and correctly scoped NL/BE out, since
    all three share the block; this is the question it left open. **Ruling: the
    single-field rows collapse to one column on mobile, matching the German block.**
    The identifier area then reads as one responsive unit whatever the country, and
    the anonymous entry surface keeps full-width fields and an uncramped Country
    selector on a phone. All three country paths render through the shared block, so
    the fix lands there once.
    _Where: `src/views/public/RegisterView.vue`, per-country identifier block
    (COMP-844; implementation to follow). Disposition: **GAP** — as of this ruling
    the shipped two-up diverges from an agreed rule and is owed a fix in the
    follow-up ticket._
44. **Applicant mobile vertical padding follows the prototype (COMP-845).** COMP-823
    gave the horizontal frame padding a token counterpart (`px-5` / `desktop:px-9`,
    matching `--pad` 20/36) but left the three content columns on `py-12` / `py-10`
    (48/40px) at every width — vertical padding never shrinks on a phone, and the
    desktop values already diverge from the prototype's 36px. Ruling: **vertical
    padding follows the same `--pad` as horizontal — 36px desktop, 20px mobile,
    symmetric on all four sides as the prototype declares.** This resolves the
    desktop divergence by returning to 36px and shrinks the frame body on mobile
    with one token rather than a second vertical one.
    _Where: the three applicant content columns; frame body padding (COMP-845;
    implementation to follow). Disposition: **GAP** — the shipped `py-12`/`py-10`
    diverges from this ruling and is owed a fix in the follow-up ticket._
45. **House-number/addition pair stays two-up on mobile (COMP-845).** COMP-823
    stacked all three address fields on a phone
    (`grid-cols-1 desktop:grid-cols-[2fr_1fr_1fr]`). The prototype splits the block:
    street full-width in its own row, house number + addition two-up in a hardcoded
    `1fr 1fr` (not `--cols2`). Ruling: **match the prototype — street full-width
    above, house number + addition two-up on mobile.** The two are a single
    NL-address unit and both are narrow; keeping them paired reads as one field
    group rather than two orphaned stacks. This does not contradict item 43: there
    the rule collapses a selector-plus-identifier that turns cramped; here two
    intrinsically narrow fields that belong together stay paired. Requires
    restructuring the COMP-425 triple into street plus a nested pair.
    _Where: the applicant address row (COMP-425 triple; COMP-845; implementation to
    follow). Disposition: **GAP** — the shipped all-stacked layout diverges from
    this ruling and is owed a fix in the follow-up ticket._
46. **`--half` is mobile-only by design — verified, no action (COMP-845).** The
    COMP-821..824 review confirmed `--half` is declared in both frames (`100%` and
    `calc(50% - 7px)`) but referenced by zero `var(--half)` sites, while `--cols2`
    has four and `--pad` two. There was no desktop half-width rendering to match,
    and inventing one would have been worse than leaving it mobile-only. Recorded so
    a later alignment pass reads this as a verified judgement, not an omission.
    _Where: frame token declarations, `--half` (COMP-845). Disposition: **keep —
    design should absorb it** — verified-no-action; do not raise again._
47. **Geometry/type token table naming diverges from the design's export in two
    places (COMP-786/787).** Landing the design's radii/type-scale/mono-scale/
    leading/tracking table into `main.css`'s Tailwind `@theme`, two names change:
    - **Mono scale landed as `--text-mono-*`, not the design's `--mono-*`.**
      `--mono-*` is not a Tailwind v4 namespace, so it would generate no utility
      class at all — a token nothing could ever consume. `--text-*` **is** the
      font-size namespace, so `--text-mono-overline` etc. compile to real
      `text-mono-overline` utilities the design's own `--mono-overline` never
      could.
    - **`asrPreset.ts`'s `borderRadius` ramp gained new slots
      (`icon`/`tile`/`row`/`card`/`modal`) rather than renaming the existing
      `xs`/`sm`/`md`/`lg`/`xl`.** The design's radii needed 10/11/13/16px slots
      the original five-key ramp had no room for; adding rather than renaming
      keeps every PrimeVue component reading `{borderRadius.md}`/`{borderRadius.lg}`
      unaffected by this ticket.

    Also note for the design side: five of the design's own tokens are
    deliberately **not** imported at all (ruled out on COMP-786) —
    `--space-1..-12` (duplicates Tailwind's own spacing ramp), `--radius-xs/-sm/
    -md/-lg` and `--radius-full` (collide with Tailwind's built-in `rounded-*`
    scale, which 2 `rounded-md`/`rounded-lg` sites and 27 `rounded-full` sites —
    not the 24 originally counted — already rely on), and `--text-body`/
    `-secondary`/`-muted`/`-faint`/`-link` as colours (the design block defines
    `--text-body` twice, once as a size and once as a colour; Tailwind v4
    reserves `--text-*` for font sizes, and all five already exist as
    `--color-ink*`/`--color-accent`).
    _Where: `bdi-core/portal-shared/src/theme/tokens.css`, `src/theme/asrPreset.ts` (COMP-786/787).
    Disposition: **keep — design should absorb it** — the renamed/added slots are
    the names in code going forward; the design's own `--mono-*`/ramp-collision
    names are not used._

48. **Admin bulk-import copy still offers `.csv`; only `.xlsx` is supported
    (COMP-740).** On **New request → "Mode: bulk upload — invalid format"** the
    admin prototype reads *"Unsupported file format. Please upload an .xlsx or
    .csv file."* — it names two formats where the product accepts one.
    *What dev did:* nothing was changed on the design side; the whole stack
    already accepts `.xlsx` only. `BulkUploadPanel.vue` sets `accept=".xlsx"`,
    its `localRejectionReason` mirrors the server's case-insensitive
    `endsWith(".xlsx")`, the `notXlsx` message in all three locales
    (`en-GB`/`nl-NL`/`de-DE`) names `.xlsx`, and `BulkImportService.parse`
    rejects anything else outright ("Only .xlsx files are accepted").
    **The PO settled this on 2026-09-10: we do not support `.csv`.** It is no
    longer an open question — the 2026-08-25 ruling in what was `CONVENTIONS.md` had
    been recorded as reopenable and is now closed. Supporting `.csv` would be a
    new feature request against the backend parser first, not a copy change.
    _Where: prototype
    `asr-participant-portal/design/admin-portal/2026-08-31/admin-portal.dc.html` → New
    request → "Mode: bulk upload — invalid format" (the same copy is in the
    2026-08-20 drop); dev side
    `asr-admin-portal/src/main/webui/src/views/admin/BulkUploadPanel.vue` and the
    `notXlsx` locale keys (COMP-740, settles COMP-727). Disposition:
    **keep — design should absorb it** — the copy should name `.xlsx` only.
    Please drop " or .csv" in the design source so it lands with the next
    admin-portal drop; we have deliberately not edited the delivered bundle._

49. **Right-fit context questions are removed from the product; every prototype
    still shows them (COMP-1127).** The wizard's two right-fit questions —
    *"Nature of your organisation"* (single-select) and *"Reason for joining the
    register"* (multi-select) — and the rows they fed are gone from the wizard,
    the API, the participant profile and the database. Both portals' prototypes
    still show them, including the most recent drop of each.
    *What dev did:* removed them end to end. The participant profile's
    organisation-details tab now has **two** headed groups, not three: General
    (legal name, website, reference) and Address. The **"Other" group is gone
    entirely** — it held only these two fields, and `website` moved up into
    General. Admin Request details no longer renders a nature or reason row.
    **Do not read this as criterion 2 disappearing.** The right-fit *decision*
    (`right-fit-for-the-register`) is a separate thing that happens to share the
    name: it is an admin review attribute, it stays, and it now rests on the
    register checks alone. Only the two applicant-answered questions went.
    _Where: prototypes
    `asr-participant-portal/design/participant-portal/2026-09-08/participant-portal.dc.html`
    (wizard "Nature of your organisation" / "Reason for joining the register",
    and profile "Nature of the organisation" / "Reason for joining"; same copy
    in the 2026-08-17, 2026-08-20 and 2026-08-31 drops) and
    `asr-participant-portal/design/admin-portal/2026-08-31/admin-portal.dc.html` (Request
    details "Nature of the organisation" / "Reason for joining"; same in the
    two earlier drops). That drop's own
    `asr-participant-portal/design/participant-portal/2026-09-08/README.md` also lists
    the editable groups as "Address, Other (website / nature / reason for
    joining) and Contact". Dev side:
    `src/views/applicant/wizard/StepYourDetails.vue`,
    `src/views/admin/RequestDetailsView.vue` and
    `src/views/participant/profileRows.ts`;
    was `src/views/applicant/wizard/rightFitOptions.ts`. Recorded as a dated
    decision (2026-09-18) in what was `CONVENTIONS.md`, superseding its
    2026-08-17 ruling; the current rule is in `asr-participant-portal/design/DESIGN.md`
    § Application wizard. Disposition: **keep — design should absorb it** — please drop both
    questions from the wizard, both rows from the profile and from admin Request
    details, and fold `website` into General, so it lands with the next drop of
    each portal; we have deliberately not edited the delivered bundles._

50. **A decision carries two values — the administrator's answer and the
    backend's suggestion — and the prototype models only the second
    (COMP-1194).** On **Request details → Review**, the prototype's criterion
    pill is *derived*: any rejected evidence row reads `Rejected`, any
    unreviewed row `To review`, otherwise `Verified`. That derivation is
    character-identical in all three admin-portal drops. The register, however,
    keeps **two** independent values per decision. `validationStatus` is the
    administrator's own answer, written only when they answer the decision;
    `suggestedRollup` is the backend's recommendation, recomputed from the
    decision's check outcomes on every read and never persisted. They are
    allowed to disagree, and a disagreement still standing at approval is
    recorded as `overridden` — "answered against a non-GREEN suggestion" —
    rather than reconciled away. Recording that an administrator decided
    otherwise is a fact the register is in the business of keeping, so it cannot
    be folded into one derived pill.
    *What dev did:* kept both controls, because each feeds a different value.
    The criterion card's kebab reveals Yes/No, which writes the decision answer;
    the evidence panel's per-row **Accept evidence** / **Reject evidence** moves
    the check outcomes the suggestion derives from. The prototype has no
    counterpart for the first control — not a stale kebab, but a model the
    prototype does not have.
    **Two facts make a single derived pill unworkable, not merely inconvenient.**
    NL's `contact-person-identity` decision is declared with *no* backing checks
    at all — no check inspects an ID scan — so it has no evidence row to accept
    and no derived status whatsoever; the administrator's answer is its only
    possible status. And the judgement-carrying checks cannot be answered from
    the evidence panel either: there is no pre-existing row to accept, the
    administrator *creates* the verdict, and that action is not yet built.
    **The kebab's placement is not claimed as designed.** It came from an
    implementation screenshot and from consistency with the Documents-tab row
    kebab, never from a drop. We are asking about the *model*, not defending the
    placement — once the model is absorbed, where the control sits is the
    designer's call.
    _Where: prototype
    `asr-participant-portal/design/admin-portal/2026-08-31/admin-portal.dc.html` → Request
    details → Review (criterion cards and the criterion evidence modal; same
    markup in the 2026-08-17 and 2026-08-20 drops). Dev side:
    `src/views/admin/DecisionPanel.vue` (`setAnswer`, and the per-decision
    kebab) and `src/views/admin/CheckEvidenceModal.vue` (the evidence verdicts,
    gated on `restatableByAdmin`); the backend derives the suggestion from those
    same check outcomes on every read (COMP-1194; the identifier's own Verify / Reject, a separate control, is item 31; kebab placement
    COMP-722, button tokens COMP-788; the two-value model and its
    evidence are written up on COMP-1194 for whoever picks the work up;
    judgement mechanism in
    BDI Core's [TDR-CORE-0058](https://github.com/Basic-Data-Infrastructure/bdi-core/blob/main/docs/arc42/09-decisions/tdr/TDR-CORE-0058-admin-judgement-recorded-as-evidence.md)).
    Disposition: **keep — design should absorb it** — please give the criterion
    card a place for the administrator's own answer, distinct from the derived
    pill, so a card can show both "what the checks suggest" and "what the
    administrator decided". It should land with the next admin-portal drop; we
    have deliberately not edited the delivered bundle._

51. **A SentBack request is corrected in the wizard only; the status page is
    read-only (COMP-1334).** The 2026-09-21 participant-portal drop shows a
    sent-back application as a status page whose only action is *Update your
    application*, with the body copy "Update your application based on the note
    below, then resubmit it." and the reviewer's note under a callout titled
    "Note from the register administrator". Dev built exactly that: the My
    applications card and the status page's action both open the wizard; the
    status page keeps the submitted details as read-only rows and drops the
    editable fields, the acknowledgement checkbox, Resubmit, Save for later, the
    per-document Replace action and the register-extract upload — the wizard's
    steps own all of those. The callout is rendered above every wizard step while
    the request is SentBack, so the note is never more than a glance away from
    the field it concerns.
    *Where dev went beyond the drop:* the wizard's back link. It opens the
    request's status page, so dev labels it "Application status" — the label
    names the screen it opens. The status page's own back link reads "My
    applications" and opens the list.
    _Where: prototype
    `asr-participant-portal/design/participant-portal/2026-09-21/participant-portal.dc.html`
    (application status, sent-back state). Dev side:
    `src/views/applicant/MyRequestDetailsView.vue`,
    `src/components/ChangesRequestedCallout.vue` and
    `src/views/applicant/wizard/ApplicationWizardView.vue`. Disposition:
    **keep — design should absorb it** — please label the wizard's back link
    with the screen it opens, so it lands with the next participant-portal drop;
    we have deliberately not edited the delivered bundle. The wizard back-link
    label is the only open point; the rest matches the drop._

52. **A SentBack applicant is told which items were rejected, and the wizard
    says it is a resubmission (COMP-1335).** The 2026-09-21 participant-portal
    drop shows the reviewer's note on a sent-back application and nothing else:
    no list of what the review rejected, no marker on the terms step, and the
    final wizard button reads the same for a first submission and a
    resubmission. Dev added three things. Under the note the callout lists each
    rejected item as a link to the step where it is fixed: the terms &
    conditions (their answer or their signature is Rejected) links to step 3, and
    each rejected uploaded document links to step 2. Step 3 marks the terms "Sign
    again" until the applicant signs again; a rejected signature is not carried
    over as accepted. The final button reads "Resubmit application" on a
    SentBack request and "Submit application" otherwise. A request with no
    rejected item shows the note alone.
    Only what the applicant's own response carries is read: a decision or check
    the applicant view does not expose produces no line, and an Expired document
    is not listed — the ticket counts Rejected only.
    _Where: prototype
    `asr-participant-portal/design/participant-portal/2026-09-21/participant-portal.dc.html`
    (application status and wizard, sent-back state; none of the three appear
    there). Dev side: `src/lib/rejectedItems.ts`,
    `src/components/ChangesRequestedCallout.vue`,
    `src/views/applicant/wizard/StepComplete.vue` and
    `src/views/applicant/wizard/ApplicationWizardView.vue`. Disposition:
    **keep — design should absorb it** — please draw the rejected-item list
    under the note, the "Sign again" marker on the terms row and the
    "Resubmit application" label, so they land with the next participant-portal
    drop; we have deliberately not edited the delivered bundle._

53. **The four participant screens follow the drop's Tablet and Mobile frame
    variables; six choices are dev's own (COMP-1348).** The 2026-09-21 drop
    sets its layout through per-frame variables, not through drawn frames of
    these four screens: Mobile is one column with 20px page padding and stacked
    label/value rows, Tablet is one column with 28px padding and a 190px label
    column, and the desktop frame adds the 300px detail side column. Dev reads
    those variables onto `desktop:` (Tablet) and `wide:` (desktop), written
    mobile-first; the profile's label/value rows use the 190px column at Tablet
    and desktop. Six choices are not in the drop:
    the profile tab bar scrolls sideways when its tabs do not fit; the profile
    header's status tile stacks under the title below the desktop width; each
    system row in the systems list stacks its name, chip and link on Mobile;
    the system detail side column keeps its one-third share at desktop instead
    of the drop's fixed 300px; the profile's stacked label/value rows sit 4px
    apart on Mobile where the drop's row gap is 20px; and the desktop page
    padding stays 40px by 32px where the drop's variable says 36px.
    _Where: prototype
    `asr-participant-portal/design/participant-portal/2026-09-21/participant-portal.dc.html`
    (the Tablet and Mobile frame variables). Dev side:
    `src/views/participant/ParticipantOverviewView.vue`,
    `src/views/participant/ParticipantProfileView.vue`,
    `src/views/participant/ParticipantSystemsView.vue` and
    `src/views/participant/SystemDetailView.vue`. Disposition:
    **keep — design should absorb it** — please draw the Tablet and Mobile
    frames of My organisation, My systems and System detail, settling these six
    points._

54. **Below the wide breakpoint the topbar carries the sidebar's entries in a
    menu; three choices are dev's own (COMP-1343).** The 2026-09-21 drop's
    compact frames hide the sidebar, add a menu button left of the brand that
    opens a 252px panel of the same entries, drop the brand label on Mobile and
    cap the organisation chip at 88px on Mobile and 150px on Tablet. Dev follows
    that, with the sidebar shown from 835px and the brand label from 431px. Three
    choices are not in the drop: the menu entries carry no icon, because the
    sidebar entries have none either; the menu closes on Escape and on a click
    outside it, as the other popovers do; and the topbar wraps onto a second row
    instead of overflowing when its controls do not fit. The menu is a
    disclosure (`aria-expanded` and `aria-controls` on the button, plain links in
    the panel), not an ARIA menu. The panel's three values are checked against the
    drop: the border is `border-line-strong` (#d8dbe2) and the radius
    `rounded-card` (13px), both token matches; the shadow `0 18px 40px
    rgba(24,27,36,0.14)` has no token in `main.css`, so it is written as an
    arbitrary-value literal, a deviation from token use that this item records.
    _Where: prototype
    `asr-participant-portal/design/participant-portal/2026-09-21/participant-portal.dc.html`
    (the compact frames). Dev side: `src/components/AppTopbar.vue`,
    `src/components/ParticipantSidebar.vue` and `src/components/OrgChip.vue`.
    Disposition: **keep — design should absorb it** — please draw the menu
    entries with or without icons in the sidebar and the menu alike, and the
    dismissal of the menu._

55. **Status copy follows the 2026-09-21 admin drop; Archived and NeedsReview
    have no banner copy in it (COMP-1349).** The Status guide's eight entries and
    the Request details banners for Created, In progress, Approved, Declined,
    Sent back and Cancelled carry the drop's English text and titles verbatim
    (the drop writes "can’t" with a curly apostrophe in the In progress guide
    line; it is kept). Two gaps remain. The drop's banner map has no `Archived`
    entry, so that banner keeps the sentence the register has always shown: a
    soft reject, read-only, the applicant may apply again, no way back. The
    drop's guide line for Archived ("Parked by an admin, out of the active
    queue. Nothing is deleted.") does not say that archiving is a soft reject
    with no way back, nor that the request can still be deleted permanently;
    the register follows the drop's words in the guide, and the banner carries
    the fuller sentence. `NeedsReview` has no banner in the drop either and has
    none here: the review panel says what is pending. The Dutch and German
    strings are dev's own translations of the drop's English.
    _Where: `bdi-core/portal-shared/src/lib/presentationFor.ts` and
    `bdi-core/portal-shared/src/i18n/locales/en-GB.json` (status guide and details banner
    copy). Disposition:
    **keep — design should absorb it** — please add `Archived` to the banner map
    and say in the Archived guide line that it is a soft reject with no way
    back._

56. **The bulk toolbar's disabled action is not drawn (COMP-1327).** The
    2026-09-21 drop's dark toolbar shows every action enabled. The register
    disables an action when no selected row is eligible for it (for example
    Send reminder over closed requests only), dims it to 40% opacity, and keeps
    its `title` and a screen-reader hint naming why. The drop has no disabled
    state on the dark surface, so the dimming and the two danger-on-dark
    colours (#ff8a80 text and #2c1d1d hover wash on the Delete action) are
    dev's own.
    _Where: `src/views/admin/RequestsListView.vue`; the colours are in
    `src/assets/main.css`. Disposition: **keep for now — design owed** — please
    draw the disabled state of each toolbar action, and the hover wash, on the
    dark toolbar._

## Further divergences inventoried 2026-10-01 (COMP-1350)

A screen-by-screen comparison of the three 2026-09-21 drops (participant
portal, admin portal, emails) against the running product. These entries are
what the product does on purpose and the drop does not show. The build gaps the
same pass found are Jira work items, not entries here. Items 57–69.

57. **My organisation carries an attention tile the drop does not draw.** The
    drop opens My organisation with a plain heading and lead ("The information
    registered for your organisation.") and goes straight to the tabs. The
    product's header adds a status tile: "Everything the register holds is
    current", the oldest verification date, and a link to the tab that needs
    attention. It turns amber when an identifier or document needs attention. It
    is the profile's "summary strip" variant (COMP-386), reworked in COMP-1217.
    _Where: `src/views/participant/ParticipantProfileView.vue`
    (`participant-attention-tile`) and `bdi-core/portal-shared/src/views/participant/profileRows.ts`
    (`attentionCount`, `oldestEvidenceDate`). Disposition: **keep — design
    should absorb it** — please draw the tile, in both its current and its
    needs-attention state._
58. **The Identifiers tab shows each identifier's validation and lists the
    signed terms.** The drop's Identifiers rows show the scheme name, a
    description and the value, with no validation state. The product shows a
    VERIFIED (or pending) chip per identifier, because the register validates
    identifiers one by one, and lists **Terms & conditions — Signed on {date}**
    as one more row, so the tab's count includes it. The scheme name and
    description the drop draws are a build gap, tracked separately.
    _Where: `src/views/participant/ParticipantProfileView.vue` (the identifiers
    panel and its `terms` row). Disposition: **keep — design should absorb
    it** — please add the validation chip and say where the signed terms
    belong._
59. **Contacts are typed (Primary / Technical), with no job title or role
    chip.** The drop's Contact tab is one card: name, an ADMIN role chip, a job
    title ("Operations Director"), email · phone, and Edit. The register stores
    contacts by type, a primary and a technical contact, and keeps no job title
    and no role for them, so the product shows one row per typed contact.
    _Where: `bdi-core/portal-shared/src/views/participant/profileRows.ts` (`contactRows`).
    Disposition: **keep — design should absorb it** — please draw typed
    contacts._
60. **System detail adds a Token endpoint row and collapses the curl example.**
    The drop's API credentials card has the client id, the secret and an
    expanded "How to use" block. The product adds a **Token endpoint** row with
    the realm's real token URL and a copy action, because a client id and a
    secret are useless without it, and collapses "How to use (curl example)" by
    default (COMP-981).
    _Where: `src/views/participant/SystemDetailView.vue` (`tokenEndpoint`).
    Disposition: **keep — design should absorb it**._
61. **The applicant's Archived status is a soft reject, not a parked
    request.** The drop's applicant status page for Archived reads "This
    application has been parked by the register team and is read-only. Contact
    us if you think this is a mistake." In the register, Archived ends the
    request and the applicant may apply again, so the product says "Not
    proceeding this time · This application will not go ahead for now. You are
    welcome to apply again later." This is the applicant-side twin of item 55.
    _Where: `bdi-core/portal-shared/src/i18n/locales/en-GB.json` (the applicant status
    copy for Archived). Disposition: **keep — design should absorb it** —
    please use the soft-reject wording on the applicant status page too._
62. **Wizard required fields are marked; the drop marks only the optional
    ones.** The drop's Step 1 leaves every required field unmarked and tails
    the optional ones "(optional)". What was `error-states.md` §2 says required versus
    optional is visible on the field itself, with required fields marked, so
    the product tails each required field "(required)" as well.
    _Where: `src/views/applicant/wizard/StepYourDetails.vue` and what was
    `error-states.md` §2, now `bdi-core/portal-shared/design/DESIGN.md`
    § Form validation. Disposition: **keep — design should absorb it** — the
    drop contradicts the agreed rule, not the other way round._
63. **The wizard's Country is read-only.** The drop's Step 1 draws Country as
    an editable select offering Netherlands, Belgium, Germany, France,
    Luxembourg and "Other EU country". The country is fixed when the request is
    created, because it decides the identifier scheme and the per-country
    fields (item 8), and the register onboards NL, BE and DE only. The product
    shows the country read-only. The same holds for the admin New request form
    (item 68).
    _Where: `src/views/applicant/wizard/StepYourDetails.vue`. Disposition:
    **keep — design should absorb it**._
64. **Step 2 has one generic document upload, not typed slots.** The drop's
    upload path asks for "Proof of authorised representation" (required), "Copy
    of the representative's ID" (required), an optional supporting document and
    "Add another document". The register's document kinds are a closed set
    (register extract, contract acceptance, terms and conditions, other) with no
    representation-proof or identity-document kind, and whether the register
    may collect copies of identity documents at all is a privacy question the
    product has not decided. The product offers one upload with volmacht
    guidance and a template download, for as many PDFs as the review needs.
    _Where: `src/views/applicant/wizard/StepVerification.vue` and
    BDI Core's [DocumentTypes.java](https://github.com/Basic-Data-Infrastructure/bdi-core/blob/main/bdi-core-runtime/src/main/java/org/bdinetwork/asr/document/DocumentTypes.java).
    Disposition: **keep for now — design owed** — the slot model needs a
    product decision first, and the ID-copy slot a privacy ruling._
65. **Step 2's Next is gated on verification, and the two rule documents
    disagree.** The drop draws Step 2's **Next step →** enabled with no
    verification done. The product disables it, with "Complete verification
    above to continue." beneath it, and disables the Step 3 rail tab. That
    follows what was `CONVENTIONS.md` 2026-09-18 ("Verification does gate
    *navigation* to Step 3"). But what was `error-states.md` §2, rewritten
    2026-09-21, says
    verification "never gates Next/Submit — item 14". The drop sides with
    error-states. The product also shows the gate as a disabled button with a
    hint, where §2 asks for a reachable action that explains on activation.
    _Where: `src/views/applicant/wizard/StepVerification.vue`
    (`verificationRequiredHint`), what was `CONVENTIONS.md` and what was
    `error-states.md` §2: the verification gate is now in
    `asr-participant-portal/design/DESIGN.md` § Application wizard,
    the general Submit rule in `bdi-core/portal-shared/design/DESIGN.md`
    § Form validation.
    Disposition: **ruled (2026-10-02)** — verification is Step 2's
    completeness, so it gates Step 3 and Submit, and both rule documents now say
    so. The product's Next is now enabled and, pressed unverified, explains
    inline and moves focus to the verification options, as §2 asked. Design is
    asked to draw Step 2's Next as enabled, with that inline message, and to
    keep the Step 3 rail tab unavailable until verification is on file._
66. **Terms are accepted in a modal that shows the versioned document; there
    is no authority clause.** The drop's Step 3 has one inline checkbox: "I
    have read and accept the terms and conditions of the association register,
    and I confirm that I am authorised to submit this application for {org}."
    The product shows a terms-status panel with **Review & accept**, which opens
    the current terms version (Download / Accept / Close) and records the
    accepted version, so the register knows which text was accepted. The
    "authorised to submit" confirmation is not captured; authority is checked
    in review (eHerkenning or volmacht).
    _Where: `src/views/applicant/wizard/StepComplete.vue`. Disposition:
    **keep — design should absorb it** — please draw the modal flow, and decide
    whether the authority clause belongs in it._
67. **The admin queue's empty state is per tab.** The drop has one empty block,
    "No onboarding requests yet · New registrations appear here as soon as they
    come in. Use New request in the sidebar to register an applicant yourself."
    (New request sits in the page head, not the sidebar.) A tab can be empty
    while the others are not, and a filter can empty a full tab, so the product
    shows one line per case: "Nothing needs action right now.", "No open
    requests in this tab.", "No recently closed requests.", "No archived
    requests.", "No requests match the current filter."
    _Where: `src/views/admin/RequestsListView.vue`. Disposition: **keep — design
    should absorb it** — please draw the per-tab and filtered empty states._
68. **Admin New request asks for a contact person and picks the country
    first.** The drop's single form has Organisation name, Country (with
    France), KvK number and Contact email; its bulk upload is a dropzone plus a
    template download. The product adds **Contact person**, because the request
    creates that person's account, marks each field REQUIRED, adds a
    business-email hint, and offers NL/BE/DE only. Bulk upload is three steps:
    **Select country**, then **Download template & upload sheet**, then
    **Submit**, because the template and the required columns are per country.
    _Where: `src/views/admin/SingleRequestPanel.vue` and
    `src/views/admin/BulkUploadPanel.vue`. Disposition: **keep — design should
    absorb it**._
69. **Two mails carry the administrator's own words, and one mail goes to the
    register team.** The drop's "Participation suspended" and "Participation
    reactivated" mails carry no reason. When the administrator gave one, the
    product's mails quote the reason for a suspension and the motivation for a
    reactivation, so the participant learns why from the mail itself. The
    product also sends the
    register team a "request was cancelled" notification, naming the applicant
    and the request, which the drop has no counterpart for.
    _Where: `asr-service/src/main/resources/templates/marketplace/email/participant-suspended.html`,
    `asr-service/src/main/resources/templates/marketplace/email/participant-reactivated.html`
    and `asr-service/src/main/resources/templates/marketplace/email/onboarding-cancelled-admin.html`.
    Disposition: **keep — design should absorb it** — please add the reason
    and motivation blocks, and draw the admin notification._

## Design rulings on the drift outside the gap tickets, 2026-10-06 (COMP-1456)

The screenshot passes of the GUI-gap night (2026-10-02/03) found differences
from the 2026-09-21 drops that no gap ticket named. Chanell ruled on each one
on 2026-10-06. These entries are the ones she ruled **keep**: the product stays
as it is, and the next drops absorb it. The two she ruled **align** are Jira
work items: the sidebar icons (COMP-1493) and removing the REQUIRED badge
(COMP-1494). The admin brand "Association register" already matches the drop.
The admin WAITING FOR checklist is static copy in the product as in the drop,
so it needs nothing. Items 70–75.

70. **The org-chip popover and the account menu's language list differ from
    the drop.** The product's popover is a 280px tile with a bold "Signed in to
    {org}" title, one body line and a sign-out link, with no eyebrow. The
    account menu names each language in its own language.
    _Where: `src/components/OrgChip.vue` (`org-chip-popover`) and
    `bdi-core/portal-shared/src/i18n/index.ts` (`LOCALE_OPTIONS`). Disposition:
    **keep — design should absorb it**._
71. **My organisation: View and Download links on documents, one footer note,
    undivided Mobile rows.** The drop's document rows have a file icon and icon
    buttons; the product's rows have View and Download text links. The drop
    repeats the "contact the ASR team" footer note under every tab; the product
    shows it once, on the Details tab. Stacked on Mobile, the product's
    label/value rows have no hairline between them, as on desktop.
    _Where: `src/views/participant/ParticipantProfileView.vue`
    (`document-view-button`, `participant-basics-footer-note`) and
    `bdi-core/portal-shared/src/components/ParticipantDetailsGroups.vue`
    (`participant-basics-row`). Disposition: **keep — design should absorb
    it**._
72. **My systems: "View system", and the Add system modal's width and help
    line.** The drop's row link reads "View details"; the product's reads "View
    system". The product's Add system modal is 440px wide (drop: 540px) and
    keeps its own help line under the title. The REQUIRED badge in that modal
    goes (COMP-1494).
    _Where: `src/views/participant/ParticipantSystemsView.vue`
    (`add-system-modal`). Disposition: **keep — design should absorb it**._
73. **The suspended banner is a status, and its values sit on the tokens.**
    The drop's banner is an alert; the product's uses `role="status"`, because
    the suspension is a standing state, not an event. Its margin (20px; drop
    22px), radius (13px; drop 14px) and border opacity (/35; drop 38%) are the
    nearest design tokens.
    _Where: `src/components/ParticipantSuspendedBanner.vue`
    (`participant-suspended-banner`). Disposition: **keep — design should
    absorb it**._
74. **Service unavailable: a narrower card, the icon beside the title, the
    page-title type.** In both portals the product's card is narrower than the
    drop's, its icon sits beside the title rather than above it, the glyph
    differs, and the title uses the page-title style (26px/600; both drops
    22px/700).
    _Where: `bdi-core/portal-shared/src/components/ServiceUnavailable.vue`
    (`service-unavailable`). Disposition: **keep — design should absorb it**._
75. **Admin Participant detail shows a Status row and an Other group without a
    website.** The shared profile sections give the admin view the participant's
    Status row ("Active participant since …"), which the admin drop does not
    draw, and render the Other group even when no website is on file (showing
    —). Removing either would change the participant portal too.
    _Where: `bdi-core/portal-shared/src/views/participant/profileRows.ts` (`statusRow`,
    `basicsSections`). Disposition: **keep — design should absorb it**._

## The holder-confirmation modal, 2026-10-06 (COMP-1498)

76. **The confirmation modal says a declined request is "removed from your
    account"; the product keeps it as Cancelled.** With several requests, the
    drop's hint under the rows reads "Set anything that is not yours to “No” —
    it is removed from your account", and its notice after the answer reads
    "{org} was removed from your account". The service does not remove a
    declined request: it becomes Cancelled, recorded as declined by the
    account holder, and stays in the Requests list with that status. The
    product shows the drop's strings as drawn, so the words and the Requests
    list disagree about what happened to a declined request.
    _Where: `src/components/HolderConfirmationModal.vue` (the hint) and
    `src/components/HolderToast.vue` (the notice); strings
    `applicant.holderConfirmation.hint` and `removedOne` / `removedMany`.
    Disposition: **design to rule** — either the copy says "declined" and the
    list shows Cancelled, or the list drops a declined request._

## Design tokens on Tailwind's scale, 2026-10-16 (COMP-1656)

The token pass for one shared token source. The radii and the two lightest
inks change value; the role names stay. Items 77–78.

77. **Eight radii become four sizes on Tailwind's own scale.** The export's
    radii were 3, 8, 9, 10, 11, 13, 16 and 20px, too close to tell apart. Each
    role now names a Tailwind step: `mark` 4px (sm); `icon`, `control` and
    `tile` 8px (lg); `row` and `card` 12px (xl); `modal` 16px (2xl); `pill`
    fully round. The export's extra `--radius-xs/-sm/-md/-lg/-full` stay out,
    as item 47 ruled (they clash with Tailwind's own names). Item 73's
    "13px" banner radius is `rounded-card`, which now renders 12px.
    _Where: `bdi-core/portal-shared/src/theme/tokens.css` (`--radius-card`, `--radius-control`).
    Disposition: **keep — design should absorb it**._
78. **`ink-muted` and `ink-faint` are darker, to pass contrast.** The export's
    `ink-muted` #8a8f9c reads 3.2:1 on white and `ink-faint` #a0a4b0 2.5:1,
    under WCAG AA's 4.5:1 for text. `ink-muted` is now #6d7280 (4.5:1 on the
    canvas), the lightest grey for readable text. `ink-faint` is now #8b909e
    (3:1), for disabled text and icons only; its plain-text uses move to
    `ink-muted` when the hard-coded values are swept.
    _Where: `bdi-core/portal-shared/src/theme/tokens.css` (`--color-ink-muted`, `--color-ink-faint`).
    Disposition: **keep — design should absorb it**._

## The Keycloak login pages against the auth drop, 2026-11-06 (COMP-1659)

The login pages compared side by side with `auth/2026-08-17/auth.dc.html`
(login, activate account, reset password; desktop and 390px). Layout, colours,
type, card, fields and buttons match; what differs is below. Items 79–82.

79. **The pages show Keycloak's own copy, not the drop's.** Titles, lead
    lines, labels and buttons read as Keycloak ships them ("Sign in to your
    account", "Username or email", "Forgot Password?", "Sign In",
    "Submit"), where the drop has "Log in" with a lead line, "Email address",
    "Forgotten your password?", "Send reset link" and "← Back to log in".
    The activation page's own lead line and the expired-link page are ours.
    _Where: `keycloak-theme/src/login/i18n.ts`.
    Disposition: **keep for now — design owed**: the copy needs an owner
    before it is rewritten in three languages._
80. **The brand row sits left, with the language menu on its right.** The
    drop centres the diamond and the wordmark above the card and has no
    language menu. Both realms offer three languages, so the menu is needed;
    it sits where the portals' public header puts it.
    _Where: `keycloak-theme/src/login/Template.tsx`, `keycloak-theme/src/login/main.css` (`asrBrand`).
    Disposition: **keep — design should absorb it**._
81. **Keycloak's own controls stay.** The login has "Remember me" and a
    password eye; the set-password page has an eye on both fields and "Sign
    out from other devices", and no password hint under the field and no
    "Back to log in" link. The drop shows none of these extras, and the hint
    and link it does show Keycloak does not render here.
    _Where: `keycloak-theme/src/login/pages/LoginUpdatePassword.tsx`.
    Disposition: **keep — design should absorb it**: the auth drop themes
    Keycloak's standard pages, and these are part of them._
82. **Messages appear where Keycloak puts them.** Wrong credentials show as a
    field error under the username, not as a red box above the fields. The
    expired-link page has no red box. After "Forgot password", Keycloak goes
    back to the sign-in page with a green success message ("You should receive an
    email shortly…"); the drop's "Check your email" page, with the address
    and "send it again", does not exist in Keycloak.
    _Where: `keycloak-theme/src/login/AsrPagesInUse.stories.tsx` (`ResetPasswordSent`, `SignInInvalidCredentials`).
    Disposition: **keep for now — design owed**: design to rule whether a
    custom page for the sent state is worth building._

## Component library for Claude Design (COMP-240)

The implemented component library ships as preview cards for a Claude Design
**design-system project**, generated from the real code so it cannot drift:

- Sources: `asr-participant-portal/src/main/webui/design-sync/*.html` — one card per pattern
  (foundations: colors/typography/shape, plus token cards for type, radius,
  spacing and elevation that `design-sync/tokens.ts` generates from
  `bdi-core/portal-shared/src/theme/tokens.css`; components: chips, status medallion, markers, buttons, forms, tabs, sidebar, queue table, dashboard
  panels, banners, changes-requested callout, upload, modal, document rows,
  info aside; screens: public register (NL/DE/BE), registration submitted, member portal
  (my applications), application status, application wizard, verification step,
  no-access). Styles come straight from the app's
  `asr-participant-portal/src/main/webui/src/assets/main.css`; markup is copied from the
  Vue components. The 2026-07-22 export widens the earlier admin-only set to the
  now-built public and member-portal screens.
- Build: `npm run build:design-sync` (run from `asr-participant-portal/src/main/webui/`)
  → self-contained `asr-participant-portal/src/main/webui/design-sync/dist/` (cards +
  shared CSS + IBM Plex woff2, all-relative references).
- Each card's first line is a `<!-- @dsCard group="…" name="…" … -->` marker;
  the Design System pane indexes cards from it automatically on upload.

**Hand-off:** the design-system project lives on the designer's own Claude
subscription, so we cannot push into it from this side. Upload the
`asr-participant-portal/src/main/webui/design-sync/dist/` files (flat, as-is) into the
design-system project from an account on that subscription — either via the
Claude Design UI or a Claude Code session there (`/design-sync`, plan
`localDir` = `design-sync/dist`, which that plan reads against the session's own
working directory, not this file's). Regenerate the bundle any time with
`npm run build:design-sync`.

## Open questions to design next

- `ChangesRequested` applicant-facing counterpart (member portal) — first cut
  now built (the amber "changes-requested callout" + the application-status
  screen leading with the reviewer note and an acknowledged resubmit). Review
  the treatment and confirm the applicant flow.
