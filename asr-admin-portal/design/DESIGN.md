# DESIGN.md — admin portal

Only what is particular to the admin portal: the agreements for screens only this portal has, and every deliberate
difference from the shared file, each with its reason. Read
[`bdi-core/portal-shared/design/DESIGN.md`](../../bdi-core/portal-shared/design/DESIGN.md) first; nothing here repeats it.

## Differences from the shared file

None. The admin portal follows the shared file in full. A difference added here states what departs and why.

## Review: Request details

Request details is **one status-driven screen**, not a page per status: the status decides which sections and actions
show.

### Country-specific steps in Design Preview

The German and French mock reviews have three steps: Organisation, Signatory identity and Signing authority.
Identity and authority record separate outcomes, even when they use the same evidence. Accepting Organisation
unlocks steps 2 and 3. Approval requires all three steps to be accepted.

The German and French examples use manual assessment of uploaded documents. The Dutch example uses the same
manual identity review with the KvK check in step 1. In the mock toolbar, choose `New - manual ID check` for
the Dutch 2026 flow or `New - Eherkenning` for the future eHerkenning route. Identification through an external
provider using NFC and selfie verification remains future work (FigJam comment 20, parked 2026-12-04).

- **eHerkenning settles steps 2 and 3** (FigJam comments 23 and 24, decided in the 2026-12-04 meeting): with a matched
  eHerkenning both are green by themselves, also while step 1 is still open, with the eHerkenning card as proof and no
  answer box: the administrator cannot overrule them. Backend ask: the evaluator verifies both decisions on a matched
  eHerkenning.
- **Step 2 is "Identiteit tekenbevoegde"** in every case (comments 19 and 21): we check the identity of the person
  allowed to sign, not of a contact person. The backend gaps for identity and French signing
are in the [COMP-1974 backend handover](comp-1974-backend-asks.md).

### Documents sorted by kind (step 0)

Shown in Design Preview as `New - documents to sort` (Dutch request); the other review states do not have it yet.
Sorting belongs to a **manual** review: the KvK fetch failed (no register extract) and the contact person did not use
eHerkenning but uploaded a power of attorney. The uploads stand in for the checks that could not run. A request whose
checks all worked has nothing to sort.

- **Every document gets one kind**: what the file *is* (register extract, articles, board resolution, other: exactly
  the participant's list), never which step it is for. The kind decides the review step it counts as evidence for. The kinds and
  their tag colours are the participant's own list (`bdi-core/portal-shared/src/lib/documentTypes.ts`); the backend supplies the
  real catalogue later.
- **Step 0 "Documenten controleren"** leads the review: a progress bar ("x van y met soort"), a chip "n zonder soort"
  and "Toon in het paneel", which filters the Documents panel to the documents without a kind. Steps 1 to 3 stay
  visible but greyed out, with no status pill, until every document has a kind, then open by themselves: no confirm button
and no done line; step 0 just turns green.
- **Tagging happens in the Documents panel**, inside each document card, with the same tag component as the
  participant's wizard: the tags above the page, and in the enlarged view, with no heading (the tags say enough; the
  question stays as the group's screen-reader label). Documents without a kind come first, as the list was when it
  loaded; only the first is open. Picking a kind changes nothing else: the card stays open and where it is, showing
  the picked tag and "Telt voor: …" (closing or moving it on a pick read as confusing). No "is nu <kind> · Ongedaan
  maken" line: step 0's progress already says how far sorting is, and undoing is just clicking the picked tag again.
  A closed card shows its kind as a tag, or "Geen soort" in red. Only the picked tag carries a tick.
- **Rename by double-click** on a document's name in the panel: the name turns into a field with the name selected
  and its extension kept; Enter or leaving the field saves, Escape cancels. A single click on the name does not fold
  the card. Backend ask: a write to rename a document (the mock keeps the name for this visit only).
- **Search and filter** in the panel for long lists: by name, and a Filter menu by kind, the step it counts for and
  who uploaded it; "x van y documenten" and Open all / Close all.
- **Proof per step is ticked, apart from tagging** (FigJam comment 17, 2026-12-04). Right above its answer box each
  step lists every document of the request, the applicant's and the administrator's, under "Bewijs voor deze stap ·
  x van y": one row per document, a checkbox and the document's kind tag carrying its own file name (the name the
  administrator gave it, else the file's). The documents whose kind counts for the step start ticked, plus the
  register extract where it proves the step and the power of attorney and ID copy on the identity step; the
  administrator may tick any other or untick one. Suggested documents come first; past three the rest folds behind
  "Toon alle n documenten", so fifteen files stay short. A long name ends in an ellipsis and shows whole as a tooltip.
  Accept stays off while nothing is ticked. Answered, the step lists only the ticked documents, read only. A tag
  click opens the document's modal. Component: `ProofDocumentList` (Storybook "Admin/Proof per step").
- **Accept again takes it back** (comment 18): on an accepted step, a click on the pressed Accept turns the step back
  to "In beoordeling", with its reason and ticks kept, so the administrator changes them and answers again. Not on the
  EUID's verdict, nor on a step eHerkenning settled. Backend ask: reopen a decision (the mock drops the answer and
  the judgements on its checks; the feed says "Beslissing heropend").
