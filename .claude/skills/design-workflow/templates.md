# Design hand-over templates

Fill every placeholder from the real work; delete a section rather than leave it empty. British English.

## Jira Story (paste-ready — the designer creates it; agents create only `Taak`)

```
Summary: <concise, screen/feature-led>
Type: Story
Parent (epic): COMP-<id>
Labels: milestone-<n>

Context
<why — the decision or need driving this, 1–2 sentences>

Scope — screens & states
<product> → Page: <page> · States: <state, state>
(every Page / State touched; names are the join keys from CONVENTIONS.md)

Acceptance criteria
- <observable, testable outcome>

Out of scope
- <what this deliberately does not cover>

References
- CONVENTIONS.md: <decision/date> · status-model.md / DESIGN-FEEDBACK.md item <n> (as applicable)

Relates to: COMP-<id>
```

## Pull request

```
<product(s)> — <deliverable>

Owner ticket: COMP-<id>

Summary
<what changed and why, 2–3 sentences>

Screens & states
<product> → <Page> (<States>)
Before/after screenshots: <every touched route>

Design decisions
- <decision> (design-drop-log.md <date> · CONVENTIONS.md <date> · DESIGN-FEEDBACK.md item <n>)

Backend asks
- <field or endpoint> — needed by <Page / State>; mocked in bdi-core/portal-shared/src/data/mock/<file>
(none → "None: frontend only")

Relates to: COMP-<id>

Review
- PO validated: <yes, date / not yet>
- Reviewer: Hartmut (requested by hand; there is no CODEOWNERS)

Checklist
- [ ] Screen and state names match CONVENTIONS.md
- [ ] Contract edits and drop-log rows included; DESIGN-FEEDBACK appended, nothing renumbered
- [ ] Every route in the touched portal(s) checked before/after
- [ ] Ready-for-review only after PO validation
```
