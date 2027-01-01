# DESIGN.md — participant portal

Only what is particular to the participant portal (and the Public register it serves): the agreements for screens only
this portal has, and every deliberate difference from the shared file, each with its reason. Read
[`bdi-core/portal-shared/design/DESIGN.md`](../../bdi-core/portal-shared/design/DESIGN.md) first; nothing here repeats it.

## Differences from the shared file

A difference added here states what departs and why.

- **Switching organisation in the session.** The shared file says switching means signing out and back in. The org
  chip switches in the session instead (see Two phases, one shell), as built under COMP-2032: someone who works for
  several participants should not have to sign in again to change. The shared file still needs to follow, or this
  needs to go back; not decided.

Differences from the **admin portal**, each with its reason:

- **Deactivate keeps its button pressable.** The admin portal's reason dialogs (Revoke access, Suspend, Terminate)
  disable their confirm until a reason is typed. Deactivate user follows the shared form validation rule instead
  (never silently disable Submit): pressed without a reason, it says so under the field and moves focus there.

## Two phases, one shell

- The portal has an **onboarding phase** (actor: Applicant) and a **self-service phase** (actor: Participant).
- Both phases share **one topbar and sidebar**. The sidebar is hidden when the account holds no accepted organisation;
  otherwise it shows Overview / My organisation / My systems / Users.
- **Requests** is an icon in the topbar, not a sidebar item, shown the same way in both phases. A pending request may
  not belong to an organisation that exists in the register yet, so it cannot live in the organisation-scoped sidebar.
  Its badge counts only **Sent back** requests and requests awaiting the account holder's confirmation, never In
  progress or Needs review.
- A request made against an existing account's email opens a **confirmation popup that cannot be dismissed**.
  "No, this is not mine" sets the request to Cancelled, and it stays in the list. Accepting goes to the list's normal
  state.
- The account menu holds the language switch (EN / NL / DE), Log out and the versions.
- The active organisation shows as a chip in the topbar. With several organisations it opens a list to switch in the
  session (a difference from the shared file, see above); with one it is a plain label.
- **A participant where the person's access was deactivated** stays in that list, greyed out, with no status chip: a tooltip on hover or focus says the person's access there was deactivated (never the reason). Choosing it
  opens the **No access** page instead of the organisation; the portal never opens in it on its own. _Proposal,
  pending the PO's answer to Q40._
- "New application" always opens the public registration form. There is no registration inside the portal.

## Public register

- One form per country variant (Netherlands, Belgium, Germany), with format and required-field errors. In the German
  variant the register court, register type and number together mint the EUID.
- After submitting, the confirmation page has **no "open the activation email" button**: the portal cannot open
  someone's mailbox.

## Application wizard

Three steps: 1 Your details, 2 Verification, 3 Complete your application.