- **"Deelnemer-check"** (FigJam comment 1, 2026-12-04): "is the applicant already a participant?" is its own card at
  the very top of the review, above step 0, marked ✓ or ! rather than a number, so the steps keep theirs. Always
  shown: green "Geen deelnemer" when the number is free, orange "Al deelnemer" when it is taken. It never blocks:
  the administrator answers nothing on it and step 1 can still be accepted (a request may go ahead when the old
  registration is wrong). No link to the existing participant. It is no row of step 1. Toolbar state: `Already a
  participant`.
- **Automated checks** are not part of the review: their own white card above "Beoordeling", folded shut: "Automatische controles", the fetch date, and a
  red pill counting the checks that failed. Folded open, one line per check (what, value found, status). When the KvK
  fetch failed, the register's checks read "Ophalen mislukt". Still open: the KvK card in step 1 says the same, so
  the screen shows that twice.
- **A finished step stays open.** No folding: once an answer completes a step, the page glides down to the next step
  still waiting for an answer.
- The step bodies are otherwise the existing review's.

### Requests as the wizard sends them

- Three requests stand in the mock as the participant wizard sends them, one per country: **Rotterdam Trade B.V.**
  (NL), **Scheldt Freight NV** (BE) and **Rhein-Kontor Logistik GmbH** (DE). The applicant went the document route,
  tagged every upload, signs herself and added a copy of her ID. Both portals show them: the participant under her
  requests, with her documents; the administrator in the queue. The two mocks keep their own data, so this is the
  same request seeded twice (real data across portals is for later).
- **Step 0 only when a document has no kind.** The wizard asks a kind for every upload before Next, so a request it
  sent has none open and the review starts at step 1. Step 0 shows when a document arrives without a kind (one an
  administrator uploads, or the `New - documents to sort` state), and stays once the last kind is given.
- **The ID copy has its own slot**, like the power of attorney: never sorted, shown as a grey "ID-kopie" tag on the
  identity step, or on the signing step where the country has no identity step (Belgium).
- **Signing herself on documents**: "Ondertekenaar is bevoegd" rests on the documents whose kind shows who may sign,
  "Via de documenten die tekenbevoegdheid aantonen.", without the eHerkenning and Machtiging rows.

### Organisation step: what the applicant entered

- **"Ingevuld door de aanvrager"** uses the same field labels as the participant wizard's step 1 ("Uw gegevens"),
  in the same order: Land, Handelsnaam, Straat, Huisnummer, Toevoeging, Postcode, Plaats, Website. Each row is one
  field the applicant typed, as stored.
- The wizard's **KvK-gegevens** (KvK-nummer, Statutaire naam, Adres volgens de KvK) are not repeated here: the
  register extract right above already shows them. The wizard's **Contact** group lives in the "Contactpersoon"
  block.
- **No name check.** The statutory name comes from the register and cannot be changed; the trading name is free
  text. The review never compares the two: no "Bedrijfsnaam komt overeen met het register" check, no "Naam komt
  overeen met de aanvraag." line under "Controle uittreksel", and no name row under "Automatische controles". The
  screen hides the service's `register.name-match` check; the backend can drop it (see the
  [backend handover](comp-1974-backend-asks.md)).

### Decision attributes

- The review panel shows one card per **decision attribute** the country declares (a Boolean Attribute Id, such as
  `valid-registered-company`). Each card has a status pill (Verified / To review / Rejected) and lists the **checks**
  that back it, each marked ✓ (good), ✕ (not good) or ? (not yet reviewed). The pill rolls up from those checks.
- The admin answers each attribute; the answer is stored as an Onboarding Decision Attribute.
- Attributes backed by identity and authorisation checks adapt to the verification method: eHerkenning shows
  "Validated through eHerkenning"; documents show the manual ID and authorisation checks.
- Which attributes and checks a country declares is for the PO to decide. The four cards of the first design were
  illustrative.
- The applicant is not asked for right-fit context. (The old contract named a right-fit review attribute; no such
  attribute is declared in the code.)

