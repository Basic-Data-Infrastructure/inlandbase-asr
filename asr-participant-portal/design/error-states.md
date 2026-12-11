# Error & validation model — cross-cutting (EP01)

The shared error, availability and validation patterns across the products.
Product READMEs **reference** this file instead of redefining these patterns, the
same way they reference `status-model.md`. Where a product needs a variant, it
notes the delta in its own README and points here for the base.

_Source: dev feedback & decisions, 2026-08-20 session; decisions recorded in
`CONVENTIONS.md` + `status-model.md` context. In use from the next delivery._

## 1. Service availability (two levels)

When something the user relies on is down, we distinguish **the whole service
being unreachable** from **a single action failing** — they need different
treatments so the user never loses work.

| Level | When | Treatment |
|-------|------|-----------|
| **A — Service unavailable (page)** | The backend / a required service is unreachable, so the screen cannot render its data at all. | A full **Service unavailable** page inside the app shell: short apology, plain explanation, a **Retry** action, and (where relevant) a support/reference line. No partial data, no dead controls. |
| **B — Action failed (inline / toast)** | The screen is fine but **one** action fails (e.g. Submit, Save, Upload). | An inline error or toast next to / above the action. **Entered data is preserved** so the user can retry — never silently clear the form or bounce them out. |

- Applies to **Public**, **Participant Portal** and **Admin Portal**.
- **Out of scope:** the **Auth / Keycloak** pages — Keycloak has its own
  hosted error pages; we theme those, we don't build the pattern above for them.

## 2. Form validation & required fields

**Principle: never silently block Submit.** A disabled button with no reason
tells the user nothing about *what* is missing. Instead: keep the primary action
reachable, and on activation **validate and say what is missing**.

- **Required vs optional** is visible on the field itself (required marked; the
  established "(optional)" tail stays for genuinely optional fields, e.g. the
  representative's Role / Phone — see `DESIGN-FEEDBACK.md` item 11; both are
  persisted since COMP-525, they are optional, not unstored).
- **On Submit:** validate; for any required-but-empty or invalid field show an
  **inline field error**, plus a short **summary** of what still needs
  attention, and **move focus / scroll to the first problem**.
- This is separate from, and stacks on top of, the existing **format-only**
  validation on the public register (check formats; do not check whether the KvK
  is registered or whether the org/email already exists — see `public` README).
  Format validation answers "is this well-formed?"; this section answers "is the
  required set complete?".

### Multi-step wizard (Participant Portal)

**Updated 2026-09-17 — validation moved from Submit-level to per-step
(supersedes the "freely navigable rail" text below).** Each step validates its
own required fields on its own "Next" action (Step 3's Submit is its
"Next"-equivalent):

- On **Next**, validate the current step; for any required-but-empty or
  invalid field show an **inline field error**, plus a short **summary** of
  what still needs attention, and **move focus / scroll to the first
  problem** — same pattern as item 2 above, just triggered per step instead
  of only on final Submit.
- **Forward** navigation via the step rail is **gated**: a step can't be
  reached until every earlier step is complete. **Backward** navigation stays
  free at all times.
- The old final-step **"application incomplete — lists missing steps/fields"**
  state is **dropped**: it can no longer occur, since Steps 1–2 are gated
  before Step 3 is reachable.
- **Verification is Step 2's completeness**, so it gates Step 3 and Submit
  (ruled 2026-10-02, `DESIGN-FEEDBACK.md` item 65; item 14's non-gating claim
  is superseded). Step 2's **Next** is still an enabled, reachable action: pressed
  without verification it stays on Step 2, shows "Complete verification above to
  continue." inline and moves focus to the verification options. The Step 3 rail
  tab stays unavailable until verification is on file. A sent-back applicant whose
  terms signature was rejected lands on Step 2 from the note's terms link, with a
  verify-first sentence, when no verification is on file.

<details>
<summary>Superseded — pre-09-17 behaviour (kept for history)</summary>

The step rail was **freely navigable** (not strictly linear), so completeness
had to read at a glance across steps:

- A required-but-empty field was visibly marked as still needed on its own
  step, so navigating back/forth made the gaps obvious.
- The **final step ("Complete your application")** listed which **steps /
  fields** were still incomplete and blocked Submit with a **clear message**
  — not a silent disabled button.

</details>

## 3. Bulk upload errors (Admin — New request)

Two distinct failure modes on the admin bulk-import, each with its own message
(originates from a BUG, 2026-08-20 session):

- **Wrong file format** — an unsupported file was uploaded. Reject the upload
  with a clear "unsupported format" message stating the accepted format. The
  accepted format is **`.xlsx` only** — `.csv` is not supported (2026-08-25
  decision in `CONVENTIONS.md`, settled 2026-09-10; the server parses workbooks
  only). The prototype's ".xlsx or .csv" copy is still stale — correction
  requested in `DESIGN-FEEDBACK.md` item 48. No rows are processed.
- **Valid format, but incomplete / unprocessable content** — the file parses but
  cannot be imported as-is. Report **per row** *what* is wrong (**row number +
  field + reason**) so the admin can fix the sheet and re-upload. The import is
  **blocked until resolved** (no partial import that leaves an ambiguous state).

## 4. Blocking checks at review — hard vs soft

Checks that feed the admin decision fall into two categories. Keeping them
distinct is what stops "Approve is always available" from being read too broadly.

| Category | Behaviour | Example |
|----------|-----------|---------|
| **Soft** (criteria gaps) | Informational / overridable. Approve stays available even when not every criterion is verified; the **override reason is recorded** in the audit trail. This is the existing "override-approve". | A right-fit criterion not yet manually reviewed. |
| **Hard** — `BLOCKS_APPROVAL_HARD` | **Cannot be overridden.** Approve is **blocked**; a prominent **'special' blocking banner** on **Request details** states the reason. The request stays viewable. | *An identifier already held by an active participant.* |

- A hard block is **not** a soft criterion with a strong warning — it is a
  categorically different gate. When present, **Approve is disabled**, no override.
- The concrete list of hard checks is defined with dev/PO; treat the example
  above as **illustrative** (like the four acceptance criteria).
- **Decline / Send back / Archive stay available** while a hard block is present;
  only **Approve** is blocked (2026-08-20 decision).
- Visual: the hard-block banner must be **visually heavier** than the Overdue /
  Flagged markers and than a soft warning, and must not be confused with them.

## References

- `CONVENTIONS.md` (state names are part of the naming contract) ·
  `status-model.md` · `DESIGN-FEEDBACK.md`
