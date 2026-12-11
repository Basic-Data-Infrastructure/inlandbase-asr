---
name: jira-status-rollup
description: >-
  Roll Jira status up from finished child tickets to their parents in COMP, and list what a human must fix:
  parents whose ticket cloud is all Done, parents that lag behind started work, open tickets under a Done
  parent, strays with no home, and missing story links and labels. Use when the user asks to align or clean
  up Jira status, to check which Stories, Bugs or parent Taaks are really done, to roll status up, or to
  find stray or orphaned tickets.
---

# Jira status roll-up

Work closes at the bottom of a **ticket cloud** and the parents do not follow. One run scans, judges each
roll-up candidate, shows the user every proposed write, and writes only after the user confirms.

## Who the skill writes to

| Ticket type | Status move | Comment | Label, link |
|---|---|---|---|
| Taak, Subtask | yes | yes | yes |
| Story | to `Ready for Testing QA` only, when its development is done; every other move is advised | yes | link only |
| Bug | advise the user | yes | link only |
| Epic | none: the scan does not walk Epics | none | none |

`Test ready PO` belongs to the test engineer and `Done` on a Story to the PO: the skill sets neither.
An advised move goes into the report and the fix list (step 6); the user makes it.

The skill sets no parent. A ticket that needs one goes on the "parent to set by hand" list for the user.

## 1. Scan

```bash
.claude/skills/jira-status-rollup/scripts/rollup-scan.py                 # every open Story, Bug, Taak, Subtask
.claude/skills/jira-status-rollup/scripts/rollup-scan.py COMP-35 COMP-774  # these parents and their clouds
.claude/skills/jira-status-rollup/scripts/rollup-scan.py --jql '<JQL>'
```

The scan is read-only and takes between six and twenty minutes for the whole project. It writes `rollup.md` and
`rollup.json` and prints their paths.

The cloud of a Story or Bug is its child tickets, the tickets that `Blocks` it, the same two for each of
those, and the tickets whose description says `part of story COMP-<parent>`. The cloud of a Taak is its
Subtasks only: a `Blocks` link into a Taak is a prerequisite, so a Taak with every blocker Done is
unblocked, not done. `Relates` links never count. The Test Subtask is left out: it closes after the build,
not with it.

A parent whose members all closed as `wontfix` is not a candidate: the scan lists it under "Wontfix only",
and step 2 gives the advice for it.

**Done when** the last line starts with `OK:`. On `INCOMPLETE:` fix the read and scan again; an incomplete
scan supports no write.

## 2. Judge each candidate

A candidate has every build ticket in its cloud Done. That is necessary and not sufficient: judge each
candidate, and each "Wontfix only" parent, against its own acceptance criteria.

1. Read the parent and its Done members:
   `ACLI=acli-comp python3 .claude/skills/atlassian-cli/scripts/jira-read.py COMP-<parent> COMP-<member> …`
2. For each acceptance criterion, name the evidence: the member ticket whose close-out covers it, or the
   code or test that implements it (`file:line`). Search the code by domain concept, with the terms of
   [`bdi-core/docs/arc42/12-glossary/GLOSSARY.md`](../../../bdi-core/docs/arc42/12-glossary/GLOSSARY.md), and not only by the ticket's wording.
3. Look for the code on `origin/main` first, then on every ref (`git log --all --grep 'COMP-<member>'`). Work
   on a pushed branch that is not merged counts for a Taak, and the comment names the branch and says it is
   not merged. For a Story or Bug it is `not done`: nobody can test it yet.
4. A Done member labelled `wontfix` delivers nothing; a criterion that rests on it has no evidence. Read why
   it closed and give the user one of three advices. The call is the user's: write the advice, make no move.
   - **Duplicate** (the scan shows `duplicate of COMP-x`): the work lives in COMP-x. When COMP-x is Done, it
     is the evidence. When it is open, the parent waits for it: advise a `Blocks` link from COMP-x to the
     parent, so the next scan counts it.
   - **Rejected, and the parent's criterion still stands**: the parent needs a new child for that criterion.
     Advise it and name the criterion; the user creates the ticket.
   - **Rejected, and nothing else is left in the parent**: the wontfix bubbles up. Advise the user to close
     the parent as `wontfix` too, with the member's reason.
   When the closing comment does not say which of these it is, the verdict is `cannot tell`.
5. A criterion that names a ticket outside the cloud (a `Relates` link, a key in the Scope list) is
   `not done` while that ticket is open. Propose the `Blocks` link from that ticket to the parent as a
   membership repair, so the next scan counts it.
6. A parent with no acceptance criteria is judged against its summary and description; say so in the comment.
7. Verdict: **done** when every criterion has evidence; **not done** when one has none, and name it;
   **cannot tell** when the criterion needs a human (a design decision, a manual test).

**Done when** every candidate has a verdict and one evidence line per criterion.

## 3. Show the plan

Print one table: ticket, type, status now, proposed write (move, comment, label, link) or advised move, and
the reason in one line. Below it print the comment texts in full. Ask the user to confirm, and take a
confirmation for part of the table as given for that part only.

| Scan section | Verdict | Taak, Subtask | Story | Bug |
|---|---|---|---|---|
| Candidate | done | comment, then move to the scan's target (`Done`; `In Review` when labelled `bug`); a Taak already `In Review` waits for its human: advise `Done` | comment, then move to `Ready for Testing QA` | comment; advise `Ready for Testing QA` |
| Candidate | not done, cannot tell | comment what is missing; no move; on the fix list | no comment; on the fix list | comment; on the fix list |
| Wontfix only | the advice of step 2.4 | no write; the advice goes in the report | no write | no write |
| Lagging | none needed | move to `Doing`, no comment | advise `Doing` | advise `Doing` |
| Membership repair | none needed | add the `Blocks` link to the story, add the story key as label | none | none |

