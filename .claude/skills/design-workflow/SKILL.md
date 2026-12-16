---
name: design-workflow
description: How design work runs in this repo — the designer designs screens and features directly in the portals' mock environment, against the DESIGN.md agreements. Use when designing or changing a portal screen, state or feature; writing a design brief; recording a design decision or feedback (DESIGN.md, DESIGN-FEEDBACK.md); changing one portal in a way the other portal or the shared DESIGN.md does not match; or handing a design over to development.
---

# Design workflow

The designer (Eward; Chanell assists until November 2026) designs **in the repo, in the mock environment**, so design and code share one source of truth. The designer is not a developer: implementation, backend and wiring belong to Hartmut. Package technical detail for him; keep it out of the conversation with the designer.

This replaces the claude.ai project + Claude Design (`.dc.html`) workflow that ran from July to October 2026. What survived from it is on purpose: the agreements (now in `DESIGN.md`), the Page / View / State vocabulary, confirmation-first, the PO gate.

## Where design sits in the team process

The team works Kanban (Way of Working, Conclusion BDI team). Design belongs to **phase 1, step 2 — Functional Refinement**: its exit criterion is "interaction design, dependencies and stakeholders clear", and the Definition of Ready requires "UX approach known for user-facing functionality". So a design is **done** when a story can go into technical refinement with its screens and states visible in the mock environment. Design runs ahead of backend development; the mock is how it can.

## Working style

- **Confirmation-first.** On anything non-trivial, show the structure and options and get a choice before building. Once direction is set, build one clean answer, not a menu.
- **Flag contradictions** with `DESIGN.md` (below) out loud; resolve each one with the designer.
- **Language:** the conversation is Dutch. Everything that lands in the repo, a PR or Jira is British English.
- **One task per session.** A long thread re-reads its whole history every turn.
- **Names:** files and folders are lowercase, digits and hyphens — Windows-safe.

## The agreements: DESIGN.md

The design agreements live in three files ([TDR-INLANDBASE-0083](../../../inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0083-design-decisions-live-in-one-design-md-holding-only-the-current-state.md)). Read the relevant ones before designing; they outrank the existing code and any old prototype.

| File | Holds |
|---|---|
| `bdi-core/portal-shared/design/DESIGN.md` | What holds for both portals: actors, names, the status model, errors and validation, login, emails. Read it first. |
| `asr-admin-portal/design/DESIGN.md` | Admin-only screens (review, bulk upload, participants) and every deliberate admin difference, with its reason. |
| `asr-participant-portal/design/DESIGN.md` | Participant-only screens (wizard, Requests, self-service, Public register) and every deliberate participant difference, with its reason. |

Each file holds the current state only. To change one: propose the edit, apply it once the designer agrees, and replace a superseded agreement instead of keeping it; the *why* goes in the commit message and the PR. A PR that touches a `DESIGN.md` asks the designer for review by hand.

The page names themselves live once, as `screenName` on each portal's routes, and the mock toolbar shows them with the states from `mockScenarios.ts`; `DESIGN.md` § Names holds only the rules around them. Never rename a page or state silently.

### Drift warning

The two portals look and behave alike. Before a change to one portal goes in, compare it with `bdi-core/portal-shared/design/DESIGN.md` and with the same screen or pattern in the other portal. When it departs from either and that portal's `DESIGN.md` has no entry for the difference, **stop and warn the designer**: name the difference, then let them choose between aligning the change, or recording the difference with its reason in that portal's `DESIGN.md`. A difference never goes in unrecorded. A rule for a screen the other portal does not have is not drift: it belongs in that portal's `DESIGN.md` ([TDR-INLANDBASE-0098](../../../inlandbase/docs/arc42/09-decisions/tdr/TDR-INLANDBASE-0098-portal-design-md-also-holds-portal-only-screen-rules.md)).

### Other files in `asr-participant-portal/design/`

| File | Role | How to change it |
|---|---|---|
| `DESIGN-FEEDBACK.md` | The developers' register of deliberate dev-vs-design divergences, numbered; code cites its items. Not a design agreement. | **Append-only, never renumber.** Draft the new block, apply only after the designer approves it. |
| `design-drop-log.md`, `DELTA-*.md`, dated `<product>/<date>/` folders | Frozen history of the Claude Design workflow. | Read them; add nothing (COMP-1657 tidies them). |

