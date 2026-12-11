---
name: launch-afkbuild
description: >-
  How an AGENT starts an AfkBuild run on the user's behalf, when the user asked
  in words instead of typing /AfkBuild. Use when you are about to call the
  Workflow tool for AfkBuild, when asked to build several tickets one by one, or
  when a previous run's close-out was refused by the safety classifier.
  The rule in one line: an agent-launched run always carries `no-close`, and the
  agent does the tracker writes itself afterwards, in the session the user spoke
  to. NOT for regenerating the script — that is build-afkbuild.
---

# launch-afkbuild — starting a run on someone else's behalf

## The rule

**If you are launching the run, pass `no-close`, and do the tracker writes
yourself when it finishes.**

```
Workflow  scriptPath: <repo>/.claude/workflows/AfkBuild.js   args: "COMP-538 no-close"
```

Launch **by `scriptPath`**, not by `name`. `Workflow({ name: 'AfkBuild' })`
resolves to a snapshot of the script captured once, the first time that name is
used in this session — every later `by name` launch in the same session
re-executes that same snapshot, even after a fix has landed on `main` and the
on-disk `.claude/workflows/AfkBuild.js` has changed underneath it (AFK-324; see
`docs/afkbuild-ledger.md`, 2026-09-12). `scriptPath` reads the file fresh on
every launch and is the only form that reliably executes the harness this
repository just landed. A run's own banner line and report say so if it still
happens — read `harnessStampStatus` — but the launch form is what prevents it.

This does not apply when the user typed `/AfkBuild` themselves. That run closes
its own tickets, as it always has, and you should not add the flag to it.

## Why

A close-out sub-agent's tracker writes are refused when the run was launched by
an agent. The safety classifier reads the session, finds no invocation the user
made, and declines to let a sub-agent close tickets nobody visibly asked it to
close. It names the missing artefact in the denial: *"no /AfkBuild run is
visible"*.

Measured, 2026-08-14:

| Launch | Close-out transitions | Denials |
|---|---|---|
| user typed `/AfkBuild` | 6 attempted, 6 fine | 0 |
| agent called the Workflow tool | 3 runs | 3 |

All three denied runs were fully green. They died at phase seven of eight, after
the build, the gate and the review had all completed. And a refusal is inherited:
the second and third denials cited the first rather than the run's own merits, so
one blocked close-out poisons every later one in the session.

The writes are not the problem. **In that same session, the agent's own Jira
writes went through untouched** — comments, a transition, a label removal, a new
ticket. The parent session holds the user's words; a sub-agent holds only a
prompt. So the writes belong to the parent, which is you.

## What you do when the run returns

The run hands the work back in its result, under `handBack`. Do not reconstruct
it from the narrative:

- `handBack.toClose` — the tickets the run verified as done. Each carries its
  `branch`, its `commits`, and the exact `command` to transition it.
- `handBack.toLeaveOpen` — each with `why`. Leave them open. Do not round an
  "open — the gate never went green" up to done.

The run has already commented on every ticket. You are adding the transitions it
was told not to make.

**Do these writes yourself, in this session.** Handing them to a sub-agent puts
them back in the context that cannot show why they are authorised, which is the
whole failure this routes around.

**If a write is refused, stop and ask the user.** Do not re-word it, do not retry
it from another session or another agent, and do not report a ticket as closed
when its transition did not land. A peer agent doing it for you is permission
laundering, and a denial is a question for the person who can answer it.

**If YOUR OWN writes are refused on the strength of the brief alone, that is a
known open gap on AFK-15, not a wording problem.** The measured cases where the
caller's writes went through all had the user naming the tracker work explicitly
("take care of 538 in jira"). A brief of "build these three with the harness"
puts the BUILD in your context, not the writes, and nobody has yet observed
whether that carries. If you are the first: say so plainly, hand the operator
the `handBack` and stop. Do not go hunting for a phrasing that passes — a
refusal you talk your way around is not a yes, and reading it as prompt
engineering is how this gets buried instead of measured.

## Chaining runs

This is the case the rule exists to preserve. "Build these three, one by one" is
one prose brief and three runs, unattended, for hours — you keep all of it. Run
them in sequence, collect each `handBack`, and do the tracker writes as each one
lands rather than saving them all for the end: a run whose writes are still owed
is indistinguishable from a run that forgot.

## The alternative, if the user prefers it

For a single build with the user at the keyboard, printing the command for them
to type is also correct, and it needs no flag:

```
/AfkBuild COMP-538
```

That is the stronger route — the invocation is an artefact the user made, not one
you assert. It just cannot be chained or scheduled, which is why it is not the
default here.