### Decision: overridable and non-overridable checks

The decision is Approve / Decline / Send back. A check that blocks approval comes in two kinds, and they are different
gates, not two strengths of warning (the glossary's **Severity**):

| Severity | Behaviour | Example |
|---|---|---|
| `BLOCKS` | Overridable. Approve stays available; the admin gives a reason, recorded in the audit trail. | A check whose evidence is not yet verified. |
| `BLOCKS_TECHNICAL` | Never overridable. Approve is blocked, and a prominent blocking banner on Request details states the reason. Decline, Send back and Archive stay available. | An identifier already held by an active participant. |

- The blocking banner is visually heavier than the Overdue and Flagged markers and than an overridable warning, and
  cannot be mistaken for them.
- Which checks are `BLOCKS_TECHNICAL` is set per country with the developers and the PO.

## Request list

_COMP-1957, awaiting PO sign-off. Replaces the four tabs (Needs action, Open, Recently closed, Archive) and the
ACK/NACK quick filter once the PR is approved._

One list of onboarding requests with filters, in the admin portal. Approved requests never show here: they are
participants, found under Participants (COMP-1994). The list opens unfiltered.

**Responsibility (2026-11-17, COMP-1957).** Status alone determines who must act. The **Action with** column
(Dutch: **Aan zet**) and optional filter offer only **You / Applicant** (Dutch: **Jij / Aanvrager**), displayed as small tinted labels: accent blue for You, teal for Applicant.
You addresses the administrator viewing the list; it does not imply personal assignment.
Needs review waits on the administrator; Created, In progress and Sent back wait on the applicant. Declined,
Cancelled and Archived wait on nobody and show a dash. Overdue requests remain with the applicant; a reminder does
not transfer responsibility. Every request in Needs review requires the same full assessment, regardless of check
outcome. Check results support assessment inside request details; they do not create list categories or priority.
This supersedes the outcome-based Next step column/filter and the five check-outcome KPI cards; both are removed.

**Status KPI cards (2026-11-17).** Four cards use the shared admin-list card component, with the same status chips as the table: Needs review, Created,
In progress and Sent back. Each shows the count in that status within the current search/import/result scope and
other filters, ignoring Status and Action with. Clicking a card selects that status in the existing Status filter
and clears Action with so it cannot hide the selected stage. Clicking the selected card clears Status. Other filters
remain in place. There is no separate KPI filter; selecting one status in the menu highlights its card too.
Closed statuses remain available in the Status menu. Cards convey process stage, never check outcome or approval
readiness. They show a dash while loading and zero when empty.

**Filters.** One button each, with a count badge, in this order: search, Status (grouped In review / Open / Closed),
Action with, Signals (New, Flagged), Country, Date, Reminder. Status is the main process filter; Action with is a
shortcut derived from the same statuses. Search works together with every filter. Each active filter shows as one
removable chip ("Status: In review +2"; the full list on hover or focus), plus "Clear all". The counts in a menu
ignore that menu's own filter.

- **Date** filters on Submitted (a request not submitted yet uses its created date) or Updated; any time, last 7
  days, last 30 days, one day, or a custom period. Both ends count, in whole calendar days: "last 7 days" starts at
  the beginning of the day 7 days ago.
- **Country** lists the countries in the list, and **Unknown** last when a request has none, so ticking countries
  never makes such a request unreachable.
- **Reminder**: ever sent, last 7 days, more than 7 days ago, never sent. Only requests that can get a reminder: In
  progress or Sent back (COMP-1517).
- **Recently closed and Archive** are the Status filter (Closed group), with Date for "recent". A closed request
  waits on nobody, so ticking a closed status switches Action with off (its chip goes), and the counts next to the closed
  statuses leave Action with out. This keeps closed requests reachable when the responsibility shortcut is active.

**Reminders.** Only In progress and Sent back requests get one (COMP-1517), at any time; a Created request does not,
so an overdue one keeps waiting on the applicant. The Reminder column shows how long ago the last one went out. A bell
on the row and the bulk action send it. Without an applicant email nothing is sent and the bottom bar says so ("No
email address known for …", or "· 2 without an email address" after a bulk send). A bulk action on a mixed selection
acts only on the eligible rows; the button shows that number when it is fewer than the selection. Bulk Send reminder
asks first: the confirmation says how many get a reminder and names, under "No email address, so no reminder", each
selected request without one (five names, then "and n more"). When none of the selection can get one, it says so and
offers **View requests** instead of Send. If requests were skipped for a missing email, the notice
also offers **View requests** and stays until dismissed or opened. This shows only those skipped requests in the
existing table, with a removable **Reminder: Missing email address** chip. Other filters are put
aside so they cannot hide the result; removing the chip restores them. Clear all removes every filter. The scope survives a visit to request details and back. This replaces the earlier
drawer proposal and supersedes the count-only result for missing-email skips. All unsuccessful action notices in
the request list use a white bell in a red circle (replacing the small exclamation mark); successful notices keep
their tick in a green circle.
The reminder from the detail page is a follow-up story.

The list currently checks the intake email (`applicantEmail`), a stand-in: the reminder recipient in COMP-1517 is the
requestor's current verified account email. **Backend ask:** report reminder availability and a per-request reason
when that email is unavailable, so this result identifies the actual requests that could not receive a reminder.

**Status guide.** "View status guide" opens a drawer from the right: Statuses, Action with (You / Applicant), Signals.

### Status chip colours

The colour authority is [Statuses & Tabs - Proposal.dc.html](<../../asr-participant-portal/design/2026086-Onboarding-Associatieregister/Statuses & Tabs - Proposal.dc.html>),
explicitly selected by the designer over the later admin exports' grey treatments. Created and In progress use
accent blue (`#2f3ee0` on `#eef0fe`); Sent back uses purple (`#7a4fbf` on `#f3ecfb`); Needs review uses amber
(`#a86400` on `#fdf1dd`). The shared chip applies these colours in KPI cards, table rows, filters, the status guide
and detail headers. Labels keep their text so meaning does not rely on colour alone.

### Markers

In the request table, markers have their own column immediately after Organisation. On request details they sit beside the status chip.

- **New** — a request in Created that nobody has handled yet: never changed, flagged or reminded. Shown in the
  Markers column with the other markers (COMP-1957, awaiting PO sign-off). Backend ask: the backend stamps the last-changed date on every
  save, a reminder and a flag included, so this needs a separate "first handled by an admin" date before it works on
  the real stack.

## New request

New request has **two modes on one screen**: a single form, and bulk upload. Bulk upload is not a screen of its own.

Bulk upload has two distinct failures, each with its own message:

- **Wrong file format.** Reject the file with a message naming the accepted format: **`.xlsx` only**. `.csv` is not
  supported (settled under COMP-740); adding it would be a backend feature first. No rows are processed.
- **Valid format, content that cannot be imported.** Report per row **what** is wrong: row number, field and reason, so
  the admin can fix the sheet and upload it again. The import is blocked until every row is resolved; there is no
  partial import.

The import's progress and outcome states (importing / imported / import failed / outcome unknown, COMP-1597 and
COMP-1766) are a **proposal**, not yet an agreed design.

## Participants

- A participant is **Active ⇄ Suspended**, reversible. The terms are **Suspended** and **Reactivate**, never
  "Deactivated".
- Suspending pauses the participant's access and **cascades to its systems**: they are suspended with the reason
  "participant suspended". The participant is told by email.
- **Reactivating does not reactivate the systems**: an admin reactivates them by hand (milestone 1).

### Participant details

_Design proposal, awaiting PO sign-off._

One page that scrolls, no tabs. Blocks, labels and buttons are the request details' own (section card, data card,
document card, activity timeline).

