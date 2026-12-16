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
(every Page / State touched; names as in the mock toolbar)

Acceptance criteria
- <observable, testable outcome>

Out of scope
- <what this deliberately does not cover>

References
- DESIGN.md: <file> § <section> · DESIGN-FEEDBACK.md item <n> (as applicable)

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
- <decision> (<which DESIGN.md> § <section> · DESIGN-FEEDBACK.md item <n>)

Backend asks
- <field or endpoint> — needed by <Page / State>; mocked in bdi-core/portal-shared/src/data/mock/<file>
(none → "None: frontend only")

Relates to: COMP-<id>

Review
- PO validated: <yes, date / not yet>
- Reviewer: Hartmut (requested by hand; there is no CODEOWNERS)

Checklist
- [ ] Screen and state names match the mock toolbar
- [ ] DESIGN.md edits included, each portal difference recorded with its reason; DESIGN-FEEDBACK appended, nothing renumbered
- [ ] Every route in the touched portal(s) checked before/after
- [ ] Ready-for-review only after PO validation
```