The scan proposes a repair for a ticket that names its story and has no edge to it. `--label-cloud` also
proposes the story-key label for every member of every cloud; use it only when the user asks for it.

`Ready for Testing QA` here means "built, judged done, on `main`". Whether it is deployed and testable on
preview is [`preview-test-notes`](../preview-test-notes/SKILL.md)'s question; when both skills ran, its list wins.

A `not done` verdict creates no ticket; the user decides what the missing part becomes.

## 4. Write the comments

Every comment follows this rule, copied from `mattpocock-skills:wait-what`:

> give me a little bit of context, talk in ASD-STE100 Simplified Technical English, and use the ubiquitous
> language from `GLOSSARY.md`

Here `GLOSSARY.md` is [`bdi-core/docs/arc42/12-glossary/GLOSSARY.md`](../../../bdi-core/docs/arc42/12-glossary/GLOSSARY.md). The PO reads the comment on a Story
or Bug: write it for a reader who has not seen the build tickets.

Shape, at most six lines on a Story or Bug:

```markdown
Status roll-up: all 4 build tickets under this Taak are Done, so this Taak is Done.

Done because:
- The intake API accepts a request without a trading name: COMP-2101 (`IntakeResourceTest`).
- The admin sees the registry legal name in the request detail: COMP-2104.
```

- The first line starts with `Status roll-up:` and gives the context in one sentence.
- One line per acceptance criterion, in the PO's words, each with its ticket key.
- On a Story or Bug: no branch name, no commit hash, no file path. On a Taak or Subtask a `file:line` is welcome.
- A `not done` comment has `Still open:` in place of `Done because:` and names each criterion without evidence.
- A ticket whose newest comment already is a `Status roll-up:` comment with the same verdict gets no new one.

## 5. Apply, after the user confirms

Per ticket: comment first, then move. A move happens only after its comment landed.

```bash
P=.claude/skills/atlassian-cli/scripts/jira-publish.py
ACLI=acli-comp python3 $P comment COMP-<n> <file>.md --apply          # last line must start with OK:
acli-comp jira workitem transition --key COMP-<n> --status "Done" --yes
ACLI=acli-comp python3 $P link COMP-<member> --blocks COMP-<story> --apply
acli-comp jira workitem edit --key COMP-<member> --labels "COMP-<story>" --yes   # adds; keeps the other labels
```

`transition` and `edit` print a success line for a write that did not happen. Read every move and label
back in one query and compare it with the plan:

```bash
acli-comp jira workitem search --jql "key in (COMP-a, COMP-b)" --fields "key,status,labels" --csv --paginate
```

**Done when** every confirmed write has an `OK:` line or a matching read-back value, and each one that
failed is named in the report.

## 6. Report

Write every ticket key as a Markdown link, `[COMP-123](https://topsectorlogistiek.atlassian.net/browse/COMP-123)`,
in tables and in prose: the user's terminal shows the short key and opens the ticket on a click.

In this order:

1. **Moved and commented**: ticket, old status, new status, one-line reason.
2. **Advised moves** (Bugs, lagging Stories, and a Taak that waits in `In Review`): ticket, status now, advised
   status, and the reason.
3. **Not done**: parent and the criterion without evidence.
4. **Wontfix to decide**: each parent with a wontfix member, and the advice from step 2.
5. **Parent to set by hand**: each open Subtask or Taak under a Done parent, with the scan's "could fit" lines. Drop a
   suggestion that does not fit after reading the ticket, and add a better home when you know one. The user
   sets the parent in the web UI.
6. **Open tickets that block a Done ticket**: the link is stale or the Done ticket closed early; say which.
7. **Strays**: the scan's list with its "could fit" lines, unjudged.
8. **Fix list**: every ticket in sections 2, 3, 4 and 6, and each parent the scan lists under "Unknown status"
   (its status is not in the scan's workflow order, so the skill does not move it). Sections 5 and 7 have their
   own lists.

### One Jira list per section

Give each section with more than three tickets a titled link that opens them as one list in Jira, and always
give one for the fix list. A set of tickets that all get the same action (all can close, all need the same
parent) gets its own list, so the user can bulk-edit it in Jira.

```bash
.claude/skills/jira-status-rollup/scripts/rollup-scan.py --list "Roll-up: fix list" COMP-a COMP-b …
```

It prints a Markdown link (title and count as the link text), then a `What it is:` line and a `What to do:`
line. Paste all three under the section, every run: the user reads a list weeks later and it must still say
what its tickets are and what to do with them. For a list you title yourself, write the two lines in the
same shape. The titles are fixed, so the same list is the same link text every run: `Roll-up: fix list`, `Roll-up: advised moves`, `Roll-up: not done`,
`Roll-up: wontfix to decide`, `Roll-up: parent to set by hand`, `Roll-up: blocks a Done ticket`,
`Roll-up: strays`, and `Roll-up: can close` for a set the user can close in one go.

The list carries its title inside Jira only as a **saved filter**. The CLI cannot create one; when the user
owns a saved filter with exactly that title, `--list` points it at this run's tickets and links to it, and
the last output line says which of the two happened.

When a list in this report came back as a plain link, the user lacks that saved filter. Run
`rollup-scan.py --filter-setup` once and paste its output at the end of the report as it is: it names what the
filters give her and prints one shell block that creates the missing ones. The block asks for her API token
at the prompt; run it for her never, and ask for the token never.

**Done when** every ticket of the scan's sections is in exactly one report section or was written in step 5,
and the fix list link is printed.