- **Order.** As on the request review: people, systems, then company details and registration side by side, then
  activity run down the left (the two cards stack until each has room for its pills); the documents sit on the right.
  Identifier checks show as pills lined up at the card's right edge; the participant id is shortened, whole on hover. A bar between the columns lets the admin drag the split
  (kept in the browser, double click resets); the left column never gets narrower than its two tables need.
- **People** uses the shared users table and detail modal. A user's row shows their name, email, account and contact
  roles, status and last sign-in. Contacts without an account show a dash for status and have no menu. Clicking a
  row opens the person's details. Account activity appears below the details in the same modal. Inactive users
  stay on the users page. The ⋮ menu has the users page's support
  actions plus Resend invitation (invited only) and Revoke access (this participant only, reason required).
- **Systems**: active and suspended first, archived under an "Inactive" line. ⋮ per system: suspend or lift with a
  reason, view activity, open in the systems list. A row or its View activity action opens the shared details
  modal, with the audit trail below the details. While the participant is suspended, lifting is off.
- **Documents** use the review's document card, open by default, with what each proves and its note count; opened,
  the page and the notes from onboarding. The register extract is not listed: it is register data, shown on the
  registration card.
- **Activity** shows the five newest events, then the shared "Alles tonen (n)" toggle under the list (ShowAllToggle).
- **Registration** is headed by the register's extract, as in the review: logo, date, status, and Fetch again. The
  fetch reports in the bottom pill (busy, done, failed); there is no separate reassessment page.
