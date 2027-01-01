# DESIGN.md — shared design agreements

The agreements between design and code that hold for **both portals**, as they stand today. Read this file first.
What only one portal has, or where one portal deliberately departs from this file, lives in that portal's own file:

- [`asr-admin-portal/design/DESIGN.md`](../../../asr-admin-portal/design/DESIGN.md)
- [`asr-participant-portal/design/DESIGN.md`](../../../asr-participant-portal/design/DESIGN.md)

Decisions: [TDR-INLANDBASE-0083](../../../inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0083-design-decisions-live-in-one-design-md-holding-only-the-current-state.md), amended by
[TDR-INLANDBASE-0098](../../../inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0098-portal-design-md-also-holds-portal-only-screen-rules.md).

## How this file works

- **Current state only.** `git log` on this file is the decision history. Reasoning a future reader needs beyond the
  commit message gets its own TDR, and this file states the outcome. Keep it under about 800 lines. How to change it:
  the [`design-workflow`](../../../.claude/skills/design-workflow/SKILL.md) skill.
- **The portals look and behave alike.** A difference between them is a deliberate choice, written down with its reason
  in that portal's file. A change that departs from this file, or from the other portal, without such an entry is
  drift: the `design-workflow` skill warns about it before the change goes in.
- **One home per fact.** If it changes, who has to agree? The team: here. A developer alone: the
  [`portal-styling`](../../../.claude/skills/portal-styling/SKILL.md) skill or the code.

What lives elsewhere:

| What | Where |
|---|---|
| Token values | `portal-shared/src/theme/tokens.css` ([TDR-CORE-0082](../../docs/arc42/09-decisions/tdr/TDR-CORE-0082-portal-design-tokens-one-source-on-tailwinds-scale.md)) |
| Styling rules | the `portal-styling` skill |
| How design work runs | the `design-workflow` skill |
| The list of page and state names | the mock toolbar; a page's name is written once, as `screenName` on its route |
| Where the product deliberately differs from a design | `asr-participant-portal/design/DESIGN-FEEDBACK.md` (numbered, append-only) |
| What a screen looks like | the code, the mock on Design Preview, Storybook |
| Design history | `asr-participant-portal/design/`: `design-drop-log.md`, `DELTA-*.md` and the dated folders, frozen |

## Actors and roles

| Actor | Term (nl) | When | Code identifier |
|---|---|---|---|
| **Applicant** | aanvrager | During onboarding, before activation | `applicant` |
| **Participant** | deelnemer | After activation: a member of the network | `participant` in the portal's routes and layouts |
| **Administrator** | beheerder | Association side: reviews and manages | `admin` |

- Applicant and Participant are distinct actors. The Applicant applies through the public register and, once their
  account is active, tracks and completes their applications. They are not yet a Participant.
- The Participant is the activated organisation.
- The display term is **Participant**, never "Member"; the portal is the **Participant Portal**. ("member" survives
  only in architecture docs and code, as the name of a reused open-source component.)

- Hide actions the viewer's role cannot use. If hiding an action breaks the layout, show it disabled with a visible reason.

## Products