- **Per-step validation.** Each step validates its own required fields on its **Next** (Step 3's Submit is its Next),
  with the shared pattern: inline errors, a summary, focus on the first problem.
- **Forward is gated, backward is free.** A step cannot be reached until every earlier step is complete; going back is
  always possible.
- **Verification is Step 2's completeness**, so it gates Step 3 and Submit. Step 2's Next stays enabled: pressed without
  verification it stays on Step 2, shows "Complete verification above to continue." and moves focus to the verification
  options. The Step 3 tab in the rail stays unavailable until verification is on file.
- **Verification** offers eHerkenning and document upload. The **German variant is upload only**, single column, no
  eHerkenning. Uploads accept PDF, max 10 MB. An upload returned with a note shows a "Needs replacing" tag and border
  on that slot.
- **There is no step meter** ("N of 3 steps") and no completed-step count: the numbered rail is the only progress cue.
- The wizard asks **no right-fit questions** (nature of the organisation, reason for joining).
- Business type "other" asks for no free-text context.
- **Sent back:** the register administrator's note shows at the top of the wizard ("Note from the register
  administrator"); the applicant edits in place and resubmits to Needs review. An applicant whose terms signature was
  rejected lands on Step 2 from the note's terms link, with a verify-first sentence, when no verification is on file.
- **Changed terms:** the applicant signs the terms that are valid when they submit or resubmit. If new terms were
  published before a sent-back request is resubmitted, the old signature no longer counts: "sign again" is in the list
  of the sent-back message, and the terms card on Step 3 says that the terms changed. A request that is already in
  Needs review stays valid with the version that was signed; it is never sent back only because the terms changed.
- **Step 3, document route:** keep the verification outcome in the summary list. Show each uploaded file below it
  as an open, full-width document card, with filename and read-only type above the inline preview. Cards fold and
  offer Enlarge, using the admin document preview pattern. Who signs is left-aligned in the same section: the
  applicant's ID copy has its own preview and a pending-check line; an invited signatory shows their name and the
  address the invitation was sent to.
- **After Submit** the applicant lands on the updated **Application status** screen (Needs review).

## Requests and application status

- An application card shows the organisation, a status chip, the request reference and the date. An applicant may hold
  several applications at once, so the reference and date tell them apart.
- **Application status** shows In progress, Sent back, Needs review, Approved, Declined, Cancelled and Archived (no
  Created: that is before activation). An approved request stays in the Requests list and opens on this page like any
  other status (COMP-1944).
- **Activity** on a request (ActivityCard, below Documents) lists every automatic register check, newest first: what we
  asked and what came back, in the applicant's words, with the register's answer under it. Only the checks, no other
  events. Five show first, then "Alles tonen (n)". A line about a trade register that answered with details opens them
  in the evidence details modal, headed by the register and the date, without the reviewer's badge and source. The dot is
  green when the register agrees, amber when it differs, has no entry or has struck the organisation off, and
  grey when it gave no answer: that is not the applicant's fault, so never red. No checks, no card.

## Signatory invitation

- **Who signs** opens Step 2 as radio cards: "Ik teken zelf" or "Iemand anders tekent". Someone else gets a name and
  email address and an invitation; one signatory at a time.
- **Only the signatory signs and submits.** Once the requestor invited someone, the requestor's Step 3 never shows the
  terms or Submit, whoever did the verification; it only finishes and leads to the status page.
- **Resend and "Ik teken zelf"** each ask a confirm first: the current invitation stops working, and a replaced
  signatory loses all access to the request. Resend asks for the email address again; the same address keeps access.
  The requestor can replace the signatory until submission, also after they accepted. In review the request is
  frozen: no signatory actions.
- **An expired invitation** locks the invite fields, the send button reads "Uitnodiging verlopen", and "Opnieuw
  versturen" becomes the primary action, without a confirm.
- **Two people, status page first.** The signatory's list row, and both people's row when sent back, open the status
  page. "Ga verder" there leads into the wizard.
- **Betrokkenen** card on the status page: each person's name, role and email address, and the signatory's invitation
  chip (open, accepted, expired). Hidden when nobody was ever invited, or the request is cancelled.
- **Revoked signatories** (requestor only): below the current people, quiet rows with an "Ingetrokken" chip and why
  and when ("Vervangen op …", "Geweigerd op …"), newest first. Two show; the shared "Alles tonen (n)" toggle
  (ShowAllToggle, under the list, with a caret) opens the rest. One state for replaced and refused.
- **While the requestor waits**, "Aanvraag inzien" is the quiet (secondary) button: the requestor may still correct
  the details, but Step 3 never offers them the terms or Submit. "Ga verder" stays where they really continue. "Opnieuw versturen" and "Ik teken zelf" sit under the
  signatory's row and ask their confirm right there, so the page stays put. Resend's confirm holds name (filled in)
  and email (empty) and sends; "Ik teken zelf" then opens Step 2 with the switch made, to verify. An expired
  invitation makes "Ga verder" primary.
- **The signatory cannot cancel; they refuse.** Their status page footer has "Ik teken niet" instead of "Aanvraag
  annuleren", while the request is theirs to finish (open or sent back), never in review. A confirm says they lose
  access and the requestor is told. They then lose access: the request leaves their list, and an old link lands on
  the withdrawn dead-link page. The request stays open: the requestor's page says "{name} tekent deze aanvraag niet"
  with "Ga verder" primary, and they pick someone else (or themselves) in Step 2.
- **Nobody changes the proposed admin**: it is always the requestor. The story conflicts on this; open with the PO.
- **The invitation link** lands the signatory in the wizard, Step 1, with the "Uitgenodigd door" card: a first visit
  is for doing the work and needs the context. Later visits from the list go to the status page first.
- **Dead invitation links** land on a bare page. Expired: "Stuur mij een nieuwe link" sends a new link to the same
  address, then the message says it went and takes focus. Withdrawn (replaced, or they refused): "U heeft geen
  toegang meer tot deze aanvraag", no button, only the requestor decides who signs.

## Self-service

- **Information request** (_design proposal, awaiting PO sign-off_): when an admin asks for information in a
  reassessment, the home page shows it at the top, in the blue box every message from the administrator has (AdminMessage). A sent-back request's status page shows its
  note in the same box.
  "Beantwoorden" sits at its right, on mobile under the text. It opens a modal with the same blue message and a required
  answer. The upload shows only when the admin asked for a document; then one PDF and its document tag are required, in
  the wizard's own document row (DocumentTagRow). Once sent, the message goes. The participant sees nothing else of a
  reassessment.
- **My organisation** is one page. Its header shows the organisation name, status, country and active-since
  date. A full-width attention banner appears only when something needs attention, keeps the oldest verification
  date and links to Identification. Company details, Identification and Contacts form the left column; Documents,
  including the terms of participation, form the right. On narrow screens, Documents follows the details. The page
  uses the admin participant detail page’s shared cards. A participant admin or signatory changes the trading name,
  address and website right in the company card; everyone else reads it. The terms show acceptance and date, never the signatory’s name.
- **Address field** (My organisation and wizard Step 1): one search field. The separate address fields open under it
  when the search finds nothing, or when typed text is left without a pick; what was typed stays in the search field.
- **Systems**: a system is **Active ⇄ Suspended** (reversible) or **→ Archived** (terminal, irreversible, confirmed and
  logged, like an archived request).
- **Suspended participant**: the whole self-service phase is read-only. Editing My organisation and adding, suspending
  or archiving a system are disabled, and every system shows Suspended.
- **Users** shows one table for every role, with search, a Role filter and sortable Name and Joined columns, newest first.
  Every role sees the active users and the invitations (open, expired and revoked), with the Status column and filter.
  Only the participant admin also sees inactive users, Signals and Invite user, opens User details and acts on a row.
  A **signatory has the same rights** as a participant admin, so everything this file says the participant
  admin sees or does on Users holds for a signatory too. Only the participant admin role counts for the last-admin
  rule.
  An invitation expires after 7 days. An invitation that is not accepted has the chip Invited, Expired or Revoked, and
  stays in the list; accepted, it is simply the user. The signal for inactive users shows the deactivation date and
  reason on hover or focus. The viewer's row says
  “You”. When it is the only row, a “No other users yet” note takes the place of search and filters. Rows stack when
  the table is narrow.
- **User details** opens when a participant admin clicks a row. The read-only modal is vertically centred, with
  the standard width (`max-w-modal`) on desktop and full width on mobile. It uses a grey surface throughout
  (`bg-canvas`), with no header border. Its header shows the name
  (“You” for the viewer), status chip and close button. On mobile, email and role appear only in DetailsCard,
  with the viewer's full name included when the header says “You”. On desktop, email and role also appear in
  the header. The close control is the only action inside: the user's actions stay in the row ⋮ menu, one dialog
  per action. `?user=<id>` opens it. The association admin has the audit log.
  DetailsCard holds the facts (name, email, role, status). Below it an **Activity** block (ActivityCard) shows the
  user's fixed moments, newest first: Invited (by whom) or Set up during onboarding, Invitation accepted, expired or
  revoked (by whom), and only
  the **last** Deactivated (by whom, with the reason; by the association: “Association”, without its reason) or Reactivated (by whom, with the reason if one was given), and Password reset forced while that reset is open. That line never says by whom: it can be someone at another organisation. It is not a change history: role
  changes and earlier deactivations never show, because only the association admin keeps an audit log. The joined
  date stays the first one.
- **User actions** are in the row ⋮ menu. Active users have Change roles and Deactivate, open invitations have
  Resend and Revoke, expired ones only Resend, revoked ones only Invite again, and inactive users have Reactivate. Force password reset shows for every user. Each action opens at most one ConfirmModal, directly from the menu.
  `?deactivate=<id>`, `?reactivate=<id>` and `?passwordReset=<id>` open that confirmation.
- **Force password reset** follows the shared rules (shared `DESIGN.md`, Login and account), with the admin portal's
  texts. Its confirmation always says that the reset applies to the whole account, at every organisation. It does not
  name them, as the admin portal does: a participant admin does not see where else someone has access. An inactive
  user can be reset when a participant admin deactivated them, because their account still works elsewhere. When the
  association deactivated them, the action is disabled with “Deactivated by the association”. The amber key and the Activity
  line of an open reset show for inactive users too. A reset can be forced again while one is open.
- **Deactivate** takes a user's access to this participant away, not their account: they can still sign in, and keep
  their other participants. The confirmation says they lose access to this participant within a few minutes (the
  login token runs out, 10 minutes at most) and get an email, and that only participant admins and signatories see
  the reason. It asks a **required reason, at most 200 characters**, with
  a count under the field. Deactivate stays pressable; pressed without a reason it says "Enter a reason" under the
  field. The reason is kept on the user: the Signals mark and the details show it. The email and the No access page
  never do. The viewer and the last active participant admin cannot be deactivated.
- **Reactivate** asks an **optional reason**, at most 200 characters, with the same field as Deactivate. The details
  show it when it was given. The confirmation says the user gets access again with their current roles and gets an
  email. An inactive user has no role change: reactivate first. When the association deactivated the user,
  Reactivate is disabled with “Deactivated by the association”.
- While the participant is suspended, Invite user is hidden and every row action is disabled, with "Not available
  while your organisation is suspended" as its reason.
  Change roles opens with the current roles ticked and says what changes and that the user gets an email.
  Change my roles in the participant admin's account menu opens the same dialog on Users. The last active participant
  admin keeps the admin role ticked and locked with a reason, can change their other roles, and cannot be deactivated.
  A dark ActionNotice confirms each completed action.
- **Invite user** opens the confirm modal with full name, email address and **one role**, picked from radio cards with
  one line per role; a participant admin adds more roles later with Change roles, which uses checkbox cards and
  requires at least one role. Send shows validation under the relevant field. Resend and Invite again in the row
  menu open this same modal, same title, with the invitation's values filled in so the admin can correct the address. Resending an open invitation says that the old link stops working. Sending closes the modal, adds or
  replaces the Invited row at the top of the default list and shows the dark ActionNotice. An address that is already
  a user's is refused under the field. An address that was invited before (open, expired or revoked) says in orange
  "This person is already invited, send again?" while typing, and the button becomes Send again: the admin does it right there and is never
  sent to the list. Empty fields fill in from the earlier invitation, and empty again when the address changes; typing that person's name fills in their
  address. It renews the same row, so nobody is listed twice. Resend and Invite again refuse someone else's invited
  address with "Already invited". A **deactivated user's** address says
  "This person is deactivated, reactivate?", the roles go and the button becomes Reactivate: they get their access back with
  the roles they had, because an invitation would not do that. When the association deactivated them, the address is
  refused with “Deactivated by the association”.
- **A colleague's dead invitation link** (expired, revoked or replaced by a newer one) lands on one bare page: "This
  invitation link no longer works" and "Contact the person who invited you." It has no new-link button, unlike the
  onboarding signatory's: only a participant admin sends invitations.
- **The line under the title** says "Users and invitations of {organisation}" to every role.
- **No access** is a bare page, like the dead invitation links: "You no longer have access to {participant}" and
  "Contact a participant admin of {participant} if you need access again." It never says why. The action is
  Back to the start when the person can still open another participant, and Log out when none are accessible.
  It covers a deactivated access only; what someone with no organisation at all sees is still open in the shared file.
  Choosing a deactivated participant in the switcher opens it. When none of a person's participants is left open
  (their only one was deactivated), sign-in lands on it straight away. It speaks the person's language, like every
  signed-in page.

## Emails

Sent by the register with the shared email layout. Neither carries the reason. `{participant}` is the participant's
legal name, `{roles}` the user's roles in the reader's language. Written here because emails have no design home in
the repository now beyond the frozen dated folders; the templates live in `asr-service`.

**Access deactivated** (to the user, on Deactivate)

| | Subject | Body |
|---|---|---|
| en-GB | Your access to {participant} has been deactivated | Hello, a participant admin of {participant} has deactivated your access to {participant} in the association register. You can no longer see or manage anything for {participant}. Your account stays, and so does your access to any other participant you belong to. If you think this is a mistake, contact a participant admin of {participant}. |
| nl-NL | Uw toegang tot {participant} is gedeactiveerd | Goedendag, een beheerder van {participant} heeft uw toegang tot {participant} in het associatieregister gedeactiveerd. U kunt voor {participant} niets meer inzien of beheren. Uw account blijft bestaan, net als uw toegang tot andere deelnemers waar u bij hoort. Denkt u dat dit een vergissing is, neem dan contact op met een beheerder van {participant}. |
| de-DE | Ihr Zugang zu {participant} wurde deaktiviert | Guten Tag, ein(e) Teilnehmer-Admin von {participant} hat Ihren Zugang zu {participant} im Assoziationsregister deaktiviert. Sie können für {participant} nichts mehr einsehen oder verwalten. Ihr Konto bleibt bestehen, ebenso Ihr Zugang zu anderen Teilnehmern, denen Sie angehören. Wenn Sie glauben, dass es sich um einen Irrtum handelt, wenden Sie sich an eine(n) Teilnehmer-Admin von {participant}. |

**Access reactivated** (to the user, on Reactivate)

| | Subject | Body |
|---|---|---|
| en-GB | Your access to {participant} has been restored | Hello, a participant admin of {participant} has reactivated your access to {participant} in the association register. You can sign in and work for {participant} again, with your current roles: {roles}. |
| nl-NL | Uw toegang tot {participant} is hersteld | Goedendag, een beheerder van {participant} heeft uw toegang tot {participant} in het associatieregister weer geactiveerd. U kunt weer inloggen en voor {participant} aan de slag, met uw huidige rollen: {roles}. |
| de-DE | Ihr Zugang zu {participant} wurde wiederhergestellt | Guten Tag, ein(e) Teilnehmer-Admin von {participant} hat Ihren Zugang zu {participant} im Assoziationsregister wieder aktiviert. Sie können sich wieder anmelden und für {participant} arbeiten, mit Ihren bisherigen Rollen: {roles}. |
