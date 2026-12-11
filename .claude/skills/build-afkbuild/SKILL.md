---
name: build-afkbuild
disable-model-invocation: true
description: >-
  RETIRED as an authoring tool (AFK-1, 2026-08-15). This skill no longer
  generates .claude/workflows/AfkBuild.js and no longer carries a procedure for
  doing so — the harness is hand-maintained at baseline/AfkBuild.js in the
  harness repo and vendored out by scripts/vendor-afkbuild.sh. What remains here
  is reference material awaiting rescue under AFK-3: the unattended-agent
  lessons, the Pile A prose, the verification-check registry, and the 40
  generation requirements as provenance. Read it; do not act on it as
  instructions. NOT for running AfkBuild on tickets — that is /AfkBuild.
---

# build-afkbuild — retired; reference only

## This skill cannot author `AfkBuild.js`, by removal

Until 2026-08-15 this skill wrote `.claude/workflows/AfkBuild.js` directly and in
full, from `reference/afkbuild-spec.md` plus one profile. That procedure has been
**deleted**, not merely fenced off.

The reason it had to go rather than be warned about: since COMP-589 (2026-08-14)
the harness is hand-maintained in `baseline/AfkBuild.js` with executable tests,
and carried to a project by `scripts/vendor-afkbuild.sh`. A `/build-afkbuild` run
against a project holding a current copy of this skill would have authored from
the old spec and **silently overwritten every hand fix** — the unmeasured-gate
verdict, per-checkout serialisation, the close-out evidence block, the
language-server probe guards. The generated output would not have looked wrong.

The previous guard was a STOP banner and a `grep -c 'PURE CORE'` precheck. It
worked only if obeyed, and only for a reader resolving *this* copy of the skill —
CNCL-BDI resolves a stale vendored copy that predates the banner entirely. A
guard that the party most at risk cannot see is not a guard. So the capability is
gone instead: there is no step here that writes a file.

**To change the harness:** edit `baseline/AfkBuild.js` in the harness repo, run
`npm test` and `npm run typecheck`, then vendor it out. See
[`AGENTS.md`](../../AGENTS.md).

## What is still worth reading here

This directory is reference material with a scheduled end. AFK-3 decides what to
rescue and then deletes the rest; nothing below is instruction.

- **[`reference/unattended-agent-lessons.md`](reference/unattended-agent-lessons.md)**
  — the failure modes unattended runs actually produce, and the reporting
  discipline that follows. 238 lines, entirely stack-neutral, tied to generation
  not at all. It is the seed of the `afkbuild-discipline` skill and the model for
  what the rescued material should look like.
- **The Pile A half of [`reference/afkbuild-spec.md`](reference/afkbuild-spec.md)**
  — the prose an agent reads at run time: the location check, the implement
  prompts' non-negotiables, the seam-placement review axis, the fail-closed
  reporting rules. Still true, still in the harness, and AFK-4 turns it into
  named skills.
- **[`reference/verification-checks.md`](reference/verification-checks.md)** —
  AFK-2's raw material. It survives the deletion.
- **The 40 generation requirements, as provenance.** Each records a real failure
  and a ticket key. Losing them costs the argument for why the code is shaped as
  it is.

The **Pile B** half of the spec is history, not instruction: it describes how code
that is no longer generated used to be generated. Read it for intent.

## Two things that are not this

- **`/AfkBuild`** runs the workflow on tickets (`.claude/workflows/AfkBuild.js`).
- **`scripts/vendor-afkbuild.sh`** carries the hand-maintained harness to a
  consuming project. That is the only path a change takes to a project that runs
  it.

## Where a change belongs now

- A *discipline* — fail-closed reporting, evidence on a verdict, proving work
  from the branch ref, the mid-ticket stop, the detached wait, the location check
  — is about what unattended agents get wrong. It belongs in a named skill the
  harness points at (AFK-3, AFK-4), not in a document nothing consults.
- A command, a path, a catalogue entry, an artefact name, a state name or a
  calibrated number belongs to the consuming project. If a sentence cannot be
  written without naming a repository, it is not the harness's.

`CONTEXT.md` at the repo root defines the terms used above — harness, template,
profile, splice, vendor, consumer, discipline, slot, block.
