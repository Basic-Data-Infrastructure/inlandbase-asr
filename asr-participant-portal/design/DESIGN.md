# DESIGN.md — participant portal

Only what is particular to the participant portal (and the Public register it serves): the agreements for screens only
this portal has, and every deliberate difference from the shared file, each with its reason. Read
[`bdi-core/portal-shared/design/DESIGN.md`](../../bdi-core/portal-shared/design/DESIGN.md) first; nothing here repeats it.

## Differences from the shared file

None. The participant portal follows the shared file in full. A difference added here states what departs and why.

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
- The account menu holds the language switch (EN / NL / DE) and Log out.
- The active organisation shows as a chip in the topbar; its popover offers "Sign out to switch" (see Login and account
  in the shared file).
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

- **My organisation** is one read-only page. Its header shows the organisation name, status, country and active-since
  date. A full-width attention banner appears only when something needs attention, keeps the oldest verification
  date and links to Identification. Company details, Identification and Contacts form the left column; Documents,
  including the terms of participation, form the right. On narrow screens, Documents follows the details. The page
  uses the admin participant detail page’s shared cards. There are no edit controls; editing is a later step. The
  terms show acceptance and date, never the signatory’s name.
- **Systems**: a system is **Active ⇄ Suspended** (reversible) or **→ Archived** (terminal, irreversible, confirmed and
  logged, like an archived request).
- **Suspended participant**: the whole self-service phase is read-only. Editing My organisation and adding, suspending
  or archiving a system are disabled, and every system shows Suspended.
- **Users** shows one table for every role, with search, a Role filter and sortable Name and Joined columns, newest first.
  The participant admin also sees invited and inactive users, the Status column and filter, Signals and Invite user.
  An expired invitation keeps its Invited chip. Its signal shows the expiry date on hover or focus, like the signal for
  inactive users shows the deactivation date and reason. Everyone else sees active users only. The viewer's row says
  “You”. When it is the only row, a “No other users yet” note takes the place of search and filters. Rows stack when
  the table is narrow.
- **User details** opens when a participant admin clicks a row. The read-only modal is vertically centred, with
  the standard width (`max-w-modal`) on desktop and full width on mobile. It uses a grey surface throughout
  (`bg-canvas`), with no header border. Its header shows the name
  (“You” for the viewer), status chip and close button. On mobile, email and role appear only in DetailsCard,
  with the viewer's full name included when the header says “You”. On desktop, email and role also appear in
  the header. The close control is the only action inside. `?user=<id>` opens it. The association admin has the audit log.
- **User actions** are in the row ⋮ menu. Active users have Change roles and Deactivate, invitations have Resend and
  Revoke, and inactive users have Reactivate. Each action opens at most one ConfirmModal, directly from the menu.
  Change roles opens with the current roles ticked and says what changes and that the user gets an email.
  Change my roles in the participant admin's account menu opens the same dialog on Users. The last active participant
  admin keeps the admin role ticked and locked with a reason, can change their other roles, and cannot be deactivated.
  A dark ActionNotice confirms each completed action.
- **Invite user** opens the confirm modal with full name, email address and roles. Invite and Change roles both let
  people combine roles using checkbox cards with one line per role, and require at least one role. Send shows
  validation under the relevant field. Resend opens the same form with the invitation's values filled in so the
  admin can correct the address. Sending closes the modal, adds or
  replaces the Invited row at the top of the default list and shows the dark ActionNotice.