Visual rules (tokens, radii, ink) live in the `portal-styling` skill and in `bdi-core/portal-shared/src/theme/tokens.css`. Follow them; when nothing fits, add a token.

## Workflow A — design a feature or change

1. **Frame.** Pull the epic and its stories from Jira (`acli-comp`, see the `atlassian-cli` skill). At the start of an epic, check the reference material the team keeps (Poort8 ASR, Ramon's prototype, the iShare onboarding portal). Test the stories against the `DESIGN.md` files; name every mismatch in screen, state or status.
2. **Brief.** Write the brief in the shape below and get the designer's yes:
   ```
   Target: <product> — <Page>, <State>, <View: desktop / mobile>
   Current behaviour: <what the screen does now — read from the code and seen in the mock, never assumed>
   Change: <the change>
   Constraints: <states and variants to keep, responsive rules, tokens>
   Leave unchanged: <what not to touch>
   ```
   **Ground it first:** open the real screen in the mock and read its Vue view before describing "current behaviour". Never invent a Page, State or screen.
3. **Branch.** `feat/COMP-<n>-<slug>`; the designer supplies `COMP-<n>` — ask, never invent one.
4. **Design in the mock.** Run a portal without backend: in `asr-admin-portal/src/main/webui/` or `asr-participant-portal/src/main/webui/`, `VITE_DATA_SOURCE=mock VITE_MOCK_USER=anneke npm run dev` (admin) or `…=arda` (participant). Build with the existing components in `bdi-core/portal-shared/` and the tokens. To show a state the mock cannot reach yet, extend the fixtures in `bdi-core/portal-shared/src/data/mock/`.
5. **Backend asks.** Ahead of development the API often lacks what a design needs. Put the data in the mock fixtures so the screen works, and list each one as a **backend ask** for the hand-over: the field or endpoint, and which screen and state needs it.
6. **Record decisions as they land**: a `DESIGN.md` edit when an agreement changes, a toolbar edit when a name changes. Run the drift warning.
7. **Check every screen.** Before/after screenshots of every route in the touched portal(s), not a sample. Name any state that cannot be reached headlessly.

Done when: every Page / State in the brief is visible in the mock, its names are in the mock toolbar, every decision is in the right `DESIGN.md`, no unrecorded drift remains, and the backend asks are listed.

## Workflow B — hand over

1. **PO validation** first. What is on `main` is online at https://design.preview.inlandbase.com (`/mock/participant/`, `/mock/admin/`, `/storybook/`), behind a Microsoft sign-in; access is the `CNCL-BDI-Design-Preview-Readers` group (`infrastructure/azure-bootstrap/environments/design-preview`). A branch is not published there yet, so for work in a PR use a demo or screenshots, whichever the designer says.
2. **Jira.** Agents create only `Taak` and `Subtask`; Stories are read-only for agents. Design work is a `Taak` under the epic; if a Story is needed, give the designer paste-ready text from [templates.md](templates.md).
3. **PR** from [templates.md](templates.md). Ready-for-review only after PO validation; then request Hartmut's review (`gh pr edit <n> --add-reviewer benzht`). The repo has no CODEOWNERS, so nobody is asked automatically.

The hand-off form for backend-heavy features (merge the PR, or Hartmut builds on the branch) is **not agreed yet** — a talking point between Eward and Hartmut. Until it is: open the PR as a draft when it carries backend asks, and say so in the PR.

## Workflow C — feedback on a design

For dev feedback, QA findings or a review comment on a handed-over design.

1. Bring the ticket or note into the session.
2. Decide with the designer: change the design, update the ticket, or record a deliberate divergence (`DESIGN-FEEDBACK.md` append block).
3. Fix in the mock on the same or a new branch (workflow A from step 2).

## Claude Design as input

Claude Design is a sketchpad, never the source of truth. When the designer brings a `.dc.html`: extract its readable source (the `__bundler/template` JSON payload holds the `<x-dc>` markup and the `DCLogic` class), then rebuild the change in the mock with the repo's components and tokens — never copy its inline hex and pixel values.

## Choosing a model

Opus for framing, contradictions and non-trivial design decisions; Sonnet for drafting PR text and `DESIGN.md` edits from clear input; Haiku for reformatting. Switch with `/model`.
