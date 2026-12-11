---
name: design-workflow
description: How design work runs in this repo — the designer designs screens and features directly in the portals' mock environment, against the design contracts. Use when designing or changing a portal screen, state or feature; writing a design brief; recording a design decision, principle or feedback in the design contracts (CONVENTIONS.md, status-model.md, error-states.md, DESIGN-FEEDBACK.md, design-drop-log.md); or handing a design over to development.
---

# Design workflow

The designer (Eward; Chanell assists until November 2026) designs **in the repo, in the mock environment**, so design and code share one source of truth. The designer is not a developer: implementation, backend and wiring belong to Hartmut. Package technical detail for him; keep it out of the conversation with the designer.

This replaces the claude.ai project + Claude Design (`.dc.html`) workflow that ran from July to October 2026. What survived from it is on purpose: the contracts, the Page / View / State vocabulary, the decision log, confirmation-first, the PO gate.

## Where design sits in the team process

The team works Kanban (Way of Working, Conclusion BDI team). Design belongs to **phase 1, step 2 — Functional Refinement**: its exit criterion is "interaction design, dependencies and stakeholders clear", and the Definition of Ready requires "UX approach known for user-facing functionality". So a design is **done** when a story can go into technical refinement with its screens and states visible in the mock environment. Design runs ahead of backend development; the mock is how it can.

## Working style

- **Confirmation-first.** On anything non-trivial, show the structure and options and get a choice before building. Once direction is set, build one clean answer, not a menu.
- **Flag contradictions** with the contracts (below) out loud; never resolve one silently.
- **Language:** the conversation is Dutch. Everything that lands in the repo, a PR or Jira is British English.
- **One task per session.** A long thread re-reads its whole history every turn.
- **Names:** files and folders are lowercase, digits and hyphens — Windows-safe.

## The contracts

All in `asr-participant-portal/design/` (it holds every product, despite its location). Read the relevant ones before designing; they outrank the existing code and any old prototype.

| File | Role | How to change it |
|---|---|---|
| `CONVENTIONS.md` | **Naming contract.** Product, screen and state names are the join keys between design, code and tickets. Dated decision log at the top. | Propose the edit, apply after the designer agrees. Never rename a screen or state silently. |
| `status-model.md` | Statuses, markers (Overdue / Flagged), tabs. | Same. |
| `error-states.md` | Cross-cutting error, validation and availability model. | Same. |
| `DESIGN-FEEDBACK.md` | Register of deliberate dev-vs-design divergences, numbered. Its open "design should absorb it" items are design backlog. | **Append-only, never renumber.** Draft the new block, apply only after the designer approves it. |
| `design-drop-log.md` | Designer handover log: Drop / Decision / Principle / Feedback rows, newest first. | Add a row whenever a decision or principle lands, not only at hand-over. "Drop" now means a design PR handed over. |

Precedence when they disagree: the newest dated decision in `CONVENTIONS.md`, then `status-model.md` / `error-states.md`, then older material. `DELTA-*.md` and the dated `<product>/<date>/` folders are **frozen history**: read them, add nothing new to them.

Visual rules (tokens, radii, ink) live in the `portal-styling` skill and in `bdi-core/portal-shared/src/theme/tokens.css`. Follow them; when nothing fits, add a token.

## Workflow A — design a feature or change

1. **Frame.** Pull the epic and its stories from Jira (`acli-comp`, see the `atlassian-cli` skill). At the start of an epic, check the reference material the team keeps (Poort8 ASR, Ramon's prototype, the iShare onboarding portal). Test the stories against `CONVENTIONS.md` and `status-model.md`; name every mismatch in screen, state or status.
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
6. **Log decisions as they land** (drop-log row; contract edit if a name or status changes).
7. **Check every screen.** Before/after screenshots of every route in the touched portal(s), not a sample. Name any state that cannot be reached headlessly.

Done when: every Page / State in the brief is visible in the mock, names match `CONVENTIONS.md`, decisions are logged, and the backend asks are listed.

## Workflow B — hand over

1. **PO validation** first. What is on `main` is online at https://design.preview.inlandbase.com (`/mock/participant/`, `/mock/admin/`, `/storybook/`), behind a Microsoft sign-in; access is the `CNCL-BDI-Design-Preview-Readers` group (`infrastructure/azure-bootstrap/environments/design-preview`). A branch is not published there yet, so for work in a PR use a demo or screenshots, whichever the designer says.
2. **Jira.** Agents create only `Taak` and `Subtask`; Stories are read-only for agents. Design work is a `Taak` under the epic; if a Story is needed, give the designer paste-ready text from [templates.md](templates.md).
3. **PR** from [templates.md](templates.md). Ready-for-review only after PO validation; then request Hartmut's review (`gh pr edit <n> --add-reviewer benzht`). The repo has no CODEOWNERS, so nobody is asked automatically.
4. **Drop-log row**, type Drop, pointing at the PR.

The hand-off form for backend-heavy features (merge the PR, or Hartmut builds on the branch) is **not agreed yet** — a talking point between Eward and Hartmut. Until it is: open the PR as a draft when it carries backend asks, and say so in the PR.

## Workflow C — feedback on a design

For dev feedback, QA findings or a review comment on a handed-over design.

1. Bring the ticket or note into the session.
2. Decide with the designer: change the design, update the ticket, or record a deliberate divergence (`DESIGN-FEEDBACK.md` append block).
3. Fix in the mock on the same or a new branch (workflow A from step 2), and log a Feedback row.

## Claude Design as input

Claude Design is a sketchpad, never the source of truth. When the designer brings a `.dc.html`: extract its readable source (the `__bundler/template` JSON payload holds the `<x-dc>` markup and the `DCLogic` class), then rebuild the change in the mock with the repo's components and tokens — never copy its inline hex and pixel values.

## Choosing a model

Opus for framing, contradictions and non-trivial design decisions; Sonnet for drafting rows, PR text and contract edits from clear input; Haiku for reformatting. Switch with `/model`.