| Product | Who | What |
|---|---|---|
| Public | Applicant, anonymous | The public register form and its confirmation. Served by the participant portal. |
| Participant Portal | Applicant, Participant | Onboarding phase (Applicant) and self-service phase (Participant) |
| Admin Portal | Administrator | Dashboard, review queue, request details, participants |
| Auth | everyone | Keycloak-hosted pages (see [Login and account](#login-and-account)) |
| Emails | everyone | Transactional mail (see [Emails](#emails)) |

## Names

- Page and state names are the **join keys** between design, code, tickets and test notes. Change one deliberately and
  in agreement, never silently inside a change.
- The names themselves live once in code: each screen's name is `meta.screenName` on its route
  (`router/index.ts` in each portal), and its states are in `mockScenarios.ts`. The mock toolbar shows both, and its
  label is the official name in Jira, test notes and conversation. Every screen is in the toolbar; a test fails when a
  route is missing from it or two routes share a name. A route that paints no screen of its own (the post-login hop)
  carries `meta.hop` instead of a name.
- A screen is described as **Page / View / State**: View is Desktop or Mobile, real responsive layouts.
- Names follow the glossary ([ADR-00004](../../docs/arc42/09-decisions/00004-naming-follows-glossary.md)).
- **Choosing a screen name:**
  1. Start from the English label the user sees: the menu item or the page heading. Where they differ, take the one
     that names the thing over the one that names an activity ("Requests", not "Onboarding").
  2. Use the glossary's terms: "request", never "application".
  3. Keep it unique across both portals. A participant-portal list or details screen of the caller's own data starts
     with "My" ("My requests", "My systems") where the admin portal has a screen of the same kind.
  4. A screen that shows one item is "*Item* details".
  5. The same shared screen in both portals ("Error page", "Page not found") has the same name in both.
  6. Sentence case, no punctuation.
- **Choosing a state name:** what differs on the screen in that state: a status from the status model ("Sent back"),
  "Empty", or "Default" when the screen has one state.
- Renaming a screen changes only its `screenName`. The toolbar's page and state ids stay, so a stored scenario keeps
  opening.

## Theme and language

- **One light theme** for every portal.
- **UI language and country are separate axes.** The UI language is EN / NL / DE. The country register variant
  (NL / BE / DE) reshapes the form and the identifier.

## Lists

- **One table for every list**, in both portals: `DataTable` in `portal-shared` (Storybook: Shared / Data table). A
  list brings only its columns and cells; the card, header, row height, hover, loading and empty states are the
  table's. Dashboard cards use its `compact` density.
- **A row that opens something opens from anywhere on the row**, and tints on hover. Its name is the one link or
  button for the keyboard and a screen reader. Controls inside the row (a checkbox, a link to something else, the
  ⋮ menu) keep working on their own.
- **Every search forgives how something is typed:** capitals, accents and spaces around the text make no difference
  ("liege" finds Liège). In register numbers, dots and spaces make no difference either.
- **A filled search field shows a ×**, which Tab reaches; Escape does the same. Both clear only the search, never the
  filters. In a menu, the first Escape clears the search and the next closes the menu. After the × or "Clear all" the
  cursor is back in the search field.
- **One ⋮ trigger for every row menu**: a small rounded square that greys on hover and while its menu is open.
  Stacked rows give the trigger a 44 × 44 px tap target.
- **Narrow:** the admin portal keeps its columns and switches to a narrower set. The participant portal stacks each
  row on a phone, with the name followed by its status chip on the first line and the ⋮ button centred vertically
  on the right. The chip can wrap after a long name.
  My systems keeps its columns on phones, with the system, status and menu in each row. The wider table also shows
  the validity dates.

## Status model — onboarding requests

> ⚠ **Status names pending final PO sign-off.** The names are in use, and the code uses them as enum values, but the
> PO has not confirmed them as final. A PO rename means a code and design round together, done in one go: that is the
> moment the join key changes.

A request has **exactly one status** at any moment: where it is in the process, and who has the ball. On top of that it
can carry **markers**, which do not change its place in the process. **Tabs** are saved views that group requests by who
has to act next.

### Statuses

The *owner* is the party that has to act for the request to move on. Upper case is the design's display vocabulary;
the code spells the same names in PascalCase (`Created · InProgress · SentBack · NeedsReview · Approved · Declined ·
Cancelled · Archived`) in `OnboardingRequest.Status` and the generated frontend types.

| Status | Owner | Meaning |
|---|---|---|
| `CREATED` | Applicant | The request exists but the account is not active yet (admin-invited or self-registered). **Exception:** a request submitted against the email of an existing, already active account sits in `CREATED` until that account's holder confirms or declines it (COMP-730). Confirming moves it to `IN PROGRESS`; declining moves it to `CANCELLED`. |
| `IN PROGRESS` | Applicant | The account is active; the applicant fills in the application and uploads documents. |
| `WAITING` | Signatory | **Milestone 2, not built, no enum value.** The application must be signed by someone other than the filler. |
| `SENT BACK` | Applicant | An admin returned the request with a question or a document request. It was submitted once already, and the admin's note travels with it. |
| `NEEDS REVIEW` | Admin | Everything is in; an admin must evaluate. The only status where the register team owns the work. |
| `APPROVED` | — | End state. The organisation becomes a participant in the register. |
| `DECLINED` | — | End state: the applicant is not acceptable. Keeps its reason and audit trail. |
| `CANCELLED` | — | Withdrawn before a decision, by the applicant from their application status page, or by an existing account holder declining a request made against their email ("No, this is not mine"). Stays visible in the applicant's list. The admin is notified; a fresh application can be started. |
| `ARCHIVED` | — | End state, admin only: the admin's **soft reject**. This applicant will not onboard now but may apply again later. Reached from any open status (`CREATED`, `IN PROGRESS`, `SENT BACK`, `NEEDS REVIEW`), never from `APPROVED`, `DECLINED` or `CANCELLED`. **Irreversible**: confirm before archiving; there is no un-archive. Deleting is a separate, confirmed action, legal only from `ARCHIVED`. |

### Flow

- Happy path: `CREATED` → account activated → `IN PROGRESS` → submitted → `NEEDS REVIEW` → evaluated → `APPROVED`.
- The one loop: `NEEDS REVIEW` → more information needed → `SENT BACK` → resubmitted → `NEEDS REVIEW`. The applicant
  edits directly in `SENT BACK`; resubmitting goes straight to `NEEDS REVIEW`, never back through `IN PROGRESS`.
- `NEEDS REVIEW` → not approved → `DECLINED`.
- Any live request → withdrawn by the applicant → `CANCELLED`.
- Any open request → by an admin, not proceeding for now → `ARCHIVED`.

### Where each status shows

- **Applicant, Application status** (participant portal): In progress, Sent back, Needs review, Declined, Cancelled,
  Archived. No Approved view (on approval the applicant becomes a participant) and no Created view (that is before
  activation).
- **Admin, Request details**: Created, In progress, Sent back, Needs review (documents path and eHerkenning path),
  Approved, Declined, Archived, and the review state **Rejected — sanction-list hit**. `WAITING` is milestone 2, not
  built.
- **Cancelled** requests also open in admin Request details. The code handles them there; the old contract's list did
  not name them.

### Markers

Markers sit next to the status pill and never replace it; a request can carry several. They are quieter than the
status: small tinted icons with a tooltip, in the table and on the detail card.

- **Overdue**: set automatically when a request has sat in the same status without activity beyond that status's
  threshold; clears on the next activity. Live requests only. Enables "Send reminder". **The threshold is set per
  status by the backend**; 7 days is only the fallback default, and a number in a design is illustrative. The designer
  may still reconsider how this rule works; until then the backend's per-status threshold is the current behaviour.
- **Flagged**: set by hand by an admin, with a reason, visible to every admin (for example: unreachable signatory,
  suspected duplicate). Stays until an admin removes it; recorded in the activity feed with who and why. Marks attention,
  never moves the request.

### Tabs

Four views over the same list, split by who has the ball. Every request is in **exactly one** tab, so the counts add up
to the whole register. Status filter and search work inside the selected tab.

| Tab | Contains | Why |
|---|---|---|
| Needs action | Needs review, plus any live request that is overdue or flagged | The admin's work list and landing tab. |
| Open | Created, In progress, Sent back (and Waiting from milestone 2) | Running requests to monitor, not to work on. |
| Recently closed | Approved, Declined, Cancelled, every one | The record of decisions. Nothing moves out of it by age. |
| Archive | Every `ARCHIVED` request | Long-term record: searchable and exportable, read-only apart from delete. |

"Archive" is the tab; `ARCHIVED` is the status. Keep the two apart in copy and keys.

- **Archived requests stay searchable and exportable.** Export is not built; search inside the Archive tab is not
  re-verified for this file.
- **The tabs are due to become filters** in the admin request list redesign (COMP-1957). That redesign keeps searching
  and exporting archived requests; the Archive tab itself is not a constraint on it.

## Identifiers and references

- **Request reference:** the first 8 hex characters of the request UUID, in monospace (`3c9f21ab`). No invented
  numeric references.
- **Business identifier per country:** NL the KvK number; BE the Ondernemingsnummer; DE register court + register type
  (HRA … GsR) + number, which together mint the EUID.
- The registry identifier is editable only while the request is `CREATED` or `IN PROGRESS`, and an edit is refused when
  another open request already holds that identifier. From `SENT BACK` on it is frozen, even though the other fields
  stay editable there.

## Errors, validation and availability

Applies to Public, the Participant Portal and the Admin Portal. The Auth pages are out of scope: Keycloak has its own
error pages, which we theme.

### Service availability: two levels

| Level | When | Treatment |
|---|---|---|
| **Service unavailable** (page) | A required service is unreachable, so the screen cannot render its data. | A full page inside the app shell: short apology, plain explanation, a **Retry** action, and where relevant a support or reference line. No partial data, no dead controls. |
| **Action failed** (inline or toast) | The screen works but one action fails (Submit, Save, Upload). | An inline error or toast at the action. **Entered data is kept** so the user can retry; never clear the form or bounce the user out. |

### Form validation

**Never silently disable Submit.** A disabled button with no reason does not say what is missing. Keep the primary
action reachable, and when it is pressed, validate and say what is missing:

- Most fields are required, so required fields carry **no mark**. Only optional fields say so: "(optional)" on the
  right of the label. No star, no legend line. Screen readers hear "required" through the field (`aria-required`).
- One field look for every form: the shared `FormField` component with `FIELD_CONTROL` (Storybook: Shared/Forms → Text
  fields). An invalid field gets a red border, a light red fill and its message under it in small red text.
- On Submit: an **inline error** directly under every required-but-empty or invalid field (above any hint text), and
  **focus moves** to the first problem. A **summary** of what still needs attention is only for forms longer than one
  screen; a short form like the public register has none.
- This stacks on top of format validation. Format validation asks "is this well-formed?"; this asks "is the required
  set complete?". The public register checks formats only: it does not check whether a KvK number is registered or
  whether the organisation or email already exists.

## Login and account

- **Two login pages**, both Keycloak-hosted: one for the participant portal and one for the admin portal. Both have
  “Forgot password”. The role is resolved after authentication, never on the login page.
- **The Auth pages theme Keycloak's standard page set** (`keycloak-theme/` is the base and the scope boundary); no
  bespoke pages. The set: Login (Default, Error: invalid credentials); Activate account / set password (Default, Error:
  invalid or expired link, Field error); Reset password (Default, Sent).
- **Force password reset** is the only part of a password reset that lives in the portals: the action in a user's ⋮ menu,
  its confirmation, and the amber key in Signals until the user has set a new password. Forgot password, setting the
  new password and the reset emails are Keycloak's. The action is disabled, with its reason in the menu, for the
  viewer's own account, an invitation not accepted yet, an inactive user and a user with an external login. The
  participant portal differs for inactive users: only one the association deactivated is disabled there, with “Deactivated by the association”. When it fails, the confirmation stays open, says that nothing changed and offers Try again.
- **After login, routing is role-aware.** An admin lands in the admin portal; an applicant or participant lands in the
  participant portal's shell.
- **One active organisation per session.** An account can be linked to several organisations. Keycloak's organisation
  picker asks a user with more than one organisation to choose at login; a user with one goes straight in. Switching
  organisation means signing out and back in; there is no in-session switch. The backend enforces the active
  organisation from the token's organisation claim, whatever picked it.

## Emails

One email per status transition. Each has one Default state, in a desktop and a mobile view.

1. Activate your account (self-registered → `CREATED`)
2. Register invitation (admin-created → `CREATED`)
3. Reminder: activate your account (to do)
4. Complete your application (account active → `IN PROGRESS`; primary action: complete and submit)
5. Reminder: complete your application
6. Application received (→ `NEEDS REVIEW`)
7. Application approved (→ `APPROVED`)
8. Application declined (→ `DECLINED`)
9. We need more information (→ `SENT BACK`)
10. Application cancelled (→ `CANCELLED`)

## Open with the PO

Not decided; do not design them as if they were.

- The final status names (see the warning above).
- The final set of decision attributes and checks per country, and the concrete list of checks that can never be
  overridden (see the admin file).
- De-duplicating several onboarding requests for one company: they can coexist in the queue until the PO decides.
- Reversing an end state, and four-eyes approval.

## Not designed yet

Agreed as a need, with no design and no build yet.

- **No access.** What a signed-in user sees when they have access to no organisation, and what happens when they lose
  access to the active organisation during a session (COMP-2195).
