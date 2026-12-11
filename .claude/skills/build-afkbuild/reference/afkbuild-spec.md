# AfkBuild — spec (historical; no longer authorises generation)

> **This spec does not generate anything, and has no authority over
> `AfkBuild.js`.** (AFK-1, 2026-08-15.)
>
> The harness is **hand-maintained** at `baseline/AfkBuild.js` in the harness
> repo, with executable tests, and carried to a consuming project by
> `scripts/vendor-afkbuild.sh`. The authoring procedure that once read this file
> and wrote `.claude/workflows/AfkBuild.js` has been deleted from
> [`../SKILL.md`](../SKILL.md).
>
> Saying so here, and not only in the skill, is deliberate: a warning in the
> skill reaches only a reader who resolved *this* copy of it, and the consumer
> most at risk resolves a stale vendored copy. Anything that regenerates a
> harness from this document destroys hand-maintained, tested fixes with no error
> and no diff.
>
> Read this file for **intent and provenance**. Do not act on it as instructions.
> AFK-3 decides what to rescue from it — the discipline, which is stack-neutral
> and still true — and then deletes the rest.

This is the historical spec for the **AfkBuild dynamic workflow** — a description
of what the workflow *is*, independent of any one repository. What a repository
*is* lives in a **profile** the project owns. To change the workflow now, edit
`baseline/AfkBuild.js`, run `npm test` and `npm run typecheck`, and vendor it out.

Why the workflow form (vs a turn-by-turn command): the orchestration itself
becomes the repeatable artifact, it fans subagents out across independent tickets
(and rolls a shared-worktree agent across a dependency chain), and it verifies its
own work before handing back a single report — no babysitting.

Notation: **`<KEY>`** stands for a ticket key in whatever form the profile's
tracker uses (`ABC-9`, `#412`, …). A name in the form `` `tracker.claim` `` is a
**profile slot** — a value this spec refers to and the profile supplies. The
complete list is *Profile interface* below.

## The spec/profile split (the seam)

The interface between the two is a **flat set of named slots, resolved at
generation time**. Three consequences worth stating, because each one is a rule
rather than an implementation detail:

- **Generation time, not run time.** The generated script has no env/cwd/fs
  access, so it cannot read a profile while a run executes. Every slot value is
  baked into the script's config defaults and prompt blocks when the script is
  authored. A value that must vary *per run* is a config arg (see *Input*), not a
  slot; a value that varies per *repository* is a slot.
- **The spec never names a project.** No repository path, tracker, build tool,
  module, runtime or artefact name appears in this file except as a slot
  reference. A sentence that cannot be written without one belongs in the profile.
- **The profile never states a discipline.** Fail-closed reporting, verdicts
  carrying their evidence, proving work from the branch ref, the mid-ticket stop,
  the detached wait, the location check — these are about what unattended agents
  get wrong, which is not a property of a repository. They stay here, and a
  profile that tries to restate one is a profile drifting toward a fork.

The split is worth a sentence of justification because it is the whole point of
the arrangement: the only way to reuse this workflow used to be to copy and edit
it, and a copy is a fork, and a fork drifts.

## The tracker seam (scope decision, recorded)

The tracker is the one slot group where "externalise the strings" does not buy
pluggability, so the choice is recorded here rather than implied by the shape of
the file.

**Chosen: consolidated, not pluggable.** Every tracker-specific instruction —
the key form, the read/claim/comment/close/label commands, the lifecycle, the
dependency reading, the seam convention — lives in **one section of one file**
(the profile's `tracker` group). Porting to a different tracker means rewriting
that section. It does not mean the workflow "supports" another tracker out of the
box, and this spec does not say it does.

**Why not pluggable.** Genuine pluggability would need an adapter with a real
interface — a ticket model the workflow depends on, and a per-tracker
implementation that satisfies it. The workflow does not merely *call* the tracker;
its phases are shaped by what this tracker can express. Dependency ordering reads
typed link records; the lifecycle assumes a status field with named states;
close-out's three buckets map onto a transition plus a label plus an assignee.
A tracker with no typed links and no status field (GitHub Issues, say) does not
need different strings — it needs a different partitioning input and a different
close-out. Building that adapter is a substantial piece of work with its own
design decisions, and it is a separate ticket.

**Why consolidating is still worth doing.** It converts an archaeology problem
into an editing problem. Before: tracker instructions interleaved through ~1800
lines, findable only by reading all of them, so a porter cannot tell what they
have missed until a run misbehaves. After: one section, and a porter who rewrites
it has demonstrably covered the surface. That is a real improvement and it is
honestly smaller than pluggability — which is why both halves of that sentence
are written down.

**What this obliges the spec to avoid.** No sentence here may imply the tracker
is a drop-in. Where a phase depends on a tracker capability the profile might not
have, the spec says what the workflow does when the slot is answered `none` —
because the honest answer for a tracker without typed links is "the plan
partitions as if the tickets were independent", not "it works".

## Profile interface (every slot, and what the workflow does with it)

One row per slot. **Optional** slots may be answered `none`; the *Absent* column
says what the workflow generates then, and that answer is part of the contract —
a slot with no defined absent behaviour is a slot a porter cannot answer honestly.

### `project`

| Slot | What it supplies | Absent |
|---|---|---|
| `project.name` | the human label for the profile | required |
| `project.repoDefault` | the `repo` config default — the one user-specific path the script may carry, because `repo=` overrides it | required |
| `project.agentsDoc` | the repository's own conventions doc, named in `COMMON` so every agent follows it | the prompt names no conventions doc |

### `tracker` (the consolidated group — see *The tracker seam*)

| Slot | What it supplies | Absent |
|---|---|---|
| `tracker.name` | what the tracker is, named in the `TRACKER` prompt block | required |
| `tracker.cli` | the CLI and its pre-launch auth check | required |
| `tracker.keyForm` | the shape of a key, shown in prompts and error messages | required |
| `tracker.keyRegex` | the preflight key regex, and the range regex where ranges exist | required |
| `tracker.rangeSupported` | whether `<KEY>..<KEY>` is a legal token | `no` → generate neither the range parse nor req #16's three throws, and strike probes P2–P4 |
| `tracker.itemTypes` | which items AfkBuild may transition, and which are human-owned read-only | all items are transitionable |
| `tracker.statusModel` | whether there is a status field, and its states | label-only lifecycle |
| `tracker.claim` | the command(s) that mark a ticket as being worked | no claim step is generated |
| `tracker.close` | the command(s) that close a ticket on success | close-out comments and assigns, and transitions nothing |
| `tracker.blockedState` | where a blocked or unlanded ticket is left | left wherever the claim put it |
| `tracker.blockedLabel` | the label a human can search for | no label step |
| `tracker.unreadableRetry` | what Resolve retries before calling a ticket unreadable, and the likeliest cause to name — the *project's* failure mode, not the run's response to it (req #33 owns that) | Resolve retries the read once with no further diagnosis |
| `tracker.reviewerDefault` | the `reviewer` config default | required |
| `tracker.commands` | read, comments, links, comment, transition/close, assign, label add, label remove | required |
| `tracker.commentFormat` | the markup a tracker write must be authored in, and any cross-reference convention it imposes — how a ticket key is made navigable, and what a ticket derived from a larger item must name | `none` → writes are plain text with no cross-reference convention |
| `tracker.writeFailureMode` | how a *refused* write reports itself, where the CLI does not make that obvious | `none` → a non-zero exit is taken as the whole signal |
| `tracker.dependencyReading` | how a blocker relationship is read | the plan partitions on file sets alone, and the report says ordering was not read |
| `tracker.keyVerbatimHazard` | what a stripped or abbreviated key would hit instead | the prompt states the key form without a hazard clause |
| `tracker.seamsConvention` | how a ticket names its seams | every ticket's list is empty, so the plan infers every one and the seam-placement check never runs |
| `tracker.docPointer` | the project's own statement of the tracker rules, cited by the rule it states | cited nowhere |

### `vcs`

| Slot | What it supplies | Absent |
|---|---|---|
| `vcs.defaultBranch` | the `main` config default | required |
| `vcs.branchPattern` | the per-ticket branch template | required |
| `vcs.commitSubject` | the commit subject template | required |
| `vcs.ticketLinkage` | what carries the ticket linkage, and what must not | required |
| `vcs.retiredBranchForms` | forms a regeneration must never revive | nothing to ban; strike S1 |
| `vcs.commitIdentity` | how commit attribution is resolved outside the script | required |

### `build`

| Slot | What it supplies | Absent |
|---|---|---|
| `build.module` | the `module` config default — the declared build scope | required |
| `build.frontendModule` | the `frontendmodule` config default | `none` → no frontend-module prompt text and no jar preparation |
| `build.command` / `build.cleanCommand` | the `build` / `buildclean` config defaults | required |
| `build.runFrom` | the directory the commands run from, named beside the command in the gate prompt | required |
| `build.stack` | the runtime named in `COMMON` | required |
| `build.testStack` | what the tests need that the environment might not have | `none` → `BUILD_POLICY` has no environment branch, no probe, and no partial verdict |
| `build.reducedSuiteFlag` | the flag appended when that need is unmet, reducing the suite | `none` → as above |
| `build.expectedDuration` | the number in `WAIT_POLICY`'s opening sentence | the policy states the discipline without a number |
| `build.scopeInvariant` | the phrase naming the wider scope the commands must never reach, pinned in `BUILD_POLICY`, plus why it exists | `none` → `BUILD_POLICY` states where the commands run and stops |
| `build.aggregatorSpellings` | spellings that would reach that wider scope, banned from generated text | `none` → strike S35 |
| `build.secondaryChecks` | the checks a green must include **beyond `build.command`'s scope** — each with a name, a command, the directory it runs from, and where its total comes from | `none` → the gate verifies `build.module` alone, and the report says the green covers that scope only |
| `build.readOnlyScopes` | paths the run may read and check but never author in, each with its owner and what a blocked ticket does instead — see *A scope the run can change is not always a scope it may change* | `none` → no fence block is generated, and every agent may write anywhere in the worktree |
| `build.evidenceFields` | the gate schema's required list, verbatim, plus where each number comes from | required |

### `browser`

| Slot | What it supplies | Absent |
|---|---|---|
| `browser.present` | whether a browser suite exists at all | `no` → see *Browser e2e awareness*, which states the whole degradation |
| `browser.harness` | what drives the browser | required when present |
| `browser.suiteNaming` | how the gate counts suites that reported results | required when present |
| `browser.observableBehaviour` | what Resolve classifies as browser-observable | required when present |
| `browser.requires` | what must be present for the suite to run | required when present |
| `browser.unavailableWhen` | the declared and probed conditions under which it cannot | required when present |
| `browser.knownRace` | a startup race the gate must absorb | no re-run entry beyond `nonDefectReds` |

### `worktreePrep`

| Slot | What it supplies | Absent |
|---|---|---|
| `worktreePrep` | zero or more items, each a trigger, a symptom and a command | `none` → `WORKTREE_PREP` states that this project needs no preparation, and says so rather than being omitted |

### `nonDefectReds`

| Slot | What it supplies | Absent |
|---|---|---|
| `nonDefectReds` | zero or more red signatures the gate re-runs once | empty → the block is still generated, stating that no signature is known and every red counts on its first occurrence |

### `concurrency`

| Slot | What it supplies | Absent |
|---|---|---|
| `concurrency.buildSlotsDefault` | the `buildslots` default | required |
| `concurrency.sharedResource` | what the ceiling protects | required |
| `concurrency.calibration` | what the default was measured against, so the next host recalibrates instead of guessing | required |
| `concurrency.portsIsolated` | whether concurrent runs can collide on ports | required |
| `concurrency.reuseRule` | an env-var or setting a build must carry | `none` → no such export is generated |
| `concurrency.teardownRule` | how to stop a build, stated positively, plus the spelling banned from generated text | `none` → no teardown clause |
| `concurrency.reclaimIsHuman` | cleanup that belongs to a human and must never be generated | `none` → no ban clause |
| `concurrency.stallRetries` | how many times req #35's wrapper re-attempts an agent that stalled, and the wall-clock tolerance that buys | required |

### `skills`, `docs`, `container`

| Slot | What it supplies | Absent |
|---|---|---|
| `skills.codingStandard` | the project coding-standard skill, by name | `none` → the implement agents run on the generic skills alone, and the review's Standards axis reviews against `project.agentsDoc`, supplied inline |
| `skills.codeNavigation` | the project skill carrying the language-server guidance, by name | `none` → no probe agent, no verdict line, no prompt mention of symbol resolution; the run greps, and nothing is reported as skipped |
| `skills.codeNavigationProbe` | the heading inside that skill that defines the health probe, cited verbatim so a prompt points at a section instead of restating its procedure | required where `skills.codeNavigation` names one |
| `skills.codeNavigationLanguages` | the languages the project has a server for, so the probe knows what to probe and what a per-language verdict enumerates | required where `skills.codeNavigation` names one |
| `docs.conventions` | the conventions doc named in `COMMON` | see `project.agentsDoc` |
| `docs.issueTracker` | the tracker doc, cited by rule | not cited |
| `docs.operatingManual` | where human-only operating steps belong | such steps are described without a destination |
| `container.*` | the container variant's constraints — image contents, socket, entrypoint arg form, plugin cache, git identity | `none` → no container variant exists; `container=` is never declared |

### `verification bindings`

Every profile ends with a table binding the profile-dependent verification rows
to the values it supplies (see *Porting and the harness*). A profile without one
is incomplete: the harness cannot be run against it without guessing.

## Invocation
Ticket keys and flags are passed as input; the script reads them from `args`:

    > Run /AfkBuild on <KEY> and <KEY>
    > Run /AfkBuild on <KEY>..<KEY>                (where the profile supports ranges)
    > Run /AfkBuild on <KEY>, <KEY> sequential no-review
    > Run /AfkBuild on <KEY> modelBuild=haiku modelThink=opus

## Input (args)
- Ticket keys, in the profile's `tracker.keyForm` — required. Used **verbatim**
  in every tracker call; never abbreviate or strip one, and where
  `tracker.keyVerbatimHazard` names what an abbreviated key would hit instead,
  the prompts say so.
- Ticket **ranges** — generated only where `tracker.rangeSupported` is yes. A
  range `<KEY>..<end>` expands in preflight to the explicit ascending key list;
  after expansion the run is indistinguishable from one given the list by hand.
  The end may be a full key, a `-<m>` suffix, or a bare `<m>`, and whitespace
  around `..` is allowed. An end prefix, when given, must match the start's. A
  reversed range, a mismatched end prefix, or a range spanning more than 20
  tickets fails preflight — a typo must not launch a fleet; pass an explicit list
  when a big set is intended.
- `sequential` — force single-session, no fan-out
- `no-review` — skip the review pass
- `no-close` — build, gate and report, but transition no ticket. Close-out still
  comments; it writes no transition and no label. A flag rather than something a
  close-out agent infers from the invocation's wording: on `wf_f13f88dd-6c2` a
  safety classifier had to make exactly that inference, read the launching prompt
  as "only building, gating and reporting", and blocked the write — correctly,
  since nothing had told it otherwise. See COMP-590.
- **config** (optional) — build/repo environment, since the script has no
  env/cwd/fs access to discover it. Accept both the object form
  (`{ repo, module, frontendmodule, main, build, buildclean, implementskill, tddskill,
  standardskill, codereviewskill, container, buildslots, reviewer, modelbuild, modelthink }`)
  and `key=value` tokens passed alongside the ticket keys
  (`/AfkBuild <KEY> repo=/work/repo module=<module>`). Each default comes from the
  profile, so an unconfigured `/AfkBuild <KEY>` still runs on the profile's own
  host; a container or a different host overrides via these keys. This is how
  generation requirement #1 ("fully generic") is satisfied for the build
  environment.

  **Config args and profile slots are different things and the distinction is
  load-bearing.** A config arg varies per *run* on one repository; a profile slot
  varies per *repository*. Several slots supply a config arg's default
  (`project.repoDefault` → `repo`, `build.module` → `module`,
  `concurrency.buildSlotsDefault` → `buildslots`, …) — that overlap is the
  intended one. What a config arg cannot reach is everything a knob has no shape
  for: prompt blocks, catalogues, command recipes, the honesty clauses attached
  to a capability. Those are slots.
- `modelBuild` (optional) — the model for the **execution** agents: resolve,
  implement (incl. green-gate fix and review rework), integrate, green gate,
  close-out, report. Default **`sonnet`** — by the time these agents run, the
  work is well specified (the plan names files, approach, and tests), so a
  faster/cheaper model executes it fine. Accepts `sonnet | opus | haiku | fable`;
  an unknown value fails preflight (see *Preflight*).
- `modelThink` (optional) — the model for the **judgment-heavy** agents: plan
  (partitioning, test strategy, planning-defect calls) and review (the batch
  two-axis review pass). Default **unset** = the agents inherit the session
  model, so thinking stays on whatever strong model the run was launched with.
  Same accepted values and preflight validation as `modelBuild`.
- `reviewer` (optional) — the tracker account handed each ticket for review at
  close-out. Defaults to `tracker.reviewerDefault`, so an unconfigured run assigns
  review back to the launcher.
- `container` (optional, `true`/`false`) — declares whether the run is inside the
  profile's constrained container variant. It drives the environment-aware build
  policy (see *Build environment awareness*): unset means the build agents probe
  at runtime and choose. Generated only where `container.*` is answered.
- `buildslots` (optional, integer) — how many agents may be **building** at once,
  regardless of how wide the partition is. Default and calibration come from
  `concurrency.buildSlotsDefault` and `concurrency.calibration` (see *Building
  agents run under a ceiling*). Raise it where the shared resource allows;
  `buildslots=1` serialises every build.

## Preflight (fail fast)
Before anything else, expand ticket ranges where the profile has them (see
*Input*) and check `args` for at least one ticket key. If none is given —
`/AfkBuild` invoked bare, or with only flags and no key — **stop immediately and
fail** with a message like *"AfkBuild needs a job to do: pass at least one ticket
key, e.g. /AfkBuild on `<KEY>`."* An invalid range (reversed, mismatched prefix,
over the 20-ticket cap) fails the same way, naming the offending range, and so
does an unknown `modelBuild`/`modelThink` value (anything outside
`sonnet|opus|haiku|fable`) — a typo must not launch a fleet on the wrong model.
Do not resolve, plan, spawn agents, or touch git. No ticket, no run.

A token that is **none of** the legal forms — ticket key, range (where supported),
flag, or `key=value` config pair — fails preflight too, naming itself and the
legal forms. The expensive case it retires is the base pin written as a bare
word: `/AfkBuild <KEY> base <branch>` tokenises to two unrecognised words, and
before this guard both were dropped in silence and the whole run built on the
default branch. Because the word a user reaches for is not always the config key
(`base` is spelled `main`), the message also **guesses the intended pair** when
the token is a config key or a known alias of one: `base`, `branch`,
`basebranch` -> `main`; `repository`, `path` -> `repo`; `model` -> `modelBuild`.

## Phases
1. **Resolve tickets** — read each ticket with `tracker.commands`' read command;
   capture summary, description, acceptance criteria, status. Restate each as a
   one-line goal + checklist. Also capture the ticket's **seam list verbatim**
   where `tracker.seamsConvention` defines one and this ticket carries it: the
   convention names the public boundaries the work will be tested at, and **those
   are authoritative** — Resolve copies them across and never rewrites or improves
   them. A ticket without them yields an empty list, which is the signal phase 2
   uses to infer (see there). The distinction is the whole point: what the ticket
   says was agreed by a human; anything else was not. Where the convention is
   answered `none`, every list is empty and every ticket takes the inference path.

   Also read each ticket's **dependency edges** by `tracker.dependencyReading`.
   That slot states both the command and how to tell blocker from blocked, because
   the two directions are the whole content of the reading and a tracker's own CLI
   may not distinguish them. Where the slot says the reading is prose rather than a
   link graph, the plan phase is told the ordering signal is weak; where it is
   `none`, the plan partitions on file sets alone and the report says ordering was
   not read. A tracker's *typed* edges, where it has them, are the source of truth
   — never "blocked by" prose in a description that also carries typed links.

   **A ticket the tracker cannot return is not a resolved ticket.** Resolve is the
   only phase that reads the tracker, so it is the only place a missing ticket can
   be noticed — and a resolve agent handed an error still owes a structured
   result, which it will fill with a plausible-looking one (`status: UNKNOWN`,
   `goal: "could not resolve"`) unless the schema gives it somewhere honest to put
   the failure. It gets one: an `unresolvable` flag, set instead of an invented
   goal, after `tracker.unreadableRetry`'s retry. What the run does with it is
   *Stop conditions* and req #33 — the point here is that the flag exists, because
   a ticket with no goal and no checklist cannot be planned, implemented, reviewed
   or closed, and every later phase will treat it as though it could be.

   Where `browser.present` is yes, also classify whether the ticket's behaviour is
   **browser-observable** — the profile's `browser.observableBehaviour` says what
   that means here. Record the classification on the resolved ticket; it drives the
   browser-test demand in Plan and the honesty rule in the green gate. Where
   `browser.present` is no, no ticket is so classified and the field is absent.
2. **Plan & partition** — for each ticket, list the files it will touch, the
   **seams under test**, and a test
   strategy (what tests prove the checklist). The seams are a *named artefact*,
   not a turn of phrase: the public boundaries at which that ticket's behaviour
   will be observed (a class's public API, an HTTP endpoint, an SPI, a rendered
   screen), one list per ticket. A file list is files and a checklist is
   behaviour; neither is a boundary, so neither can stand in for one.

   **Where the list comes from decides what it is worth**, and the two cases must
   stay distinguishable all the way to the implement agent:

   - **Resolve found a seam list on the ticket** — carry it through **unchanged**
     and mark it *agreed*. A human named it before the work started, which is
     exactly the confirmation the TDD skill asks for.
   - **The ticket had none** — the plan agent infers the seams from the checklist
     and the code, and the entry is marked **inferred**. Plan is the right place
     to infer: it runs on the judgment tier, before any test exists, and it is
     already deriving the file list and the test strategy. But a plan agent is an
     agent, not the ticket's author, so what it produces is a considered guess and
     must be reported as one — where `tracker.seamsConvention` exists, the
     project's own tracker doc states the producer side of that rule and this is
     the consumer side of it. Where the convention is `none`, or where most
     existing tickets predate it, this path is the common one; it is a fallback,
     not a defect.

   Never collapse the two into a single "agreed" list. A run that reports an
   inferred seam as agreed is claiming a human confirmation that never happened,
   which is the failure the whole arrangement exists to prevent. Where
   `browser.present` is yes, a **browser-observable** ticket's test strategy
   **must name a browser e2e test** (per *Browser e2e awareness*) — such a ticket
   whose plan names none is a **planning defect**: flag it in the plan rather than
   waving it through. Disjoint file sets + no ordering dependency -> parallel;
   otherwise sequential. A dependency edge captured in Resolve is an ordering
   dependency **even when the file sets look disjoint** — the blocked ticket builds
   after its blocker, never in the same parallel group. Record the plan in the
   final report (it can't be an interactive checkpoint — see AFK notes).
3. **Implement** — two shapes, chosen by the phase-2 partition:
   - **Independent tickets** (disjoint files, no ordering dependency) **fan out in
     parallel** — one subagent per group, each in its own isolated worktree.
   - **A dependency chain** (and any `sequential` run) is built in **ONE shared
     worktree**, tickets in dependency order, each on its **own branch chained off
     its predecessor's branch** (a fresh isolated worktree can't see a sibling's
     branch, so a chain must share one worktree). To keep a single agent's context
     from ballooning across many tickets, the agent self-assesses after each green
     ticket against a **soft ~150k-token budget** and, only when at/over it with
     tickets remaining, **hands off to a fresh agent that resumes in the same
     worktree** off the last completed branch. It may author the handoff via the
     `/handoff` skill; the doc carries the worktree path, the branch-per-ticket
     map, the last-completed branch (the next agent's base), the remaining tickets
     in order, and any decisions/gotchas. Rollover is a safety valve, not a
     per-ticket default — when unsure, continue. So one agent may build several
     tickets, and the chain rolls across as many agents as the budget demands.
   Either shape: each subagent confirms where it is standing (*Location check*),
   prepares a worktree that has not been built yet (*Fresh-worktree
   preparation*), waits on every build the detached way (*Waiting on a long
   build*), and **claims** each ticket it builds —
   `tracker.claim` (see *Ticket lifecycle*) — then drives implementation
   through the **`/implement` skill**
   (mattpocock/skills) — load and follow its `SKILL.md` (resolved by name, see
   *AFK setup*); do not improvise the process. It is followed with **three named
   workflow adjustments**, stated together so an agent meets them all at once:
   - *Slash-command delegation is resolved by reading files.* `/implement` says
     *"Use /tdd where possible"*, so the subagent also reads `/tdd`'s SKILL.md and
     follows its vertical-slice loop; `/tdd` in turn points at
     `/codebase-design`, read the same way. A workflow subagent cannot invoke a
     slash command.
   - *The final review step is skipped.* `/implement` ends with *"use /code-review
     to review the work"*; the workflow has its own batch Review phase (5) and a
     per-ticket review inside implement would duplicate it.
   - *The plan agent did the agreeing.* (Upstream read 2026-08-07 at plugin
     1.2.3.)
     `/tdd` requires the seams under test to be confirmed with the user before any
     test is written, and forbids a test at an unconfirmed seam; `/implement`
     echoes it in the same breath as its TDD delegation, so the adjustment has to
     cover both skills rather than only the one it originates in. AfkBuild runs
     unattended and tells every agent nobody can answer questions, so that
     instruction is unsatisfiable as written and an agent left holding it either
     stalls or quietly invents the agreement. The substitute is the **`seams`
     list** each ticket block carries, and the prompt states the same three
     precedence rules the project's own tracker doc states to the ticket author
     (`tracker.seamsConvention`, `docs.issueTracker`), so both sides read an
     absent list identically:

     1. Seams marked **agreed** (named on the ticket) **ARE the pre-agreed
        seams** — authoritative. Test there; do not renegotiate them mid-slice.
     2. Seams marked **inferred** (the plan agent's, because the ticket named
        none) are tested at the same way, but the agent must report in its result
        that they were **`inferred, not agreed`**. An inferred seam is not a
        confirmed one, and a result that blurs the two claims an agreement nobody
        gave.
     3. A seam the agent believes is **wrong**, or a needed seam missing from the
        list, is **reported as a finding** and the agent proceeds. It never
        silently tests somewhere else, and it never stalls waiting on a
        confirmation that cannot arrive.

     *Why a named list and not the file list plus the checklist.* An earlier draft
     of this adjustment nominated those two. They are the wrong shape: a file list
     names files and a checklist names behaviour, and a seam is neither — it is
     the boundary you observe the behaviour *at*. Pointing the agent at them
     satisfies the letter of "seams were agreed" while agreeing nothing, and
     leaves nothing any later phase could check a test against. The named list
     makes the agreement real, which is the difference between resolving the
     conflict and papering over it.

   **Commits are AfkBuild's rule, not a delegated one.** (Upstream read
   2026-08-07 at plugin 1.2.3: `/tdd` says nothing about commits and `/implement`
   carries a single line that reads as one commit.) The
   discipline is therefore stated here in full and repeated in the prompt: **one commit per
   green slice**, a *series* per ticket, every commit carrying the ticket linkage
   in the form `vcs.commitSubject` and `vcs.ticketLinkage` define — and nothing
   the profile's `vcs.ticketLinkage` excludes. This is not a matter of taste. The
   tracker linkage rides that one place and nowhere else, and rework proves a fix
   landed by reading the branch ref — one squashed commit at the end degrades both.

   **Refactoring stays in the loop, and AfkBuild says so over the skill.**
   (Upstream read 2026-08-07 at plugin 1.2.3: `/tdd`'s loop is red → green only,
   and it places refactoring in the review stage.) AfkBuild **does not follow it
   there**, and the prompt states the override: the loop here is **red → green →
   refactor**, the refactor step running immediately after a slice goes green,
   while its tests pass and the agent still holds the context.

   The reason is a hole, not a preference. *Follow* the upstream placement and
   refactoring lands nowhere at all — traced through this workflow on 2026-08-07,
   and the first draft of this ticket got it wrong by assuming otherwise:

   - Review classifies each finding `mustFix` (violates the checklist,
     correctness, or security) or `niceToHave`.
   - Only tickets with a `mustFix` finding reach rework, and the rework agent is
     handed the `mustFix` findings alone.
   - A refactoring observation is by definition none of checklist, correctness or
     security, so it is `niceToHave` — and `niceToHave` findings appear only in
     the report's `followUps`. Nothing applies them.

   So with refactoring out of the loop and Review unable to act on it, the
   pipeline would have **no refactor step anywhere**. Skipping `/implement`'s own
   review step is what closes the last door: there is no second pass to catch it.

   **Widening rework to carry refactoring is the alternative, and it is worse.**
   Rework is the workflow's most fragile phase — serialised per worktree because
   concurrent agents in one directory lost three of five fixes (*Rework
   serialisation*), and built end to end around findings that **must** land:
   per-finding `landed` proof from the branch ref (req #20), an independent audit
   that overrides the agent's self-report, and `unlandedKeys` holding a ticket
   **open** when a finding cannot be found in the code (req #21). Push
   discretionary tidying through that machine and every refactor a rework agent
   declines to make becomes an unlanded finding that blocks its ticket from
   closing. A gate re-run after rework would revalidate the change, so that is not
   the objection; the objection is that mandatory-fix machinery must not carry
   optional work. Refactoring is judgement about code the implement agent just
   wrote and whose tests are green — it belongs where that context lives.

   `niceToHave` findings keep going to `followUps` unchanged. Review still reports
   what it sees; it is simply not the thing that makes refactoring happen.

   Where `skills.codingStandard` names one, the subagent loads that skill by name
   (wherever installed — project or personal) and follows it too. Keep
   changes scoped to each ticket and each ticket on its own branch so commits don't
   collide, then integrate. Implement agents run on `modelBuild` (default
   `sonnet` — see *Input*).
4. **Green gate** — on the integrated result, run the project's full checks: lint,
   typecheck, build, whole test suite — waiting on the build per *Waiting on a
   long build*, in a worktree prepared per *Fresh-worktree preparation*. A red
   matching the *Known non-defect reds* catalogue is re-run once before it counts.
   Red -> restart the offending ticket's agent and re-gate. Advance only when all
   green.
5. **Review, then rework** — only after *every* ticket is green, one batch pass
   in two steps, run one after the other rather than as two stages of a single
   pipeline (see *Rework serialisation* for why):
   - **Review** is read-only, so it fans out freely — one independent agent per
     ticket reviews that ticket's diff (`<main>...<branch>`) through the
     **`/code-review` skill** (mattpocock/skills — load its SKILL.md) **together
     with `skills.codingStandard`** where the profile names one. `/code-review`'s
     two axes map onto the workflow's data: the **Standards** axis reviews against
     that coding-standard skill, or against `project.agentsDoc` supplied inline
     where there is none; the **Spec** axis reviews against the ticket's
     acceptance checklist, which the workflow also supplies **inline** in the
     prompt — the reviewer must NOT fetch the project's tracker doc or re-read the
     tracker; the fixed point is the ticket
     branch's merge base with the default branch. `/code-review` normally fans the
     two axes out to parallel sub-agents; a workflow subagent that cannot spawn
     sub-agents runs both axes itself, sequentially, and aggregates. Review agents
     run on `modelThink` (default: inherit the session model — see *Input*).
     A third, workflow-specific axis rides alongside the two: **seam placement**,
     asked only of tickets whose seams a human agreed (see *The seam-placement
     check*).
   - **Rework** starts once every review is in, and writes: it is serialised per
     worktree (*Rework serialisation*). A rework agent applies its ticket's
     mustFix findings, commits, and then **proves each one from the branch ref**,
     reporting per finding whether the fix landed. Rework agents run on
     `modelBuild`.
   The gate is re-run over the reworked branches. Skipped if `no-review`.
6. **Ticket close-out** — first **audit the findings**, then write each ticket's
   outcome back to the tracker (comment + the profile's close or blocked
   handling, see *Ticket lifecycle*). The audit runs before any tracker write:
   for each mustFix finding, a
   read-only agent checks the code **on the integration branch** — one grep per
   finding — and its prompt **forbids reading any rework report**. The rework
   agent's account of its own work is exactly the claim this step exists to
   distrust, so the audit's verdict overrides it; checking the *integration*
   branch also catches a fix that landed on its ticket branch and never merged
   forward. Then, per ticket:
   - *Success*: comment a summary of what was done, any potential problems
     spotted along the way, and known blockers for dependent tickets; then **close
     it** — `tracker.close`. No reviewer is assigned (the ticket is closed), and a
     stale `tracker.blockedLabel` from an earlier failed run is cleared.
     Where `browser.present` is yes: if the ticket is browser-observable and the
     gate's browser-suite count was zero, the comment **must state browser e2e did
     NOT run** so a human knows the green is unverified for that ticket's
     behaviour; treat it like a partial outcome (see *Browser e2e awareness*
     honesty rule).
   - *Unlanded finding* (the audit could not find a mustFix finding in the code on
     the integration branch): comment the outstanding findings verbatim, add the
     `tracker.blockedLabel`, assign the `reviewer`, and **leave the ticket open** —
     `tracker.close` is never run. A green gate does not override this:
     green proves the tests pass, not that the finding was addressed. The
     success bucket is therefore the green tickets *minus* these.
   - *Failure* (stop condition hit, couldn't go green, criteria too ambiguous):
     comment what blocked it, add the `tracker.blockedLabel`, and assign the
     `reviewer` for attention, leaving the ticket in `tracker.blockedState` — never
     advance it toward a reviewable state, because it isn't reviewable.
7. **Report** — per ticket: what changed, tests added, commit SHA, branch, and
   any review finding the audit could not confirm; plus the phase-2 plan and any
   follow-ups worth a new ticket. A run holding an unlanded finding does not
   report a clean `done` (see req #21).

## Ticket lifecycle (tracker-agnostic shape, profile-supplied commands)
Which tracker, which CLI, which commands and which states: **all of it is the
profile's `tracker` group** — see *The tracker seam* for why that group is
consolidated rather than pluggable, and what this spec is therefore not claiming.
What follows is the lifecycle itself, which does not change with the tracker.

Every call names the ticket key **verbatim**, in `tracker.keyForm`. Where
`tracker.keyVerbatimHazard` names something an abbreviated key would hit instead,
the prompts carry that warning; where it is `none`, they state the key form and
stop. The CLI must be authenticated before launch — an unauthenticated call stalls
an unattended run exactly as a permission prompt does.

AfkBuild makes exactly **two lifecycle writes** per successful ticket, and touches
only the item types `tracker.itemTypes` puts in scope; everything else is
human-owned and read-only.

- **Claim, at Implement.** When an agent starts building a ticket it first claims
  it, with `tracker.claim`. A tracker with a status field answers that slot with a
  transition; a tracker without one answers with a label or assignee edit. Where
  the slot is `none`, no claim step is generated and the report says the run did
  not claim its tickets — silence here would read as a claim that succeeded.
- **Close, at successful close-out.** AfkBuild closes its own ticket with
  `tracker.close`. No reviewer is assigned — the ticket is closed, not handed off.
  It closes **only** the items `tracker.itemTypes` allows.

- **Failure → the blocked label.** A ticket that could not be completed, or whose
  review finding did not land, is left in `tracker.blockedState` and additionally
  marked with `tracker.blockedLabel` so a human can find blocked work at a glance.
  A *successful* close-out clears a stale label from an earlier failed run. Label
  operations add and remove only — they never replace the ticket's other labels.

### The claim is the building agent's only write
Observed 2026-08-11, `wf_156742e6-630`: the run aborted at Integrate. Only resolve,
plan and implement ever ran — no independent gate, no review, no close-out. Yet the
ticket was already sitting in the review-handoff state, carrying a comment with a
full set of green numbers: a `BUILD SUCCESS` line, 511 tests, a browser suite, a
clean type-check. Every one of those was the **implement agent's own measurement at
its own commit**, and one of them was demonstrably false. Nothing had verified any
of it, and nothing could say so, because the phases that would have spoken never
ran.

That is worse than the abort which leaves a ticket silent. A silent ticket is
merely unhelpful; this one is *confidently wrong*, and a reader has no way to
distinguish it from a ticket a reviewer has actually cleared.

So an agent that builds may **claim** its ticket and do nothing else to it. Every
later transition — the review handoff exactly as much as the close — belongs to
close-out, the one phase that runs after an independent verdict exists. An abort
therefore leaves the ticket claimed rather than handed off, which is the honest
state: work started, nothing verified.

The comment rule follows from the same fact. Where a building agent comments at
all, it attributes its numbers **to itself** and never presents them in the shape
of a gate result. A self-measured total in a gate's clothing makes every downstream
phase optional in practice, because the ticket already reads as done.

Reading, commenting and assigning use `tracker.commands`. The dependency reading
that feeds the plan phase's partition is `tracker.dependencyReading`, which states
both the command and how to tell blocker from blocked — that direction is the
whole content of the reading, and a tracker's own CLI may report it ambiguously or
backwards.

## Build environment awareness
Where `build.testStack` names something the tests need that the environment might
not have, the build command must match the environment — and **a skip must never
masquerade as a full pass**:

- **Where the need is met** the **full** suite must run, with no skip flag. Skipping
  here silently masks coverage.
- **Where it is not** the suite skips those tests via `build.reducedSuiteFlag`; a
  green from such a run is **partial** and must be reported as such, never as full
  verification.

The script has **no env/cwd/fs access**, so it cannot probe the environment
itself. Detection lives in the agents: every build/test step (per-ticket
implement, the green gate, fix, rework) carries a **build-environment policy**
instructing the agent to (a) honour a `container=true|false` declaration if given,
else (b) probe as `build.testStack` describes, then run the full command when the
need is met or append the skip flag when it is not — and in the skipped case
**state in its result which tests were skipped**. The green gate carries a
`partial` flag it sets when it skipped, and the final report surfaces it.

Where `build.testStack` is `none` there is no conditional skip: `BUILD_POLICY` has
no environment branch, no probe and no partial verdict, and `partial` is always
false. That is not the same as always-green — it means the project has no way to
run a *reduced* suite, so any green is a full one.

### The build invocation is scope-bound (a rule, not an accident)
**The invariant.** Every build command this workflow generates targets **exactly
the declared build scope** — `build.module`, run from `build.runFrom` — and never
widens beyond it. Where the profile answers `build.scopeInvariant`, that slot
supplies the phrase naming the wider scope the commands must never reach;
`BUILD_POLICY` states it in the generated prompts and the phrase is pinned there
the way req #18 pins throw messages, because a check greps for it. The profile
also supplies **why** — a wider scope that is merely a bigger test run and one
that reaches for other toolchains are different hazards, and the prompt says which
this project has.

**Where the anchor lives.** A relative build command is anchored only by the
prompt sentence naming the directory: reword or drop that clause in a rebuild and
the command has no anchor left. So the *command* and the *prompt* are both
required to carry it — the gate prompt names `<worktree>/<module>` on the same line
it interpolates the clean build command, and the default command form should be
one that cannot reach the wider scope at all.

**The default is a default, not a constraint.** `build.command` and
`build.cleanCommand` are what an unconfigured run executes, including inside the
profile's container variant where the `build=` **token** form cannot pass a
multi-word replacement (the args string is split on whitespace and commas, so a
multi-word command survives only in the object form). A run that wants a different
invocation overrides in the object form — and the invariant binds the override
too. The profile records which form the project's own convention prefers and why
the shipped default differs, where it does.

**One thing the invariant does not license.** Scope-bound does not mean
`clean`-safe. Where a `clean` in one scope can delete an artefact another scope's
tests need, the profile says so under `build.scopeInvariant` and req #23's
preparation packages rather than cleans.

Where `build.scopeInvariant` is `none` — one build scope, nothing wider to widen
to — `BUILD_POLICY` states where the commands run and stops there. The invariant
is not weakened; there is simply no second scope for it to exclude.

## What a worktree isolates (files, and nothing else)
`isolation: 'worktree'` buys an agent its own checkout. That is the entire
guarantee. Three things a reader reasonably assumes travel with it do not, and
each has a rule below — written here so nobody rediscovers them from a false red.

| Resource | Isolated per agent? | What holds it instead |
|---|---|---|
| **Files** | Yes — one checkout per worktree agent | The engine, on request. |
| **Host ports** | No — whether that matters is `concurrency.portsIsolated` | The profile, by measurement. |
| **`concurrency.sharedResource`** | No, and cannot be | An explicit in-process ceiling — *Building agents run under a ceiling*, below. |
| **The parent session's working directory** | No, and the agents that need no checkout never ask for a worktree | Prompt text — the `LOCATION_CHECK` block, *Location check* below. Any agent that runs git in a checkout asks for a worktree, read-only or not. |

### Ports, and what the answer retires
`concurrency.portsIsolated` is a **measurement the profile owns**, not an
assumption this spec may make: a project whose tests bind fixed ports cannot run
two suites at once, and one whose tests bind OS-assigned ports can. The profile
states which, and how it was measured — an assumed answer here is the kind of
claim that reads as coverage and is not.

Where the answer is yes, running the project's own suite by hand beside a live
AfkBuild is safe. It does *not* retire one-run-per-repository, whose reason was
never ports (below).

### The working directory is not isolated, and most agents are steered by prompt text
The agents that **write files** ask the engine for a worktree — the implement
fan-out, each serial implement pass, and integrate — and so does any agent that
**runs git against a checkout**, even a read-only one (below). **Every other agent
inherits the parent session's working directory**, which may point at a *previous
run's* worktree: observed, with resolve and plan reading a stale checkout, so plan's
per-ticket file lists described a tree nobody was building. Nothing in the engine
prevents that. The `LOCATION_CHECK` block on every prompt is the whole defence.

#### A read-only agent still needs a checkout it owns
Observed 2026-08-11, `wf_19296d93-df2`: `report:commits` is spawned without
`isolation: 'worktree'` — reasonably enough, since it writes nothing — so it
inherited the session's working directory, which is the *user's own checkout*.
Another session switched that checkout's branch mid-run. The reporter ran the
`LOCATION_CHECK` every agent carries, saw a branch it did not expect, and correctly
refused to write. The result: a 93-minute run that had already gated green,
reworked, passed an independent audit and closed its ticket produced a final report
reading *"stopping without writing anything"*. Everything had landed. The artefact a
human reads said the opposite, because someone typed `git switch` in another window.

So an agent that reads git state gets its own worktree even though it writes
nothing. The cost is one worktree the engine removes again when it comes back
unchanged. The alternative — exempting read-only agents from the location check —
is the worse trade: it puts a carve-out in the one rule that keeps agents from
acting in the wrong tree, and it does so on the agent whose output a human reads
**last**, where a wrong answer has no later phase to correct it.

An agent that needs no checkout at all still asks for nothing. The rule is about
never inheriting a working directory *the run does not own* in order to run git in
it.

The *shape* is the fact to carry — **steered by prompt text, not by isolation**.
The count of call sites lives in a check (S45), not in prose that a later call
site would falsify.

### A known startup race is absorbed once, never papered over (a standing rule)
Where `browser.knownRace` (or any equivalent the profile records) names a startup
race the project cannot close — a reserve-then-bind window, a port handed to a
runtime that binds it later — the gate **re-runs that red once** before believing
it. Re-running cannot mask a regression, because a deterministic failure fails
both attempts; leaving it unabsorbed can burn every round of fix agents on an
environment.

The rule is generic; the signature is not. The gate satisfies it through the
matching entry in `nonDefectReds` (*Known non-defect reds*), which is the single
place that signature is written down. Two copies of a red signature drift, and the
drifting one is invisible.

### One AfkBuild per repository (the surviving reason)
Where ports are free and builders run under a ceiling, the natural reading is that
two concurrent runs became safe. They did not, and the reason is sharper than "a
resource is shared":

**`withBuildSlot` is in-process.** It holds at most `BUILD_SLOTS` concurrent
builders *within one workflow run*, and knows nothing about a second run. Two runs
on one host therefore permit **`2 × BUILD_SLOTS`** builders against the one
`concurrency.sharedResource` — the ceiling silently doubles. It protects a run
from itself, not the host from two runs.

**What it does not restrict: one run may build several tickets.** "One ticket per
run" is retired — rework is serialised per worktree (*Rework serialisation*) and
close-out audits every finding against the integration branch, so a multi-ticket
run no longer puts two writers in one directory. That retirement holds from a
checkout whose `AfkBuild.js` carries it; an older script still races.

## Building agents run under a ceiling (a ceiling, a reuse rule, a teardown rule)
Worktrees isolate files, and the profile says whether ports isolate themselves.
`concurrency.sharedResource` is what stays shared no matter how many worktrees
there are — every building agent draws on the same one.

**The engine's cap counts the wrong thing.** The workflow engine limits concurrent
agents to `min(16, cores - 2)`. That number counts *agents*, and it moves with the
core count of whatever machine runs next rather than with the resource the builds
actually consume. `concurrency.calibration` says what the real ceiling is here and
how it was measured. An explicit number is the point: it can be calibrated, and it
can be overridden.

**The rule: `buildslots`, enforced by a semaphore.** Declare the ceiling as
`const BUILD_SLOTS` from the `buildslots` config key (default
`concurrency.buildSlotsDefault`) and a plain-JS limiter `withBuildSlot` around
**every** `agent()` call whose agent runs a build — implement (both shapes), the
green gate, the red-gate **fix** agents, and **rework**. The default is
calibrated, not guessed, and the calibration is written down so the next host can
recalibrate instead of guess.

**Why a semaphore rather than batching the fan-out.** Chunking the implement
groups and awaiting each chunk is less code, but it is a barrier: the slowest
agent in a chunk holds the whole chunk, and there is no cross-item context here to
justify one — only a resource limit. A semaphore frees each slot as its own agent
finishes, and it holds the ceiling across **all** build-capable call sites rather
than the one fan-out. A ceiling on the implement fan-out alone is a half-measure:
rework fans out across worktrees too, and the fix agents build inside the gate
loop. The limiter is plain JS and stays inside the shapes req #19 left standing —
name none of the retired ones in the generated text, not even to disclaim them
(req #30 says why).

**A resource that accumulates needs a second rule.** Where
`concurrency.reuseRule` names a setting under which the build's own resources are
never reclaimed, every build command carries the profile's disabling export, and
its exact spelling is a pinned substring. The profile states why: the reason is
always some variant of *the reuse key includes the working directory, and this
workflow mints a working directory per agent*, so worktree-per-agent and reuse are
incompatible by construction.

**Two problems, not one.** Concurrency causes the crash; accumulation persists
*across* runs. The ceiling alone leaves the second one, which is the one that
outlives the run that caused it.

**Teardown is stated positively.** Where `concurrency.teardownRule` applies, the
prompt names **what to kill**, never what not to — the profile supplies the pinned
phrase, the command, and the reason. It also names the spelling that must appear
**nowhere** in generated text: a prompt that spells out the forbidden command
half-reads as licence to run it, which is the same negation trap the retired
worktree-prep trigger closes.

**Reclaim that a human owns is never generated.** Where
`concurrency.reclaimIsHuman` names cleanup an agent is not permitted to perform,
it belongs in `docs.operatingManual` as something a human runs between runs. The
workflow never generates it and no agent prompt asks for it — an agent told to run
a command its permission layer denies stalls rather than cleans up.

## Browser e2e awareness
Where `browser.present` is yes, the behaviour `browser.observableBehaviour` names
is exercised **only** by the browser suite `browser.harness` drives. The ordinary
build never drives a browser, so such a ticket can pass the ordinary gate while its
real behaviour is broken. The browser policy mirrors the build-environment policy
exactly — **probe → run-or-skip → report partial, never silent** — but for the
browser capability:

- **A browser run needs everything `browser.requires` names.** All present -> the
  green gate **runs the suite** as part of verification. Any absent -> the suite
  reports no results, the gate's browser-suite count is **zero**, and the gate
  **states browser e2e was SKIPPED**; it must never report a browser-unverified
  result as fully green. The gate reports the *count*; "did the browser suite run"
  is derived from it — see *The gate's evidence*.
- **`browser.unavailableWhen` is an architectural limit, not a flake — do not
  paper over it.** Where the profile says a variant structurally cannot run the
  suite, the policy encodes that SKIP honestly rather than pretending coverage.
  Treat a declaration matching that condition, or a probe that finds a requirement
  missing, as browser-unverified.
- **Honesty rule (carries into Close-out).** A browser-observable ticket the gate
  could NOT browser-verify must **not** be closed silently. The browser-unverified
  condition rides through to Ticket close-out and is treated like a partial outcome
  for such a ticket: close-out states plainly that browser e2e did not run, so a
  human knows the green is unverified for exactly the behaviour that ticket is
  about. A ticket that is not browser-observable is unaffected — there is nothing
  to browser-verify.

As with the build environment, the script has **no env/cwd/fs access** and cannot
probe the browser itself — the detection lives in the green-gate (and fix/rework)
agent prompts, which honour a `container=true|false` declaration first, else probe.
The green gate reports the browser-suite count alongside the `partial` flag and the
final report surfaces both.

**Where `browser.present` is no, the whole surface is absent, not skipped.** Resolve
classifies no ticket as browser-observable, Plan demands no browser test, the gate
schema carries no suite count, `BROWSER_POLICY` is not generated, and no ticket can
be browser-unverified. The report says the project **has no browser suite** rather
than that one was skipped. The distinction is the point: a skip is a measurement
that could have happened and did not, and reporting an impossibility in the
vocabulary of a skip invites a reader to go looking for the missing run.

## Language-server awareness (prefer resolution over grep, but probe first)
Where `skills.codeNavigation` names a skill, the host may have a language server
that resolves symbols properly — references, implementations, call hierarchies,
document outlines — and an agent that greps for an identifier instead is both less
accurate and more expensive in context. AfkBuild's subagents inherit the harness
`LSP` tool already; what they lack is any reason to reach for it.

**The guidance is not written here.** The named skill carries which operation to
prefer for which question, the health probe, the costs and the traps;
`skills.codeNavigationProbe` names the section inside it that defines the probe.
The generated prompts *point at that section* and never restate its procedure.
Generate the hook, not the content: this is the one place in the spec where the
content deliberately lives outside it, because the guidance changes with the
installed tooling and the spec changes only by regeneration.

**The probe cannot live in the script's preflight.** Preflight is pure JavaScript
with no filesystem, environment or tool access, so it cannot call `LSP`, cannot
run a shell, and cannot see whether a server exists. The probe therefore rides a
**single low-effort agent spawned once per run**, immediately after the run
banner and before phase 1 — not one per ticket, and not folded into a per-ticket
resolve agent, where it would run N times and produce N verdicts of which the run
would log one. Its result is a per-language verdict, `log()`ed beside the banner
so the run says which servers it had rather than leaving it unknown.

**"Responded" is not "resolved the project", and the verdicts are per language.**
A server can answer every call from a bare syntax tree and return a confident
undercount with no error. The probe must establish that the project was actually
resolved — the named skill says how, by cross-checking against a count the agent
obtains another way — and an **unresolved server is recorded as unavailable**, not
as present. One language's verdict says nothing about another's: probe each
language the ticket set touches and record them separately.

**A per-run verdict does not transfer into a per-ticket worktree, and the spec
must not pretend it does.** Every writing agent gets its own worktree (req #40),
and a Java server's index is keyed on the working directory, so each worktree
carries its own cold index — the run-level verdict establishes only that the
servers exist and can resolve *this project's* layout. An agent that relies on an
answer inside its own worktree re-checks it there, by the same cross-check, at the
cost of one extra query. Say this in the prompt rather than implying the run-level
probe covers it, and note the arithmetic it implies: a fan-out of N worktrees pays
the index N times, which is the reason using a language server stays a per-agent
choice and never a mandated step.

**Advisory, always — a language server is never a dependency.** No preflight
failure, no abort, no blocked ticket and no non-green gate may originate in a
missing or unhealthy server. A run with no server available completes on grep and
file reads, and reports the verdict as *absent* rather than as a degradation. This
matters more than the accuracy it buys: the whole surface is an optimisation, and
an optimisation that can fail a run is a defect.

**Where `skills.codeNavigation` is `none`, the whole surface is absent.** No probe
agent is spawned, no verdict is logged, no prompt mentions symbol resolution, and
nothing is reported as skipped — the run greps, as every run did before this
requirement existed.

## The gate's evidence (a green carries its numbers)
A gate result states a verdict **and** the measurements behind it. Observed
2026-08-07: a gate agent's first structured-output call failed validation and its
retry emitted the minimal legal object, `{green: true}` — over a run that had just
executed 621 unit tests, 436 integration tests, all eleven browser-e2e suites and a
clean formatter check. The run then reported that frontend behaviour was
browser-UNVERIFIED. The build was honest; the report was not. A schema whose only
required field is `green` does not merely *permit* that answer — it teaches a
retrying agent what the cheapest legal one is.

So the gate result carries its evidence as **required** fields, and an
information-free green becomes inexpressible. **The rule is generic; the field
list is not.** `build.evidenceFields` supplies the required list verbatim, plus
where each number comes from, because "unit tests" and "integration tests" are
names for a *particular* project's test tiers. The rule the list must satisfy:

- `green` — the verdict — is always required, and never alone.
- Every measurement the verdict rests on is a **required** field with a stated
  source, so a required field never arrives without a way to fill it. The source
  is a **place** — the directory or artefact whose contents the agent reads — and
  not the name of the tier, for the reason the subsection below gives.
- A tier that can be *skipped* is a required field with a **sentinel**, never a
  nullable one: nullable re-opens the same information-free hole, while "skipped"
  is a measurement the run must *state*, not omit. The sentinel's description is a
  pinned substring so it cannot regenerate into a nullable field.
- A tier a project **does not have** gets no field and no sentinel. Inventing one
  would report a skip that never happened, which is the same dishonesty pointed
  the other way.
- `buildLine` — the build tool's own verdict line, verbatim — is always required
  and is never the shell exit code (a `tee` wrapper prints it empty even on
  success).

Where `browser.present` is yes, the suite count is one of those measurements and
its two derived booleans follow below.

**Derive, do not ask twice.** Whether the browser suite ran is `browserSuites > 0`,
computed by the script. The browser-unverified condition that rides into close-out
is its negation, computed the same way. Neither is a schema field and neither is
asked of the agent: a value the script can derive is a value an agent can get
wrong, and the observed failure is exactly an agent getting it wrong.
`browserFailures` stays — optional, for the failing or skipped lines themselves.

**A re-gate merges; it never replaces.** A later gate may change the *verdict*; it
must never erase what an earlier one *measured*. This governs **both** re-gate
sites — the red-gate fix loop's rounds 2 and 3 as much as the post-rework re-gate —
because the erasure is the same in each. Both assign through one
`mergeGate(standing, next)` helper:

- Every field `next` supplies wins, so the verdict is always the latest one.
- A field `next` omits retains the standing value, so an optional field going
  absent blanks nothing.
- When a supplied measurement is *lower* than the standing one, the merge appends a
  note to **`measurementDrops`** naming the field and both values
  (`<field> 436 → -1 (skipped)`). The later number still stands — it speaks
  for the code actually being shipped — but the earlier measurement is on the
  record rather than gone, and the report prints the list.

A measurement is never maxed forward into the verdict: a browser suite that ran
before rework says nothing about the code after it.

### Two measurements of the same shape need two places, not two names
Observed twice. 2026-08-10, `wf_966255b5-5c1`: `gate:round-1` returned
`surefireTotal 625, failsafeTotal 453` and `gate:post-rework` returned
`surefireTotal 454, failsafeTotal 625` — the same two numbers, assigned to
opposite keys. Nothing was lost (1078 → 1079, green both times), but
`measurementDrops` then reported `surefireTotal 625 → 454` as if a third of the
unit tests had vanished. 2026-08-11, `wf_156742e6-630`: a different agent role,
the same confusion — a self-report called the failsafe total "511 unit/DB tests"
and never mentioned the 680-test surefire tier at all, so a reader comparing it to
an earlier run's 667 saw a collapse that never happened.

The cause is not carelessness. Both tiers print `Tests run:` in the same format,
so a prompt that names them by **tier** asks the agent to infer which total is
which from something the log does not say. Two names for one shape is a coin flip
performed by a language model.

So each measurement's stated source is the **place it is read from** —
`target/surefire-reports` against `target/failsafe-reports` — and where two
required fields are read from the same-shaped artefact, the gate prompt names
**both** paths. The rule is generic; the paths are the profile's
(`build.evidenceFields`).

What this protects is narrower than it looks, and worth naming: the drop detector
is the only signal the run has for *tests disappeared*, and spending it on label
noise trains its reader to ignore it. A check that cries wolf is worse than no
check, because the next drop is real.

### A green covers every scope the run can change

`build.command` names **one** build scope. A repository with a second scope that
has its own tests — another module, a front end with its own runner, a package
whose suite the primary build does not drive — hands the gate a blind spot shaped
exactly like that second scope, and the blind spot is invisible in the gate's own
output: every number it reports is true, and none of them is about the code it
did not check.

**So the gate runs `build.secondaryChecks` too, and their totals are evidence
fields like any other.** Not as an optional extra after the build, and not only
when the run's tickets "look like" they touched that scope — a rework agent, a
red-gate fix agent and an implement agent are all free to edit any file in the
worktree, so which scopes a run *can* change is every scope it has.

**The failure this closes is not hypothetical, and it is quiet.** Observed
2026-08-10: the gate ran the primary module's build only. An implement agent had
run the second scope's suite itself and reported it green in its own summary; a
rework agent then changed files in that scope, the gate re-ran the primary build,
reported green, and the run closed its ticket as done. The second scope's suite
was red the whole time. Every individual statement in the report was true — the
primary build's numbers were real, and the second scope's number was real *when
the implement agent measured it*. What was false was the join.

Hence the rule that generalises past this one project:

- **A measurement in the report comes from the gate that is being reported on.**
  An agent's account of a suite it ran at an earlier commit is not evidence about
  the code being shipped, and a report that presents the two side by side asserts
  a verification nobody performed. Where an implement agent runs a check of its
  own, that is its business — but the *gate* is the only measurement the run may
  report as verification, which is why the second scope's total must be one of
  the gate's own required fields rather than prose lifted from somewhere upstream.
- **A skippable secondary check takes a sentinel, exactly like a skippable
  tier.** The same rule as above: required with a sentinel, never nullable and
  never omitted, so "we did not check that scope" is a thing the run states.
- **Where `build.secondaryChecks` is `none`, generate none of it** — no command,
  no field, no sentinel. The report then says the green covers the primary scope,
  which is the honest statement for a repository that has only one.

### A scope the run can change is not always a scope it may change

The section above establishes that **every scope the run can reach must be
verified**. This one is its complement, and the two are easy to collapse into
one: a scope can be inside the verification fence and outside the *authorship*
fence at the same time. Checking a scope is how the run avoids lying about it.
Not editing that scope is how the run avoids taking work that belongs to someone
else.

**Some code in a repository has an owner who is not this run.** A dedicated test
engineer's suite, a generated-artefact tree, a vendored dependency, a directory
another team's pipeline writes — each is a place where an unattended agent's
edit is not a bug in the ordinary sense. It compiles, it may even be an
improvement, and it still lands as a stranger's commit in someone's working area,
discovered later by the person whose branch it collided with.

**An agent will not infer this.** It sees one worktree, one repository, one
ticket that mentions a behaviour, and a file that needs changing to make the
behaviour testable. Ownership is not visible in the filesystem, and every
incentive in the prompt points at making the ticket pass. So ownership must be
*stated*, in the prompt, as a fence — not implied by a ticket that happens not to
mention the directory.

Hence `build.readOnlyScopes`: zero or more paths this run may **read**, may run
the profile's own checks against, and may not **create, modify, delete or move a
file within**.

- **The fence goes on every agent that writes.** Implement, rework, and any
  red-gate fix agent — each is free to edit any file in the worktree, which is
  precisely the property that made the verification rule necessary and is what
  makes this one necessary too. A fence on the implement prompt alone is not a
  fence; rework is the phase running under the most pressure to make one more
  thing pass.
- **A fenced scope is still verified.** Where a path appears in both
  `build.readOnlyScopes` and `build.secondaryChecks`, both apply, and they do not
  conflict: the gate runs the check, and nothing edits the code. That combination
  — verified, not authored — is the normal state for another owner's tests, and
  a generation that reads the fence as permission to stop checking has inverted
  the requirement.
- **Hitting the fence is a report, not a workaround.** An agent that concludes
  its ticket requires a change inside a fenced path stops that ticket, says
  which path and what change, and lets close-out carry it as a hand-over item.
  It does not implement the change elsewhere to route around the fence, and it
  does not silently drop the requirement — a fence that produces a quiet
  half-implementation is worse than no fence, because the ticket then closes over
  work nobody knows is missing.
- **The fence is a standing property of the repository, so it lives in the
  profile — never in a ticket, and never in a run flag.** Ownership does not
  change per run, and the two alternatives both fail in the same direction. A
  flag defaults wrong eventually, and the run where it does is the run that
  clobbers the owner's work. A ticket-supplied fence is worse still: it puts the
  words *you may skip this* into text an agent is reading for instructions, and
  an agent under pressure will find them.
- **Verification may escalate; it may never de-escalate.** The general form of
  the previous point. Ticket text may ask for *more* checking than the profile
  mandates — a ticket that declares itself browser-observable is honest input.
  Nothing a ticket says may reduce what the gate runs, remove a fence, or lower a
  required field to a sentinel. Generate no path by which it can.

Where `build.readOnlyScopes` is `none`, generate no fence block at all. An empty
one reads as a considered boundary where there is none.

## Waiting on a long build (detached start, one blocking call)
A full build here takes `build.expectedDuration` — long enough to outlast one
shell call, so the call times out and leaves the build running detached anyway.
Every build-running agent (implement, green gate, fix, rework) therefore carries a
**`WAIT_POLICY`** block telling it how to wait. The discipline is generic and the
number is not: a project with a fast suite still gets the block, because the
failure it prevents is an agent spending its turns rather than its wall-clock.

- **Start detached, record the pid:**
  `nohup <build> > <log> 2>&1 & echo $! > <log>.pid`.
- **Block once per check**, on a long timeout:
  `timeout <n> bash -c 'while kill -0 $(cat <log>.pid) 2>/dev/null; do sleep 20; done'`.
  If that call returns while the pid is still alive, block again the same way.
- **Turns are the scarce resource.** `true`, `echo waiting`, `wc -l <log>`, or
  waiting on a Monitor notification that may never arrive each spend a turn and
  buy nothing. Observed 2026-08-07: an agent burned ~60 turns of filler and then
  **died mid-poll**, aborting the whole workflow with
  `agent({schema}): subagent completed without calling StructuredOutput` while
  reporting **zero agent errors**. The result it never returned was the run.
- **The verbatim build line is the result.** Read the build tool's own verdict
  line out of the log — the one `build.evidenceFields` names as `buildLine`'s
  source — along with the failing test lines. The shell exit code is not the
  result: a `tee` wrapper prints an empty status even on success. No success line
  means not green.
- **Emit the result while turns remain.** Once the build line is in hand, stop
  investigating and return the structured output.

**Orphan recovery, for whoever arrives after that crash.** The signature above
means *the agent ran out of turns waiting*, not *the build broke* — nothing is
known about the build until its log is read. And a detached build **survives the
death of the agent and of the workflow that spawned it**: find the orphan in the
process table, block on its pid the same way, and read its log. Re-running a build
whose log is already on disk is waste; that is how the killed 2026-08-07 run was
salvaged.

## Fresh-worktree preparation (a step, never a discovered red)
An isolated worktree is a clean checkout: no build output, and none of the
git-ignored generated files a project needs. Each absence fails in a way that
reads like a code defect, so the build-running agents carry a **`WORKTREE_PREP`**
block and prepare the worktree *before* they build.

The items are the profile's `worktreePrep`. Each one supplies three things, and
the generated block states all three because each defends a different mistake:

- **A trigger, stated positively and only positively.** The canonical one is *this
  worktree has no build output yet* — that phrase is a pinned substring. A trigger
  phrased around what the run's tickets *touched* is the retired form: it was
  disproved by a run that touched only backend files in a new worktree and hit the
  red anyway. Where the profile records a retired trigger, it must appear **nowhere**
  in the generated text, not even as something to avoid — a prompt that names it
  half-reads as licence to use it.
- **The symptom.** What the agent will see if it skips the step, named precisely
  enough to recognise. The expensive symptoms are the ones that read as genuine
  code defects, because they invite an agent to "fix" correct code.
- **The command**, carrying its own directory anchor (see *The build invocation is
  scope-bound*), so it cannot fail obscurely from an inherited cwd.

**These are preconditions, not flakes.** A build failing on one fails identically
on a retry, so they stay off the re-run-once catalogue below: prepare the worktree,
then build. Where `worktreePrep` is `none`, the block still says so — a project
that needs no preparation is a fact worth stating, and an omitted block is
indistinguishable from a dropped one.

## Known non-defect reds (re-run once, then believe it)
Some red signatures are environmental rather than code, and the gate has nothing
telling it so — it can spend every round of fix agents chasing one. The green gate
carries the profile's `nonDefectReds` as a **`NON_DEFECT_REDS`** catalogue with one
instruction: on a match, re-run the same command **once**; report red only if the
second run fails the same way, and name the matched signature in `failures` when it
recurs. A deterministic regression fails both runs, so re-running once cannot mask
one.

The catalogue is the single place each signature is written down. A signature
recorded twice — once here and once in the prose that explains it — drifts, and
the drifting copy is invisible.

**An empty catalogue still generates the block**, stating that no signature is
known for this project and that every red therefore counts on its first
occurrence. Omitting the block instead would be indistinguishable from losing it,
and losing it is quiet: the run merely looks slow, then red.

The worktree-preparation items above are preconditions and are **never** on this
list — re-running an unprepared build cannot make it pass.

## Location check (every agent confirms where it is)
Only the file-writing `agent()` call sites ask the engine for an isolated
worktree; **most agents inherit the parent session's working directory**, steered
by prompt text alone (see *What a worktree isolates*). Observed: resolve and plan
ran with the cwd pointing at the **previous run's worktree**, so plan built its
per-ticket file lists from a stale checkout. Every agent prompt therefore carries
a **`LOCATION_CHECK`** block:

- **Move first, explicitly.** `cd` to the directory the prompt names — the
  configured repository root for the read-only phases (resolve, plan, review,
  finding audit, report), the named worktree for the rest — rather than trusting
  an inherited cwd.
- **Confirm before the first write and before any mutating git command.**
  `git rev-parse --show-toplevel` prints the directory the prompt named, and
  `git rev-parse --abbrev-ref HEAD` prints the branch it named.
- **Stop on a mismatch:** report it as the result's problem / blocked reason and
  write nothing. A run that stops is recoverable; a run that builds against the
  wrong checkout is not.
- **An agent given its own isolated worktree** confirms the inverse — its
  toplevel is *not* the main checkout — and returns it as `worktreePath`.

### The branch check is not the same question for the two agent kinds

The rule above is written for an agent that **inherits** a working directory,
where the branch under it is evidence about whether it is standing in the right
place. For an agent the engine **gave** a worktree, it is not evidence of
anything: the engine picks that worktree's starting point itself — typically the
default branch's remote tip — and the run's base is whatever the *prompt* names.
Those two differ by construction on any long-lived branch, and neither is a fault.

So the block states both cases and says which supersedes:

- **Inherited cwd** — confirm the directory *and* the branch, and stop on a
  mismatch. Unchanged; this is the stale-checkout defence.
- **Own worktree** — confirm the toplevel is not the main checkout, then **create
  the ticket branch off the base the prompt names** and confirm *that*. The
  starting branch the engine chose is a starting point, not a claim about the
  base, and a divergence from it is expected. The only stopping condition here is
  a base that cannot be resolved at all.

**Why this is written down rather than left to judgement.** Observed 2026-08-10,
run `wf_b8ee5958-14d`: an implement agent opened its worktree, found the engine
had branched it from the default branch's remote tip, compared that with the base
its prompt named, found no ancestor relationship in either direction — correctly,
since the two had long diverged — and stopped before writing anything. Earlier
runs with the same block had done the opposite: read the engine's branch as a
starting point and switched off the named base without comment. Both readings are
available from a block that states only the inherited-cwd rule, so which one
happens is a coin toss, and a run that works until it doesn't is worse than one
that fails every time. The loud failure was the lucky direction.

The counter-argument, since it is not silly: an agent that switches branches
without checking could mask a genuinely stale worktree. It cannot here — the
toplevel check above already establishes the directory, and the branch is created
from a ref, not inherited. Directory and branch answer different questions, and
conflating them is what produced the coin toss.

## The seam-placement check (only where a human agreed the seams)
Every ticket reaches the implement phase with a list of seams and its provenance
(req #31): **named on the ticket** by a human, or **inferred** by the plan phase
because the ticket named none. That makes one question askable that was not
askable before, and that no other axis asks: do the tests this ticket added
observe behaviour at those boundaries, or somewhere more convenient? A test at
the wrong boundary passes, proves the checklist, and couples the suite to an
internal detail the next refactor breaks. Until the seams became an artefact
there was nothing to compare a test against, so nothing in the run noticed.

### The check runs on agreed seams only, and says so on the rest
**Agreed seams — the check runs.** The ticket named the boundaries before any
test existed; a human's intention and the implementer's tests are two
independent things, so comparing them is a real observation.

**Inferred seams — the check does not run, and the run says `not checked`.**
The plan agent derived the list from the ticket text and the implement agent
tested against that same derived list. Asking a third agent whether the second
honoured the first's guess compares a guess with a reading of the same guess. It
would nearly always pass, it would carry a check's authority while observing
almost nothing, and it would make the run read as more scrutinised than it is.
That is the failure this repository's verification work keeps rediscovering — a
row, a field or a verdict that reads as coverage and is not — and adding another
instance to the same list would cost more trust than the observation is worth.

The counter-argument, recorded because it is not silly: a derived list is still a
stated intention, and a test ignoring even that is worth surfacing as a weaker
observation. It is rejected here for two reasons. First, that signal already has
a channel and a stronger one: req #31 tells the implement agent to put a seam it
believes wrong or missing into `seamFindings`, which the report folds into
`followUps` — that is the agent closest to the code reporting on the list it was
handed, before the tests exist. A reviewer's second opinion on the same guess
adds authority, not information. Second, a weaker observation reported alongside
a real one is read at the strength of the stronger; the honest report is the one
that names what was not examined.

**Provenance is read from the plan, never re-derived by the reviewer.** The
predicate is the same one `ticketBlock` printed for the implementer — agreed
means the plan entry carries `seamsInferred === false` *and* a non-empty list.
Anything else is inferred, so a dropped or missing flag understates confidence
rather than claiming an agreement (the `{green: true}` lesson). A reviewer asked
to judge whether the seams *look* agreed would be answering a question only the
ticket can answer.

**The run forces the verdict for an inferred ticket.** The reviewer is told to
set `notChecked` and not to judge placement; the script then writes that verdict
itself, from the provenance, whatever came back. The prompt says plainly that it
does — a field an agent is told to fill and the workflow discards is a promise it
does not keep (observed 2026-08-07). Belt and braces on purpose: the guarantee that an
inferred ticket can never read as checked must not rest on an agent following an
instruction.

### A mismatch is reported, never reworked
A seam mismatch is classified with the `niceToHave` findings: it reaches the
report's `followUps` and no rework agent. The reasoning, because the classification
is not a labelling choice:

`mustFix` is mandatory-fix machinery with a close-out interlock. A `mustFix`
finding goes to a rework agent that must apply it, then an independent audit
re-reads it out of the code on the integration branch, and anything the audit
cannot locate lands in `unlandedKeys` and **holds the ticket open regardless of
gate colour** (req #21). That is the correct treatment for a checklist violation,
a correctness bug or a security hole — things with one right answer, where a
rework agent declining is itself the defect.

A seam mismatch is not that. Moving a test to another boundary is a redesign of
the test suite, and a rework agent can be right to decline: the production seam
the reviewer wants may not exist, or the agreed list may be the thing that is
wrong — the ticket author owns that list, not the run. Every decline would then
become an unlanded finding blocking close-out on a ticket that is green and
proves its checklist. This is the same argument that kept refactoring out of
rework (req #31): a judgement with a legitimate "no" must not be routed through
machinery that treats a "no" as an unlanded fix.

So the mismatch goes where the other seam signal already goes. The follow-up line
is **derived by the script from the verdict**, not filed by the reviewer as a
finding: the reviewer is told not to raise seam placement as a `mustFix`, and the
classification is then a property of the code rather than of an enum an agent
picked. Both directions of the seam conversation — the implementer's objection to
the list, the reviewer's objection to where the tests landed — arrive in one
place, addressed to the human who agreed the seams.

## Rework serialisation (why review and rework are not one pipeline)
A sequential run deliberately builds its whole ticket chain in **one shared
worktree** (see req #12), so every ticket in that chain carries the *same*
`worktreePath`. Two rework agents pointed at one directory each `git switch` to
their own branch, and the switch silently discards whatever the other had not yet
committed. Observed 2026-08-06: the worktree cycled through six branches in
minutes, three of five findings were lost — one agent wrote and green-tested its
fix twice and lost it both times. No error, no red build, and six tickets
transitioned to `Done` over work that was not there.

The shape that holds:

- **Review fans out** without restriction — it is read-only, so it cannot lose
  anyone's edits.
- **Rework agents sharing a worktree run one at a time.** Group the tickets
  needing rework by `worktreePath`; groups proceed **in parallel** with each
  other (different directories cannot collide) and **serially** within a group.
- **Rework proves its work from the branch ref, not the working directory.** The
  directory an agent is standing in may have been switched under it, so
  `git status` there is not evidence. `git rev-parse <branch>` before and after,
  and `git show <branch>:<file>` / `git diff <main>...<branch>` per finding, are.
- **Do not give each rework agent its own worktree.** Git refuses to check out a
  branch that is already checked out elsewhere, so that route needs a force flag
  — which reintroduces the same lost-work hazard in a new shape.

## Model routing (which agent thinks, which agent executes)
Not every phase needs the strongest model. AfkBuild splits its agents into two
tiers, each with a config knob (see *Input*):

- **`modelBuild` tier (default `sonnet`)** — the *execution* agents: **resolve**,
  **implement** (all passes, plus green-gate **fix** and review **rework**),
  **integrate**/reintegrate, the **green gate**, the close-out **finding audit**,
  **close-out**, and **report**.
  By the time these run, the plan has already named the files, approach, and
  test strategy, so the work is transcription + disciplined TDD — a faster,
  cheaper model does it well, and most of a run's tokens are spent here.
- **`modelThink` tier (default: unset = inherit the session model)** — the
  *judgment* agents: **plan** (partitioning, test strategy, planning-defect
  calls — errors here cascade into every implement agent) and **review** (the
  adversarial two-axis pass that decides what counts as mustFix).

Mechanics: the script passes `model: <value>` in the `agent()` opts for the
`modelBuild` tier; for the `modelThink` tier it passes `model` **only when the
knob is set** — an unset `modelThink` must OMIT the option entirely so the agent
inherits the session model (never hardcode a "default think model"). Both knobs
are validated in preflight (`sonnet|opus|haiku|fable`); an unknown value throws
before any agent spawns.

Tier notes (why the borderline agents sit where they do): **resolve** stays on
`modelBuild` but no lower — its browser-observability classification and
ambiguity-flagging feed the whole run; **integrate** resolves merge conflicts
and needs real judgment, so it must never drop below the build tier; the
**green gate** is mostly mechanical (run build, report failures, attribute by
file-ownership map) and is fine on the build tier; **close-out** and **report**
are mechanical tracker/git transcription and would tolerate an even cheaper
model, but they are 1–2 small agents per run — the savings don't justify a
third knob, so they ride `modelBuild`.

## AFK setup (so it actually runs unattended)
- **Hand subagents the `/implement` skill explicitly.** Workflow subagents don't
  inherit your skills at startup the way the main session does, so the generated
  script must instruct each implementation subagent to read and follow the
  `/implement` SKILL.md itself — don't assume it is auto-available. On the first
  run, confirm the skill actually shows up in an agent's tool calls.
  **Address every skill by NAME through one lookup recipe, never by a
  user-specific or version-specific path.** The required skills live in two homes:
  the project-owned ones (`skills.codingStandard`, where the profile names one)
  in the repo's `.claude/skills/`, and the mattpocock/skills (`/implement`,
  `/tdd`, `/codebase-design`, `/code-review`) in the globally installed
  `mattpocock-skills` **plugin** — repo vendoring and `skills-lock.json` are gone
  (dropped 2026-08-06). State the lookup ONCE in the generated script and have
  every skill-loading subagent resolve names through it, first hit wins:

  1. `${REPO}/.claude/skills/<name>/SKILL.md` — project-owned.
  2. `"$HOME/.claude/skills/<name>/SKILL.md"` — standalone user install.
  3. `find "$HOME/.claude/plugins/cache" -path "*/skills/*/<name>/SKILL.md" -print -quit`
     — the plugin install. Its version and category directories move, so SEARCH;
     hardcoding that path breaks on the next plugin update.

  `$HOME` and `find` are for the subagent's *shell* (Read needs an absolute path),
  so tell it to resolve first, then Read. A name that resolves nowhere is reported,
  not fatal. All overridable via the `implementskill` / `tddskill` /
  `codebasedesignskill` / `codereviewskill` / `standardskill` config args, each
  taking a bare name or an absolute path. In a container the plugin cache is not
  in the image: mount the host's `~/.claude/plugins` read-only at the container
  user's `$HOME`, per `container.pluginCache`.
- **A skill that references another skill by slash-command is still a file to
  read.** The mattpocock/skills delegate to each other by slash name:
  `/implement` says *"Use /tdd where possible"* and *"use /code-review to review
  the work"*; `/tdd` says to use `/codebase-design` for the deep-module,
  interface, depth and seam vocabulary. A workflow subagent
  CANNOT invoke a slash-command skill — so whenever a loaded skill says "run the
  `/<name>` skill", the subagent must **Read that skill's `SKILL.md`** instead,
  resolving `<name>` through the lookup above. Name `tdd`
  and `codebase-design` explicitly in the implement-agent skill-loading
  instructions so the chain is actually reachable — and tell the implement agent
  to SKIP `/implement`'s final `/code-review` step (the workflow's Review phase
  owns that; the reviewer agent loads `/code-review` itself).
- **A relative link inside a skill is a sibling file, and it is readable.** A
  `SKILL.md` may link plain relative paths (`/tdd` currently links `tests.md` and
  `mocking.md`) and may ship sibling directories beside itself. Those siblings sit
  in the same directory as the `SKILL.md` the lookup just resolved, so the
  subagent already holds the path it needs: take the directory of the resolved
  file and Read the sibling there. Say that in the skill-loading instructions
  rather than naming today's filenames — the collection auto-updates, so a list of
  siblings goes stale, but the rule does not. A sibling that does not exist is
  skipped, not reported as a failure.
- **The delegated skills are an auto-updating channel; AfkBuild's
  non-negotiables belong in AfkBuild's own prompt text.** `/implement`, `/tdd`,
  `/codebase-design` and `/code-review` are not owned here. They are a
  marketplace plugin that updates itself in place, and their content has already
  moved twice under prompts that described it (1.0 → 1.2.3, observed 2026-08-07).
  Two consequences, and they are the durable rule this workflow runs
  on:

  1. **Delegate process, never a non-negotiable.** A behaviour the run depends on
     — the per-ticket commit series that carries the tracker linkage, where
     refactoring happens, what an unattended agent does when a skill asks it to
     confirm something with a user — is stated by AfkBuild, in its own prompt
     text, in full. Load the skills for *how* to work; do not let them be the only
     place a rule the workflow needs is written down. A rule that lives only
     upstream can be deleted upstream, and the first sign of it here is a run that
     behaved differently.
  2. **The drift is undetectable from inside; audit it on a schedule.** The
     content lives outside the repository and changes with no commit here, so no
     check in the verification pass can see the *next* change coming. What a check
     can reach is a claim AfkBuild makes about itself — that it delegates
     something, or that a skill says something. Those are worth pinning and are
     pinned (req #31). Detecting the change itself is a periodic human read: when
     the plugin version moves, re-read the four `SKILL.md` files against every
     sentence in this spec that describes them. Do not register a check that
     appears to guard against upstream drift; it would read as coverage of the one
     thing this tier cannot cover.
- **Pre-authorize tools.** Subagents run in `acceptEdits` (file edits auto-approved),
  but git, the tracker CLI and test commands outside your allowlist still prompt
  mid-run. Add them to the allowlist before launching, or the run stalls waiting on
  you. The tracker CLI must also be authenticated on the host/container up front —
  an unauthenticated call stalls the run the same way.
- **Mind the git-guardrails skill.** If you run the rest of the mattpocock/skills
  collection, its git-guardrails skill (named
  `git-guardrails-claude-code` as of plugin 1.2.3, read 2026-08-07 — resolve it by
  name, not by that spelling) blocks destructive ops (`reset --hard`, `clean -f`,
  `push --force`) pending human approval — which a workflow can't give, so a guarded
  command stalls the run. AfkBuild's git steps are non-destructive by design; just
  make sure integration/rework never reaches for a reset, or that branch will hang.
- **No mid-run sign-off.** A workflow takes no user input once running; the only
  gate is the phase-approval card at launch. That's why the plan is *reported*, not
  used as a checkpoint. If you want to approve the plan before any code is written,
  split it: an `/AfkPlan` workflow you review, then `/AfkBuild` — less hands-off.
- **Keep the session open.** A run resumes only within the same Claude Code session;
  quitting restarts it fresh.
- **Keep the machine awake.** This is the *away from keyboard* workflow, and the
  most ordinary way to leave a keyboard — shutting the laptop — freezes every
  agent mid-run. See *The machine can sleep mid-run* below for what the script
  does about it and what it cannot do.
- **Scale & cost.** Up to 16 concurrent agents / 1,000 per run — a handful of
  tickets is well within bounds. Expect higher token use than a turn-by-turn run;
  trial on one ticket first to gauge spend. Concurrency for the *building* agents
  is narrower and deliberate: `buildslots`, because they share
  `concurrency.sharedResource` — see *Building agents run under a ceiling*.

## The machine can sleep mid-run (an AFK workflow's most ordinary interruption)

A run that is designed to proceed unattended will, sooner or later, be left
alone by someone who closes the laptop. That freezes the whole process tree.
Nothing in the script executes; nothing can be detected while it is happening.
The question is only what the run does when it comes back.

**A stall is not a failure.** When an agent makes no progress inside the
engine's stall window, the engine retries it, and when its attempts are
exhausted it **throws**. A frozen machine consumes that entire budget in
wall-clock time without a single real attempt ever being made. So the throw
says "this agent produced nothing for N minutes", which is true, and it is
routinely a claim about the *machine*, not about the agent or the work.

**Waiting through it is nearly free.** An agent spawned into a frozen machine
never reaches a model call: its transcript is the prompt and an interruption,
with no assistant turn and no tokens. This is the fact the whole design rests
on — retrying a stall costs approximately nothing, so a run may be very patient
without spending anything to be patient. Contrast a *rate-limited* agent, which
returns `null` after real, billed attempts; that one must not be retried in a
loop, and req #10's abort is the right answer for it.

**Do not try to detect the sleep.** A workflow script is plain JS with no shell
and no filesystem, so it cannot read the power log; an agent could, but an agent
cannot run while the machine is asleep either. Detection is available only
after the fact, to a human with `pmset -g log`. The script does not need it: a
bounded retry recovers from a nap without ever knowing it happened, and the same
retry covers every other transient that presents as a stall.

**What the script cannot fix.** Sleep on lid-close is unconditional on battery
power — no unprivileged process prevents it. Keeping the machine awake is an
operator precondition (AC power, or the lid open), belonging in the profile's
runbook pointer and not in any generated instruction. State the limit; do not
generate a prompt that pretends to enforce it.

**A long detached build survives.** The build process freezes and resumes with
the machine, and the wait loop of *Waiting on a long build* picks up where it
left off. A build is lost only when the run around it dies — which is precisely
what the retry prevents. That is the practical payoff: an interrupted AFK run
should cost a delay, never a rebuild.

## Stop conditions
- A ticket can't go green after a few honest attempts -> that agent stops, the
  report flags what's blocking it, and close-out records the blocker on the
  ticket (comment + `tracker.blockedLabel` + assign the reviewer, ticket left in
  `tracker.blockedState`); never fake-pass or skip tests to go green.
- Acceptance criteria too ambiguous to implement -> flag it in the report and on
  the ticket via close-out rather than guess. (The workflow can't pause to ask, so
  it must not silently invent scope.)
- **A mid-ticket stop in the serial chain** — the agent ran out of room *inside* a
  ticket (its gate never finished, or it committed without verifying) rather than
  between two. It says so on that ticket's result, the ticket does not count as
  completed, and it stays in `remaining` for the next pass to finish. A pass that
  completes nothing twice running is not making progress: the loop stops, and a
  ticket left half-built takes the same close-out path as a blocked one (comment,
  `tracker.blockedLabel`, reviewer, left in `tracker.blockedState`) rather than
  being closed. See req #28.
- **A ticket the tracker cannot return -> the run stops, and stops for all of
  them.** An unreadable ticket is indistinguishable from a mistyped key, which
  preflight already refuses to run on; the difference is only that the tracker,
  not the regex, is the thing that noticed. Resolve is past preflight, so this is
  a graceful abort (req #10's shape) and never a `throw`. It is deliberately
  **not** the blocked-ticket path: a blocked ticket has a goal and a checklist
  and failed at something, whereas this one was never read, so there is nothing
  to comment on the tracker and — since the read is what failed — no reason to
  believe a write would land either. Nor is it the `missing` path that drops a
  ticket and carries on: continuing means planning, fanning out and gating a run
  whose scope is now silently smaller than the one that was asked for.
  Observed 2026-08-10: three of four tickets came back "does not exist or you do
  not have permission to see it" — the tracker CLI was addressing the wrong site
  — and the run carried on into plan and implement, spending a fan-out slot on
  tickets with no goal and reporting them `blocked` as though they had been
  attempted. All three were open and readable the whole time.
- **An abort tells the tickets it already read.** Observed 2026-08-11,
  `wf_24580811-fd1`: the abort itself was correct — a mid-ticket stop with an empty
  handoff, caught by req #28 exactly as designed — and it left COMP-413 in
  `tracker.blockedState` with two commits of substantial work that nobody reading
  the ticket could see, wearing a `help-wanted` label stale from an *earlier* run.
  A stale label is worse than none: it reads as a report that was never made. The
  blocked handling this spec already defines — comment the blocker, add
  `tracker.blockedLabel`, assign the reviewer — lives in close-out, and every abort
  path returns before phase 7. So the one outcome where a human most needs the
  ticket to speak is the outcome where it says nothing.

  `abort()` therefore performs that same blocked write before it returns, for every
  ticket the run had read: the reason, the surviving branches and worktrees, the
  label, the assignee. The report the abort path already builds **is** the comment
  body — what was missing was never the information, only a consumer that reaches
  the tracker. Do not make the write conditional on how far the run got; the later
  the abort, the more commits are stranded and the more the ticket needs to say so.

  Exactly one carve-out, and it is req #33's: a ticket the tracker could not
  **return** gets no write. There is nothing to comment on a ticket that was never
  read, and since the read is what failed there is no reason to believe a write
  would land.
- **Terminal API failure mid-run** (rate limit, or a subscription's monthly Agent
  SDK credit pool exhausted) -> a directly-awaited `agent()` returns `null` after
  the engine's retries. Do NOT throw — that aborts the run with no output. Return
  a **graceful-abort report** of what already survives in git (committed work is
  on the ticket branches regardless) plus how to resume. The work is not lost; the
  run can be resumed (Workflow `resumeFromRunId` replays completed steps from
  cache) once limits clear or after switching the run to `ANTHROPIC_API_KEY`.

## Run identification & progress visibility

The run's top-level name comes from `meta.name` and is necessarily static
(`"AfkBuild"`) — `meta` must be a **pure literal**, so it CANNOT embed the ticket
numbers or any arg. Do not attempt to interpolate args into `meta.name` or
`meta.phases`; the workflow engine rejects it. Make a run self-identifying
through the runtime channels instead:

- **Run banner.** Immediately after preflight passes, `log()` a one-line banner
  naming the run by its args — the ticket set and active flags, e.g.
  `AfkBuild · <KEY> <KEY> [no-review]`. It is the first narrator line and serves
  as the run's de-facto title in `/workflows`.
- **Language-server verdict.** Where `skills.codeNavigation` names a skill, the
  second narrator line reports the probe's per-language result, e.g.
  `Language servers · java: resolved · typescript: absent`. It goes next to the
  banner because it is a property of the run, not of a phase, and because a run
  that says nothing about it leaves a reader unable to tell a grep-only run from an
  LSP-assisted one after the fact.
- **Per-phase ticket context.** At each phase boundary, `log()` which tickets are
  entering it, e.g. `Plan · <KEY> <KEY>`, `Implement · [<KEY> → <KEY>] ∥ [<KEY>]`,
  `Green gate · round 1/3 · <KEY> <KEY>`, `Review · <KEY> <KEY>`. The live
  narrator then reflects which ticket(s) are in progress, not merely the phase name.
- **Ticket-tagged agent labels.** Every `agent()` label embeds the ticket
  identifier(s) it acts on, so the progress tree shows per-ticket activity:
  `resolve:<KEY>`, `implement:<KEY>[+<KEY>…]` (parallel groups) or
  `implement:pass<P>:<KEY>+…` (sequential shared-worktree rollover passes),
  `integrate`/`reintegrate`,
  `gate:round-R`, `fix:<KEY>:round-R`, `review:<KEY>`, `rework:<KEY>`,
  `audit:<KEY>`, `closeout:*`, `report:*`. The one agent that acts on no ticket is
  the language-server probe, labelled `lsp-probe` — a run-scoped label, pinned so
  the registry can assert there is exactly one of it. Labels use the FULL ticket key in
  `tracker.keyForm`, never an abbreviation and never a retired form.

## Generation requirements (easy to lose when generating the script)

These are the points that tend to get dropped when turning this spec into a
script. The generated `AfkBuild.js` must honor every one:

1. **Fully generic.** No hardcoded ticket keys, or references to any specific
   task or piece of work anywhere in the script. Every ticket-specific value
   comes from the `args` global at invocation time, so the saved workflow runs
   unchanged for any future ticket set. Branch and commit patterns are templates
   from `vcs.branchPattern` and `vcs.commitSubject`, parameterized by args, not
   literals; anything `vcs.retiredBranchForms` lists is **retired** — never
   generate it.
   The build **environment** (repo path, module, default branch, build commands,
   skill locations) is *not* ticket data and the script can't discover it (no
   env/cwd/fs access), so it comes from the config args (see *Input*), whose
   defaults are the profile's. Keep skill paths home-relative (`$HOME/...`), never
   a literal per-user path — `project.repoDefault` is the single permitted
   exception, because `repo=` overrides it. So: the *defaults* may name the
   profile's own host, but nothing ticket-specific or per-user is baked in, and any
   value is overridable.

   **Generic also means profile-free where the profile is silent.** A slot the
   profile answers `none` generates nothing that pretends otherwise: no empty
   catalogue heading with no catalogue, no browser policy on a project with no
   browser, no skip flag on a project that cannot skip. The *Profile interface*
   table's Absent column is binding — each entry is the honest degradation, and
   several of them are "state that this project has none", not "omit the block".
   The two differ exactly where it matters: an omitted block is indistinguishable
   from a lost one.

   **The config surface is one contract written in two places, and they must
   agree.** A config key is named twice in the generated script: in `CFG_KEYS`,
   which the unrecognised-token guard consults to guess a mistyped pair (req #27),
   and in the object-form loop that reads `args[k]`. A key present in the first and
   absent from the second is accepted at the door and dropped on the floor — the
   object form silently ignores it and the run uses the default, with no error and
   nothing in the report. Generate every key of *Input*'s object form in **both**
   lists, including the camelCase spellings a caller passing an object would
   naturally reach for. A check asserts the two agree, because this is a divergence
   neither the preflight probes nor a reading of either list alone can see.

   Two of them mattered when this was found (a cold regeneration, 2026-08-09):
   `frontendmodule` and `buildslots` were in `CFG_KEYS` and missing from the object
   loop. The token form carried them, so `buildslots=1` worked and
   `{ buildslots: 1 }` did not — and the object form is the *only* one that can
   carry a multi-word `build`/`buildclean` override, so the caller most likely to be
   tuning a host run was exactly the caller whose ceiling silently stayed at the
   default.

2. **Preflight fail-fast.** If `args` has no ticket key (bare call, or flags
   only), stop immediately with *"AfkBuild needs a job to do — pass at least one
   ticket key, e.g. `<KEY>`."* Don't resolve, plan, spawn agents, or touch git.

3. **Skills loaded explicitly.** Workflow subagents don't inherit skills, so each
   implementation subagent must itself read and follow the `/implement` skill's
   SKILL.md (mattpocock/skills) — and, where `skills.codingStandard` names one
   (by name, wherever installed), that one too. Don't assume `/implement` is
   auto-available. A subagent also cannot
   invoke a skill another loaded skill references by slash-command:
   `/implement` delegates TDD to `/tdd` and `/tdd` delegates its
   module/interface/seam vocabulary to the `/codebase-design` skill, so the
   loading instructions must tell the subagent to **Read** the `tdd` and
   `codebase-design` SKILL.md files — resolved by name through the skill lookup in
   *AFK setup* — when those steps apply, and generally to treat any "run the
   `/<name>` skill"
   reference as "Read that skill's SKILL.md." The same instructions state that a
   relative link inside a loaded `SKILL.md` is a **sibling file in that same
   directory** and is readable — resolve it against the directory of the file just
   read, and skip it silently if it is not there. Do not enumerate today's sibling
   filenames; the collection auto-updates and a list goes stale.
   Exception: `/implement`'s final
   "use /code-review" step is SKIPPED inside the workflow — the Review phase
   owns review (req #6). The three workflow adjustments the implement prompt must
   carry together — slash-delegation, the skipped review, and the unattended
   substitute for user-agreed seams — are pinned in req #31.

4. **Commits.** The per-ticket commit series is **AfkBuild's own rule** and the
   prompt states it in full — it is not delegated to `/tdd`, which no longer says
   anything about commits, nor left to `/implement`, whose one line reads as a
   single commit (req #31). One commit per green slice, so a clean
   series of commits per ticket, every commit carrying the ticket linkage in the
   form `vcs.commitSubject` defines — `vcs.ticketLinkage` names what carries it and
   what must not. One branch per ticket, named by `vcs.branchPattern`; integrate
   after. **Commit identity is the running user's.**
   Commits inherit whatever git identity is configured for the user running
   AfkBuild — never a synthetic "AfkBuild" author. The script sets no identity;
   it relies on inheritance, so the host clone must NOT pin a local
   `user.name`/`user.email` (a repo-local override shadows the user's global
   config), per `vcs.commitIdentity`. Where the profile has a container variant,
   `container.gitIdentity` says how the host identity reaches it (the container has
   no identity of its own). Do not generate any `git config user.*` / `--author` / `GIT_AUTHOR_*`
   step into the workflow — attribution belongs to the invoking user, resolved
   outside the script.

5. **Green gate before review.** lint, typecheck, build, full test suite on the
   integrated result. Restart a ticket's agent on red; advance only when all
   green.

6. **Review runs once, only after every ticket is green.** An independent agent
   reviews each ticket's diff through the `/code-review` skill (Read its
   SKILL.md — workflow subagents load skills themselves) together with the
   `skills.codingStandard` where the profile names one: the Standards axis
   against that skill (or `project.agentsDoc` inline where there is none), the Spec
   axis against the ticket's acceptance checklist supplied inline (no tracker-doc
   fetch, no tracker re-read;
   fixed point = the ticket branch vs the default branch). If the reviewer
   cannot spawn `/code-review`'s parallel axis sub-agents, it runs both axes
   itself and aggregates. Then rework (reqs #19, #20) and re-run the gate. Skip
   on the `no-review` flag.

7. **Git stays non-destructive** (no `reset --hard` / `clean -f` /
   `push --force`) so git-guardrails never blocks the run. A workflow takes no
   mid-run input, so surface blockers or ambiguous criteria in the final report
   instead of pausing.

8. **Read ticket keys and flags** (`sequential`, `no-review`) from the `args`
   global.

9. **Self-identifying run.** `meta.name` / `meta.phases` are static literals —
   never interpolate args into them. Make the run identifiable at runtime per
   *Run identification & progress visibility* above: a ticket-set banner via
   `log()` first thing after preflight, per-phase ticket-context logs, and
   ticket-tagged agent labels.

10. **Graceful abort on terminal failure.** Past preflight, never `throw` on a
    failed phase — a directly-awaited `agent()` returns `null` on terminal API
    death (rate limit / credit-pool exhaustion), and throwing aborts the run with
    no output. Each `null` guard must instead `return` a structured
    `status: 'aborted'` report. Accumulate survivor state as phases complete
    (resolved tickets, ticket branches + worktrees, integration branch) so the
    report always names the committed work that survives in git and tells the
    user how to resume (`resumeFromRunId`, or switch the run to
    `ANTHROPIC_API_KEY`). `parallel`/`pipeline` phases already tolerate `null` via
    `.filter(Boolean)`; the preflight failures (no ticket, invalid range) are the
    intended hard failures and may still throw.

    **A throw out of `agent()` reaches the same abort.** `null` is not the only
    terminal shape: the engine *throws* when its own retries are exhausted, and an
    uncaught throw escapes the script and kills the run with no report at all —
    the one outcome this requirement exists to prevent, arriving through the door
    it did not cover. Observed 2026-08-10, run `wf_6cf269d0-4b8`: seven commits
    survived in git and the run named none of them. Req #35's wrapper is what
    turns a throw into a `null`, so every guard written for this requirement
    catches both. Do not spread `try`/`catch` across the call sites; there is one
    wrapper and the sites stay readable.

11. **Balance inline `agent()` schema braces.** Most `agent()` calls pass an opts
    object with a deep inline JSON schema: `agent(prompt, { label, phase, schema:
    { type, required, properties: { … } } })`. The deepest nesting (an array item
    whose `properties` hold typed fields) makes it easy to emit one too few
    closing `}` before the call's `)`. The engine's parser then reports
    `Unexpected token` on a *later* line, not the real one. When writing such a
    call, count braces: the trailing run must close the field objects, the inner
    `properties`, `items`, the array field, the outer `properties`, `schema`, **and
    the opts object itself** before `)`. The syntax gate below is what catches a
    miscount.

12. **Sequential = shared-worktree chain with context rollover.** When the run is
    `sequential` (or the partition yields a single dependent group), do NOT fan out
    and do NOT give each ticket its own isolated worktree — that breaks the
    branch-off-predecessor chaining. Build the group in ONE shared worktree via
    a serial loop: the first pass runs an isolated-worktree agent off the base; each
    later pass runs a (non-isolated) agent that `cd`s into the same worktree and
    continues. An agent builds tickets in order until it judges its context near a
    soft ~150k-token budget, then returns a `handoff` string plus the tickets it
    completed; the loop spawns the next agent seeded with that handoff (label
    `implement:pass<P>:…`). Add an optional `handoff` field to the implement result
    schema. Guard the loop: stop on a hard block (dependents can't proceed), and
    stop if a pass leaves tickets but returns no handoff (avoid an infinite loop).
    A pass that stopped *inside* a ticket is req #28's case: that ticket is not
    completed, and the loop carries one more guard.
    Independent (parallel) groups keep the original one-agent-per-group
    isolated-worktree fan-out. The downstream phases consume the same
    `[{ worktreePath, results }]` shape, so accumulate one entry per pass.

13. **Environment-aware build, never a silent test skip.** Where
    `build.testStack` names something the environment might lack, every build/test
    step (per-ticket implement, green gate, fix, rework) must carry the
    build-environment policy from *Build environment awareness*: honour a
    `container=true|false` config declaration, else have the agent probe as that
    slot describes; run the **full** suite when the need is met and append
    `build.reducedSuiteFlag` only when it is not, in which case the agent must report
    which tests were skipped. Add a `partial` field to the green-gate schema (set
    when it skipped) and surface it in the gate log and final report. Defaults
    assume the need is met (full suite). The script can't probe the environment
    itself — the detection is in the agent prompts.
    Where `build.testStack` is `none`, generate no probe, no skip flag and no
    environment branch; `partial` is always false. Do **not** generate a probe that
    can only ever answer one way — a branch that cannot be taken reads as a
    capability the run does not have.

14. **Browser-aware green gate, never a silent e2e skip.** Generated only where
    `browser.present` is yes. Mirror the build-environment policy for the browser
    capability (see *Browser e2e awareness*). Carry a `BROWSER_POLICY` block on the
    green-gate (and fix/rework) agent prompts that honours a `container=true|false`
    declaration, else probes for everything `browser.requires` names; runs the suite
    when all are present and emits an honest SKIP when any is absent, naming
    `browser.unavailableWhen`'s structural cases as structural rather than flaky.
    The gate reports how many suites produced results and the script derives the
    rest — the schema fields and the derivation are req #26's, not this one's.
    Resolve classifies each ticket browser-observable per
    `browser.observableBehaviour`; Plan requires a browser test in such a ticket's
    test strategy and flags one with none as a planning defect. The honesty rule: a
    browser-observable ticket the gate could not browser-verify carries the
    browser-unverified condition into Close-out and is NOT closed silently — its
    close-out comment states browser e2e did not run. Defaults assume the
    requirements are present (e2e runs). The script can't probe the environment
    itself — the detection is in the agent prompts.
    Where `browser.present` is no, generate **none** of it: no `BROWSER_POLICY`, no
    classification, no suite count, no derived booleans, no browser-unverified list.
    The report states the project has no browser suite. A skip and an absence are
    different facts and the report must not spell one as the other.

15. **Tracker lifecycle.** Every tracker command, state and key form comes from
    the profile's `tracker` group and nowhere else (see *Ticket lifecycle* and
    *The tracker seam*). Use the key verbatim in `tracker.keyForm` in every call,
    and carry `tracker.keyVerbatimHazard` in the prompt where the profile names
    one. Resolve reads via `tracker.commands`; Implement **claims** each ticket
    (`tracker.claim`) before building it; Close-out on success comments the outcome
    then **closes the ticket** (`tracker.close`; no reviewer assigned) and clears a
    stale `tracker.blockedLabel`; on failure it comments the blocker, adds that
    label, and assigns the `reviewer` while leaving the ticket in
    `tracker.blockedState`. AfkBuild acts only on the item types
    `tracker.itemTypes` puts in scope and never touches the rest. The `reviewer`
    (config args, default `tracker.reviewerDefault`) is used only for blocked
    tickets.
    A slot answered `none` generates no step and the report says so — a missing
    claim reported as silence reads as a claim that succeeded.

    **Every write is authored per `tracker.commentFormat`, and checked per
    `tracker.writeFailureMode`.** Where the profile answers the first, the
    close-out prompt carries its markup and cross-reference rules, so a comment
    is conformant when it is written rather than swept into shape afterwards by
    some other tool — a sweep is a net, and a net is not a contract. Where it
    answers the second, the prompt states how a refused write announces itself,
    because a CLI that prints a rejection and still exits 0 turns every
    close-out into a write the run believes landed and did not. Neither is a
    discipline the spec can state alone: what counts as a link, and what a
    failure looks like, are properties of a particular tracker.

16. **Range expansion in preflight.** Generated only where
    `tracker.rangeSupported` is yes. A ticket range `<KEY>..<end>` (end as a full
    key, a `-<m>` suffix, or a bare `<m>`; whitespace allowed around `..`) expands
    deterministically in the preflight parse — plain JS, no agent — into the
    explicit ascending key list, used verbatim from then on. Handle every args
    form (string, array, object tokens): normalize whitespace around `..`
    before tokenizing so a spaced range survives the split. Dedupe the final
    list. A reversed range, a mismatched end prefix, or a span over 20 tickets
    throws in preflight with a message naming the offending range — these join
    the no-ticket case as the only intended `throw`s (zero agents, zero git).
    Where the slot is `no`, generate neither the range parse nor those three
    throws, and strike their probes from the pass rather than leaving rows that
    can no longer fire.

17. **Model routing per tier.** Two config knobs (see *Model routing*):
    `modelBuild` (default `'sonnet'`) is passed as `model:` in the `agent()`
    opts of every execution agent — resolve, implement (all passes), fix,
    rework, integrate/reintegrate, green gate (incl. post-rework re-gate),
    finding audit, close-out, report. `modelThink` (default unset) goes on plan
    and review — but ONLY when set: an unset `modelThink` must omit the `model` option
    entirely so those agents inherit the session model; never substitute a
    hardcoded default there. Validate both knobs in preflight against
    `sonnet|opus|haiku|fable`; an unknown value joins the intended `throw`s
    (zero agents, zero git).

18. **Preflight throw messages are a pinned contract.** The verification pass
    probes each intentional throw by invoking the script with crafted `args` and
    asserting the error text, so a reworded message is a broken check rather
    than a cosmetic change. Every generated message must keep its substring:

    | Throw | Required substring |
    |---|---|
    | unrecognised token (#27) | `does not understand "<token>"` |
    | …when it guesses a config key (#27) | `did you mean <key>=` |
    | no ticket key (#2) | `AfkBuild needs a job to do` |
    | reversed range (#16, ranges only) | `is reversed` |
    | over-cap range (#16, ranges only) | `spans <N> tickets (cap <cap>)` |
    | mismatched end prefix (#16, ranges only) | `end prefix <END> does not match <START>` |
    | unknown `modelBuild` (#17) | `modelBuild="<value>" is not a model` |
    | unknown `modelThink` (#17) | `modelThink="<value>" is not a model` |

    Wording around a substring is free; the substring is not. These seven throws
    (the two rows for #27 are one throw with an optional suffix) are the complete
    set of intentional throws — a new one must arrive with its substring pinned
    here and its probe registered (see *Verification pass*). The three range rows
    exist only where `tracker.rangeSupported` is yes; a profile without ranges has
    four throws and four probes, and says so rather than leaving three rows that
    can no longer fire.
    Keep the throw order too: the unrecognised-token throw fires inside the
    ticket-parsing pass, so it precedes the no-ticket throw; ticket/range errors
    precede model validation; and model validation is last. The pass relies on
    that order — an args string ending `modelBuild=__probe__` then dies safely on
    the model guard when the guard it was actually probing has gone missing,
    instead of launching a run.

19. **Review fans out; rework is serialised per worktree.** Do NOT generate
    review and rework as two stages of one `pipeline()` — a pipeline's second
    stage runs concurrently across tickets, and a sequential run's tickets all
    share one worktree, where a concurrent `git switch` silently discards another
    agent's uncommitted edits (see *Rework serialisation*). Generate review as a
    `parallel()` fan-out over the live tickets, awaited to completion. Then group
    the tickets with mustFix findings **by `worktreePath`** and run the groups
    through `parallel()` with a **serial `for`-loop inside each group**, so one
    worktree hosts one rework agent at a time while different worktrees still
    proceed together. Do not give each rework agent its own worktree.

20. **Rework proves itself from the branch ref, per finding.** The rework
    `agent()` call carries a schema and its result is consumed — never awaited
    and discarded, and never a `reworked: true` the script asserts itself. The
    agent runs `git rev-parse <branch>` before it starts and again after it
    commits, and checks each finding against the **branch ref**
    (`git show <branch>:<file>`, `git diff <MAIN>...<branch>`) rather than the
    working directory, which another agent may have switched under it. These
    field names are pinned (check S8 greps for them):

        { key, baseSha, headSha,
          findings: [ { description, landed: boolean, evidence } ] }

    A ticket counts as reworked only when `headSha !== baseSha` — that is the
    signal the re-integration and re-gate consume, and the one the report's
    `reworked` field carries. A rework agent that returns `null` (terminal API
    death) counts as **nothing landed**, never as success.

21. **Close-out has a third bucket, fed by an independent audit.** Before any
    tracker write, spawn one read-only agent per ticket with mustFix findings to
    re-check each finding against the code on the **integration branch** — one
    grep per finding, and its prompt forbids reading any rework report or
    summary. Its verdict overrides the rework agent's self-report. Every ticket
    holding a finding the audit did not confirm goes into **`unlandedKeys`** (name
    pinned — check S9 greps for it), which the close-out helper takes as a
    parameter alongside `browserUnverified`. Close-out's success set is `live`
    **minus `unlandedKeys`**, never `live` alone; the unlanded tickets get the
    outstanding findings as a comment, the `help-wanted` label, the `reviewer`,
    and no transition — regardless of gate colour. The final report then returns
    `status: 'done-with-unlanded'` (not `'done'`) and lists the outstanding
    findings per ticket, so the run's own summary cannot read clean over them
    either.

    **A red gate empties the success set, and the sentence above does not imply
    it.** Phase 6 says the success bucket is *the green tickets* minus the
    unlanded ones, but this requirement then names only one of those two
    subtractions — and the clause it does carry, "regardless of gate colour",
    is about an unlanded ticket staying open *on a green gate*. Read at speed
    that phrase says the opposite of what is meant: that gate colour is not a
    close-out input at all. Observed 2026-08-11, run `wf_b231b7ae-f1f`, on a
    cold regeneration that was faithful to this requirement as written: the
    post-rework re-gate ran out of turns mid-build and returned an honest
    incomplete red, `mergeGate` recorded all four measurement drops exactly as
    designed — and close-out transitioned the ticket to the closed state anyway,
    because nothing consumed the verdict. The code happened to be green; the run
    had no way to know that, and said it anyway.

    So generate both subtractions, and generate them as *code* rather than as a
    property of a prompt:

        const gateGreen = Boolean(gate && gate.green)
        const successKeys = gateGreen ? <live minus unlandedKeys> : []

    A run whose gate is not green closes nothing. Every live ticket takes
    close-out's **failure** path instead — comment the stopping point and the
    gate's own evidence, add `tracker.blockedLabel`, assign the `reviewer`, leave
    it in `tracker.blockedState` — which is what *Stop conditions* already
    prescribes for work that could not be proved green, arriving here through the
    gate rather than through an agent giving up.

    The report follows the same fact: `status` is `'done'` only over a green
    gate, so a red gate cannot be reported as a completed run.

        const runStatus = !gateGreen ? 'blocked-red-gate' : (<unlanded> ? 'done-with-unlanded' : 'done')

    Both derivations are pinned, because this is the *report a verification
    nobody performed* failure in its most consequential form: not a number in a
    summary, but a ticket transitioned in a tracker a human trusts.

22. **Build-running agents wait detached; the build line is the result.** Carry a
    `WAIT_POLICY` block (see *Waiting on a long build*) on every agent prompt that
    runs a build — implement (all passes), green gate, fix, rework. It must state
    the detached start with the pid recorded (`nohup … & echo $! > …pid`), the
    single long-`timeout` blocking wait on `kill -0` rather than polling in filler
    turns, the build tool's own verdict line — the one `build.evidenceFields` names
    as `buildLine`'s source — as the source of truth with the shell exit code
    explicitly not (a `tee` wrapper empties it even
    on success), and the orphan recovery: a structured-output failure after a
    detached build means the agent ran out of turns, so the surviving build is
    waited out and its log read rather than re-run from scratch. Two substrings in
    that block are pinned, the way req #18 pins throw messages, because the checks
    grep for them: **`kill -0`** (the blocking wait, generic) and the success half
    of the profile's `buildLine` source (project-specific). Reword freely around
    them.

23. **Fresh-worktree preparation is a step, triggered by newness.** Carry a
    `WORKTREE_PREP` block (see *Fresh-worktree preparation*) on the same
    build-running prompts, generating one entry per `worktreePrep` item. State each
    trigger **positively and only positively**: the canonical form is that this
    worktree has **no build output yet** — that phrase is a pinned substring (the
    checks grep for `no build output yet`) — optionally conjoined with req #14's
    browser-capability probe where the item only matters when the browser suite
    will run. Leave any trigger the profile records as **retired** out of the
    generated text altogether, even as something to avoid: a prompt that names it
    half-reads as licence to use it, and a check greps to confirm it appears
    nowhere. Name each item's symptom, especially the ones that read as real code
    defects, and give each command its own directory anchor (req #29) rather than
    an implied cwd. State that these are preconditions — excluded from req #24's
    re-run-once rule, because an unprepared build fails identically on a retry.
    Module directories are environment, not ticket data, so they come from config
    keys (`module`, `frontendmodule`) exactly as req #1 says. Where `worktreePrep`
    is `none`, generate the block saying so rather than omitting it.

24. **The gate re-runs a known non-defect red once.** Carry a `NON_DEFECT_REDS`
    catalogue (see *Known non-defect reds*) on the green-gate prompt: every
    signature the profile's `nonDefectReds` lists, the
    re-run-the-same-command-once instruction, the reason it cannot mask a
    regression (a deterministic failure fails both runs), the requirement to name
    the matched signature in `failures` when it recurs, and the line separating req
    #23's preconditions from these flakes. An **empty** catalogue still generates
    the block, stating that none is known and that every red counts on its first
    occurrence — omitting it would be indistinguishable from losing it.

25. **Every agent prompt carries the location check.** Put a `LOCATION_CHECK`
    block (see *Location check*) in the text shared by every agent prompt, so
    every call site gets it — the ones inheriting the session's cwd are those that
    need it. It must tell the agent to `cd` to the directory its prompt names
    before anything else — the read-only phases (resolve, plan, review, finding
    audit, report) to the configured repository root `${REPO}` (whose default is
    `project.repoDefault`), or to the
    integration worktree where their prompt names one — then to confirm
    `git rev-parse --show-toplevel` and
    `git rev-parse --abbrev-ref HEAD` against what the prompt named before its
    first write or any mutating git command, and to stop with the mismatch
    reported rather than proceed.

    **The block carries BOTH agent kinds, and says which rule supersedes** (see
    *The branch check is not the same question for the two agent kinds*). The
    worktree-agent clause must name the prompt's base as the ref its ticket
    branch is **created from**, not as a value its inherited `HEAD` is asserted
    equal to — the engine picks that worktree's starting point, so asserting
    equality turns an expected divergence into a stop. Generate the clause so it
    explicitly overrides the branch half of the inherited-cwd steps for such an
    agent; a block that merely adds a sentence about `worktreePath` leaves the
    branch assertion standing over both, which is the coin toss that requirement
    records. A check pins that the clause names the base as a branch-creation
    ref.

    **Write no count of call sites in the generated text — state the shape.** The
    generated comment explaining why this block exists says that the file-writing
    sites (implement, integrate) ask for a worktree and the rest are **steered by
    prompt text, not by isolation**. A count is correct only until the next call
    site is added, and it then has to be corrected in the script *and* here: this
    requirement's own first generation wrote "three … the other nine" and was
    wrong by one two tickets later. The number is asserted by check S45 over the
    `isolation:` options instead, where a new writer site shows up as a delta.

26. **A green gate carries the numbers it asserts.** Generate `GATE_SCHEMA` with
    the evidence fields required. **The required list is the profile's**
    `build.evidenceFields`, pinned verbatim *there* the way req #18 pins throw
    messages, because a check greps for it — the list names a particular project's
    test tiers, so it cannot live here. What lives here is the rule the list must
    satisfy, stated in *The gate's evidence*: `green` is required and never alone;
    every measurement the verdict rests on is a required field with a stated
    source; a tier that can be *skipped* is a required field with a **sentinel**
    whose description carries a pinned substring, never a nullable field; a tier
    the project does not have gets no field at all; and `buildLine` is always
    required and is never the shell exit code.
    The gate prompt tells the agent where each number comes from — the sources
    `build.evidenceFields` lists, including the verdict line `WAIT_POLICY` already
    has it grep out of the log — so a required field never arrives without a way to
    fill it.
    Where `browser.present` is yes, the schema's whole browser surface is the count
    `browserSuites` plus the optional `browserFailures`, and `BROWSER_POLICY` and
    the gate prompt ask the agent for the count; where it is no, none of it is
    generated and the derivations below do not exist. The script derives the two booleans into script-level
    constants — `const browserRan = <suite count> > 0` (that name and form are
    pinned; a check greps for the declaration) and
    `const browserPartial = !browserRan` — declared where the gate state is final,
    after any re-gate has merged in, and read by the `browserUnverified` list
    feeding close-out, the report's `verification` block and the per-ticket
    `browserVerified`. The gate's own pass banner runs earlier, before the
    post-rework re-gate exists, so it derives from that round's count directly;
    same arithmetic, a state that is not yet final. Neither
    boolean is a schema property or a prompt instruction; a check greps to confirm
    they appear as neither. Both re-gate sites assign through `mergeGate` (name
    pinned) — `gate = mergeGate(gate, await agent(…))` in the red-gate fix loop and
    `gate = mergeGate(gate, regate)` after rework; an agent result is never
    assigned straight over `gate`, and `mergeGate(null, next)` returns `next`.
    Surface every `build.evidenceFields` measurement plus `measurementDrops` in the
    final report's `verification` block, so the numbers a green asserts reach the
    human reading the report.

27. **An unrecognised invocation token throws in preflight.** The token loop that
    parses ranges, ticket keys and the flag words currently has no `else`: a token
    matching none of them falls out in silence. Give it one — but exempt the
    `key=value` shape first, with the *same* regex the config pass uses
    (`/^([a-zA-Z][\w-]*)=(.+)$/`), because config pairs are consumed by a **second,
    later** pass over the same token list and this first loop never sees them as
    legal. Without the exemption the guard throws on `repo=/work/repo` — and on
    `modelBuild=__probe__`, which is every probe's fail-safe token, so the whole
    verification pass dies at once. A bare `key=` with no value stays illegal: the
    config pass would drop it too, so it is a typo, not a pair.

    The throw names the offending token in double quotes (`does not understand
    "base"`, the way the range throws quote theirs) and the four legal forms
    (ticket key, range where the profile has them, flag, `key=value`), and — when
    the token is a config key or a known
    alias of one (see *Preflight* for the alias list) — appends the guessed pair,
    because the word a user reaches for is not always the key: the base pin is
    spelled `main`, so `base` earns `did you mean main=<value>?`. Both substrings
    are pinned in req #18. The throw fires before the no-ticket throw and well
    before model validation, which stays last (req #18's order).

28. **A mid-ticket stop is not progress.** The serial chain's loop (req #12) treats
    every non-blocked result as a completed ticket, so an agent that ran out of
    room *inside* a ticket is rolled forward as done. Observed 2026-08-07: two
    passes completed nothing while handing off "RESUME IMMEDIATELY — this is a
    mid-ticket checkpoint" and "the full-suite green gate had not finished when I
    was forced to stop". Three pieces, all pinned (the checks grep for them):

    - **The agent can say it.** Add to each `results` item of `IMPL_SCHEMA`:

          stoppedMidTicket: { type: 'boolean', ... }

      and a `MID-TICKET STOP` block on the serial implement prompt telling the
      agent to set it when it stops with this ticket's gate unfinished or its work
      committed unverified — plainly, as the honest outcome, in preference to a
      silent completed-looking result. Keep the ticket in `results` (that is where
      the flag lives) and keep req #12's rollover rule that a *completed* ticket is
      the clean place to stop.
    - **It does not count as done.** One predicate decides completeness, declared
      once at the top of Phase 3 (both implement shapes and the `live` set below
      them read it) and pinned verbatim:

          const isComplete = r => !r.blocked && !r.stoppedMidTicket

      The serial loop's completed set filters on it — `const done = new
      Set((res.results || []).filter(isComplete).map(r => r.key))` — so the ticket
      stays in `remaining` and the next pass finishes it. Because it is unfinished,
      the same prompt requires the handoff to carry what a fresh agent needs to
      **resume inside** it rather than restart it: which slice is committed, which
      commits are unverified, what the gate had reached, and the exact next
      command. A mid-ticket stop with no handoff hits the existing no-handoff guard
      and stops the chain — which is the intended outcome.
    - **Downstream never adopts it either.** The `live` set that feeds integrate,
      the gate, review and close-out filters on the same `isComplete` predicate
      instead of `!r.blocked` alone; a surviving mid-ticket ticket therefore takes
      close-out's *failure* path (comment the stopping point, `help-wanted`,
      assign the `reviewer`, left in `Doing`) and is named in the report. Only a
      ticket the chain abandoned survives that far: `ticketState` is keyed by
      ticket key and filled pass by pass, so a later pass that finishes the ticket
      overwrites the mid-ticket entry with its completed one.
    - **The loop refuses to roll it forward.** Count consecutive passes that add
      nothing to `done` in `noProgressPasses` (name pinned); one such pass is a
      legitimate resume attempt, two in a row is a loop burning agents on a ticket
      nobody is finishing — `log()` why and `break`, the idiom the three existing
      exits (`!res`, `hardBlocked`, no-handoff) already use.

29. **Every generated build command names its scope.** See *The build invocation
    is scope-bound*. Three pieces, all pinned, because the anchor is what a
    rebuild is free to drop:

    - **The defaults are the profile's.** Generate
      `const BUILD = cfg.build || '<build.command>'` and
      `const BUILD_CLEAN = cfg.buildclean || '<build.cleanCommand>'` — the command
      form is pinned by the profile (a check greps each declaration separately),
      the goals after it are not. The default must be the one the profile's
      *constrained* variant can actually run, because the token form of `build=`
      cannot pass a multi-word replacement.
    - **`BUILD_POLICY` states the invariant.** It already reaches every
      build-running prompt, so put the rule there: both commands run from
      `${MODULE}` inside the agent's worktree, targeting that one scope, and — where
      the profile answers `build.scopeInvariant` — carry that slot's pinned phrase
      naming what they must never reach. Say why in the generated text, in the
      profile's own words: a wider scope that merely runs more tests and one that
      reaches for other toolchains are different hazards.
    - **The prompt keeps the directory beside the command.** Where the green-gate
      prompt interpolates `${BUILD_CLEAN}`, the same line names
      `${intWorktree}/${MODULE}`. A relative command has no other anchor, and a
      rebuild that reworded the clause away would leave a command that fails
      obscurely from the wrong cwd.

    No generated command may reach the wider scope by any spelling the profile's
    `build.aggregatorSpellings` lists. A run that genuinely wants a different
    invocation overrides `build`/`buildclean` in the object form; the invariant
    binds the override too. Where `build.scopeInvariant` is `none`, generate the
    directory clause and stop — do not invent an invariant against a scope that
    does not exist.

30. **Building agents run under an explicit ceiling.** See *Building agents run
    under a ceiling*. The engine's `min(16, cores - 2)` counts agents, not the
    resource the builds consume, so the script states its own limit. Four pieces,
    all pinned:

    - **The ceiling is a configurable constant.** Generate
      `const BUILD_SLOTS = Math.max(1, Number(cfg.buildslots) || <default>)` with
      the default from `concurrency.buildSlotsDefault` — the
      declaration name and the `cfg.buildslots` source are pinned (a check greps
      the declaration), the number deliberately is not, because
      `concurrency.calibration` invites recalibration. The guards are not
      decoration. `Number(x) || <default>` absorbs a non-numeric `buildslots=`,
      which would otherwise be `NaN` — and `active >= NaN` is false forever, so
      every build would block rather than fail. `Math.max(1, …)` does the same for
      `buildslots=0`. `buildslots` joins the config-key list, so req #27's
      `key=value` exemption carries it through preflight unchanged.
    - **A semaphore applies it, not a batch.** Generate a plain-JS limiter
      `const withBuildSlot = …` holding at most `BUILD_SLOTS` concurrent holders,
      queueing the rest and releasing in a `finally` so a thrown or `null`-returning
      agent cannot leak a slot. A queued waiter must **inherit** the releasing
      holder's slot — hand the slot over rather than decrementing and letting the
      waiter re-increment, or a caller arriving in the microtask gap between the
      two sees a free slot that is already spoken for and the ceiling overshoots.
      Do NOT chunk the fan-out instead: a chunk is a barrier with no cross-item
      context to justify it, and it would bind one call site rather than all of
      them. Say that in the generated comment **without writing the retired
      helper's name**: req #19's check greps the whole file for it, so a comment
      explaining what this is *not* fails the check that comment was reassuring
      the reader about. (Observed on this requirement's own first generation.)
    - **Every build-capable `agent()` call goes through it** — implement (both the
      parallel fan-out and each serial pass), the green gate (including the
      post-rework re-gate), the red-gate fix agents, and rework:
      `await withBuildSlot(() => agent(…))`. The read-only agents (resolve, plan,
      review, finding audit, close-out, report) and integrate do not build and stay
      outside it, so the slots measure builds rather than agents. Wrap the
      `agent()` call itself, never a whole `parallel()`: the point is that a slot
      frees the moment one agent finishes.
    - **A `DOCKER_POLICY` block carries the reuse and teardown rules**, generated
      where the profile answers `concurrency.reuseRule` / `concurrency.teardownRule`
      / `concurrency.reclaimIsHuman`. Put it on the same build-running prompts
      `WAIT_POLICY` reaches. It must state: the profile's reuse-disabling export
      before the build (its exact spelling is a pinned substring, with the profile's
      reason — the reuse key includes the working directory, so every worktree would
      mint its own permanent orphan); and the profile's teardown rule as a pinned
      substring, with its command and its reason.
      State the teardown rule positively, naming what to kill: a prompt that spells
      out the forbidden by-port command half-reads as licence to run it, and a check
      greps to confirm that spelling appears nowhere. Generate no
      `concurrency.reclaimIsHuman` command anywhere either: reclaim is a human step
      in `docs.operatingManual`, and an agent denied the command stalls rather than
      cleans up.
      Where all three slots are `none`, generate no `DOCKER_POLICY` at all. An empty
      policy block is worse than none: it reads as a rule the run is following.

31. **The implement prompts state AfkBuild's non-negotiables themselves.** See
    *The delegated skills are an auto-updating channel*. `/implement` and `/tdd`
    are a marketplace plugin that updates in place; a rule the run depends on may
    not live only in a file this repository does not own. Three behaviours are
    therefore written into `SKILL_LOADING` / `IMPL_PER_TICKET` in full, each with
    a pinned substring, and each stated **positively**:

    - **The seams the plan agreed**, as a third named workflow adjustment beside
      the two that already exist (resolve slash delegation by reading files; skip
      the final review step). This one needs an *artefact* before it needs prompt
      text, so generate both:

      1. `seams` on `TICKET_SCHEMA`, filled by Resolve from the ticket's own
         `Seams` section verbatim and left empty when it has none — the ticket is
         the only source that can make a seam *agreed*.
      2. `seams` **required** on each ticket item of the plan schema
         (`{ type: 'array', items: { type: 'string' } }`) plus a
         `seamsInferred: { type: 'boolean' }` beside it: the plan carries the
         ticket's list through unchanged when there is one, otherwise infers and
         sets the flag. `planFor`'s no-entry fallback supplies `seams: []` and
         `seamsInferred: true`.
      3. `ticketBlock` prints the list **with its provenance on the heading**, so
         every implement prompt shows whether it is looking at an agreed list or
         an inferred one.
      4. The adjustment states the three precedence rules of phase 3: agreed seams
         **`ARE the pre-agreed seams`** (pinned substring, capitals included) and
         authoritative; inferred ones are tested at but reported
         **`inferred, not agreed`** (pinned substring); a seam believed wrong or
         missing is a finding, never a quiet move elsewhere. `IMPL_SCHEMA` carries
         `seamsInferred` and `seamFindings` on each results item so that report
         has somewhere to land.
      5. **Both result fields are read.** A field the prompt asks for and nothing
         consumes is a promise the workflow does not keep — the agent is told that
         setting `seamsInferred` makes the run record the seams as inferred, so
         the run must actually record it. Generate a run-level
         `const seamsInferredTickets = …` beside `browserUnverified`, derived from
         the live tickets and defaulting to *inferred* for anything that is not an
         explicit `false` (a dropped flag then understates confidence instead of
         claiming an agreement); surface it in the report's `verification` block
         alongside `browserUnverifiedTickets`, and per ticket as `seams` +
         `seamsAgreed`. Fold `seamFindings` into the report's `followUps`,
         ticket-tagged, beside the `niceToHave` findings — the two are the same
         kind of thing: an observation nothing downstream applies, carried to a
         human rather than dropped.

      Do **not** regenerate this as a pointer at the file list and the checklist.
      Those were the first draft and they are the wrong shape — files are not
      boundaries and checklist items are not boundaries, so the agent is told the
      seams were agreed while nothing agreed them, and no later phase has anything
      to check a test against. Without the field the adjustment is a form of
      words; with it, an agent following the loaded skill faithfully has a real
      answer instead of a user who is not there.
    - **The commit discipline**, in the prompt's own voice: **`one commit per
      green slice`** (pinned substring), a series per ticket, every subject scope
      carrying the ticket key. The prompt must NOT hand this to a skill — no wording
      that commits happen as `/tdd` prescribes, or with the discipline that skill
      prescribes; a check greps those spellings and they must appear nowhere.
      The stake is concrete: the tracker linkage rides `vcs.ticketLinkage` and nothing
      else, and req #20's rework proves a fix landed by reading the branch ref.
    - **Refactoring stays in the implement loop, as AfkBuild's stated override.**
      The generated prompt keeps the three-part `red -> green -> refactor` loop and
      says in its own voice that **`the refactor step stays in this loop`**
      (pinned substring) whatever a loaded skill says about where refactoring
      belongs, refactoring each slice while its tests are green. It must also give
      the agent the reason, because the reason is what stops a later rebuild
      "correcting" it back: a refactoring observation that reaches Review is
      classified `niceToHave`, only `mustFix` findings reach rework, and
      `niceToHave` findings are reported in `followUps` and never applied — so a
      deferred refactor is a refactor that never happens.

      A check greps to confirm the **false relocation** appears nowhere: no
      generated text may claim refactoring happens in, belongs to, or reaches the
      code through the Review phase. That claim is what the first generation of
      this requirement wrote, and it was wrong about this very workflow.

    **State these positively and do not characterise the upstream skills' current
    content.** A prompt sentence of the form "`/tdd` says nothing about X" is a
    claim about a file on an auto-updating channel: it is the exact kind of
    statement this ticket exists to remove, and it goes stale silently. The
    generated prompts describe what AfkBuild requires; the spec is where the
    upstream reading is recorded and dated. The same rule governs how a delegated
    skill is *cited*: name the skill and what AfkBuild wants from it
    (`/codebase-design` for the module, interface, depth and seam vocabulary),
    never a section or heading inside it. Headings move on an update the way
    filenames do, and a prompt pointing an agent at a step that is no longer
    there is the same defect in a smaller font.

32. **Review checks seam placement, and only where a human agreed the seams.**
    See *The seam-placement check*. The reviewer already receives the acceptance
    checklist inline; it must also receive the ticket's seam list and its
    provenance, and the run must be unable to report an inferred ticket as
    checked. Generate all six parts — the field without its consumer is the
    defect this requirement is built to avoid.

    1. **Provenance predicate, script-side.** `const seamsAgreedFor = key => …`
       reading the *plan* entry (`planFor`): agreed is `seamsInferred === false`
       **and** a non-empty `seams` list; everything else is inferred. This is the
       same list and the same flag `ticketBlock` printed for the implement agent,
       so reviewer and implementer judge the same boundaries. The reviewer never
       decides provenance for itself.
    2. **A per-ticket prompt block.** `const seamAxis = key => …`, interpolated
       into the review prompt at exactly one site. For an **agreed** ticket it
       prints the seams verbatim and asks the question: do the tests this ticket
       added observe behaviour at these boundaries, or somewhere more convenient?
       For an **inferred** ticket it asks nothing — it states that the plan
       derived the list, that judging placement against it would compare a guess
       with a reading of the same guess, that the reviewer must set
       `status: 'notChecked'` and judge nothing, and that **the run records this
       ticket as not checked whatever is put there**. Say that last part: an
       agent told to fill a field the workflow overwrites has been misled.
    3. **`seamCheck`, required on `REVIEW_SCHEMA`** — required on the review
       object, and itself requiring `['status', 'testsExamined', 'evidence']`.
       `status` is the enum `['atAgreedSeams', 'notAtAgreedSeams', 'notChecked']`.
       `testsExamined` is every test the ticket added or changed, read from the
       diff. `evidence` names, per test, the seam it observes — or for
       `notAtAgreedSeams` the boundary it actually sits at. `misplaced` is the
       optional per-test list. A verdict that carries its evidence as required
       fields cannot be returned information-free, which is what a rejected
       structured-output call retries with (req #26, observed 2026-08-07): an
       `atAgreedSeams` over an empty `testsExamined` then reads as what it is.
    4. **The script forces the inferred verdict.** `const seamVerdictFor = (review, key) => …`
       returns the reviewer's `seamCheck` when `seamsAgreedFor(key)` holds, and
       otherwise the fixed `{ status: 'notChecked', … }` carrying the substring
       **`the plan inferred them, so placement was not checked`**, whatever the
       reviewer returned. A missing or failed review yields the same
       `notChecked`. This, not the prompt, is what makes an inferred ticket
       incapable of reading as checked. Distinguish the *deliberate* absence from
       the missing answer: under `no-review` the evidence says the run was
       invoked with the flag, not that a verdict failed to arrive. The field
       exists so a reader can tell what happened, and a skipped phase reported in
       the tone of a failure defeats that — the per-ticket `review` two fields
       away already reads `skipped (no-review)`.
    5. **The report surfaces both the verdict and its coverage, and the coverage
       is derived from the verdicts.** Per ticket,
       `seamPlacement: seamVerdictFor(…)` beside the existing `seams` /
       `seamsAgreed`. Run-level, `const seamPlacementCheckedTickets = …` in the
       `verification` block beside `seamsInferredTickets`, listing the tickets
       whose verdict is **not** `notChecked` — a ticket is covered because an
       answer came back, never because it was *eligible* for one. Do not derive
       this from `seamsAgreedFor` alone: agreed seams are the precondition for
       asking, not evidence of an answer. A `no-review` run has agreed-seam
       tickets and no verdicts at all, and the enum lets a reviewer return
       `notChecked` on a ticket the prompt told it to check — read provenance
       here and the report claims coverage over both, one field away from the
       verdict saying otherwise. Deriving from the verdict makes the two
       incapable of disagreeing. A report that prints verdicts and not the
       checked set invites a reader to assume the whole run was examined; one
       that prints a checked set wider than its verdicts states it outright.
    6. **A mismatch reaches `followUps`, never rework.** `const seamFollowUps = …`
       derives one ticket-tagged line per `notAtAgreedSeams` verdict and is spread
       into `followUps` beside the `niceToHave` findings and `seamFindings`. The
       reviewer is told, in the prompt, **not** to raise seam placement as a
       `mustFix` finding. Give it the reason, because the reason is what stops a
       rebuild "correcting" it: `mustFix` goes to a rework agent, then to an
       independent audit, and a finding the audit cannot locate holds the ticket
       open on a green gate (req #21) — so a judgement a rework agent may rightly
       decline would block close-out on a ticket that proves its checklist.

    Do **not** regenerate this as a fourth `severity` value, or as a mustFix
    finding with a seam flavour. Both put a redesign judgement into the
    mandatory-fix path, which is the one thing the classification above exists to
    prevent.

33. **An unreadable ticket aborts the run; it is never carried as a blocked one.**
    See *Stop conditions*. Resolve is the only phase that reads the tracker, so a
    ticket it could not read must be stopped on there — every later phase is
    built to consume a goal and a checklist that do not exist. Four pieces:

    - **The agent can say it.** `TICKET_SCHEMA` carries
      `unresolvable: { type: 'boolean' }` (name pinned), and the resolve prompt
      tells the agent to set it — rather than inventing a `status: UNKNOWN`
      ticket with a `goal` that restates the error — when the tracker returns no
      such item after `tracker.unreadableRetry`'s retry. A structured-output call
      must return *something*, so without this field the honest answer is
      inexpressible and the agent fills the required fields with prose; that is
      the `{green: true}` lesson (req #26) in the resolve phase.
    - **The retry comes first, and names the likeliest cause.** The prompt carries
      `tracker.unreadableRetry` verbatim. Where the profile records that the
      tracker CLI can address the wrong account or site, the prompt says so: that
      failure reports as a permissions error on an open ticket, and an agent
      reading it at face value concludes the ticket does not exist.
    - **The run stops, gracefully.** After the resolve fan-out, the script
      collects `const unresolvableKeys = …` (name pinned) — the tickets flagged
      `unresolvable`, plus any key no result came back for at all — and returns
      `abort('Resolve', …)` when the list is non-empty, naming every key. Past
      preflight nothing throws (req #10). The abort text states what state the
      tracker was left in, because that is the reader's first question — and since
      req #39 an abort *does* write to the tickets it managed to read, so the text
      must say which: **the unreadable keys got no write** (this requirement's
      carve-out), and any key that resolved normally in the same fan-out took req
      #39's blocked write. Do not restate the older blanket claim that no tracker
      write happened; on a mixed resolve failure it is false, and a reader who
      believes it will not go looking at the tickets that did get written.
    - **`missing` is subsumed, not kept beside it.** The old behaviour logged a
      warning and continued on the survivors. Do not generate both paths: a run
      that silently narrows its own scope is the failure this requirement exists
      to remove, and leaving the warning in place next to the abort makes which
      one fires depend on how the agent chose to fail.

    Do **not** regenerate this as a blocked ticket, a `help-wanted` label, or a
    close-out comment. All three write to a tracker that just demonstrated it
    cannot be read, on an item whose key may not name anything.

34. **The gate verifies every scope the run can change, not just the primary
    build.** See *A green covers every scope the run can change*. Generated only
    where `build.secondaryChecks` names one or more. Four pieces:

    - **A named block on the gate prompt.** Generate `SECONDARY_CHECKS` — one
      entry per slot item, each carrying its command **and its own directory
      anchor** (req #29's rule applies here for the same reason: a relative
      command has no other anchor). The gate runs them **in addition to**
      `build.command`'s scope, on the same integrated tree, in the same round.
      Put the block on the gate prompt only: the implement agents already build
      what they choose, and the point of this requirement is that the *gate* is
      what the report may speak for.
    - **Every total is a required evidence field.** The slot's totals join
      `build.evidenceFields`, which the profile pins verbatim (req #26 owns the
      rule; this requirement only says the secondary totals are not exempt from
      it). A check that can be skipped is required **with a sentinel** whose
      description carries a pinned substring — never nullable, never omitted.
    - **Both gate sites run it, because there is one gate prompt.** Generate the
      gate prompt **once**, as a single script-level constant interpolated at the
      round-1 site and at the post-rework re-gate. Two hand-written prompts drift,
      and the drift is undetectable from either one's output: the site most likely
      to be forgotten is the re-gate, which is the one running over code no
      reviewer has seen since it changed. A check pins the single declaration and
      counts its call sites.
    - **The report surfaces the secondary totals** in the `verification` block
      beside the primary ones, so a reader can see which scopes the green covers.
      Do not report a number an implement agent measured as though the gate had
      measured it — the run may present its own gate's evidence and nothing else.

    Where `build.secondaryChecks` is `none`, generate no block, no command and no
    field, and let the report state that the green covers the primary scope. An
    empty block is worse than none: it reads as a scope that was checked.

35. **Every agent call goes through one sleep-tolerant wrapper.** See *The
    machine can sleep mid-run*. Generate a single script-level
    `resilientAgent(prompt, opts)` and call **it**, never `agent()`, everywhere
    past preflight — including inside `parallel()` and `pipeline()` stages, where
    an uncaught throw drops that item silently. Four pieces:

    - **Catch the throw, retry, and count.** Wrap the `await agent(...)` in
      `try`/`catch`; on a throw, retry up to `AGENT_STALL_RETRIES` times. The
      constant is script-level and named, so the tolerance is one legible number
      rather than a literal buried in a helper. Calibration is the profile's
      (`concurrency.stallRetries`), because how long a run should wait for its
      operator to come back is a fact about a team, not a discipline.
    - **Say so, every time.** Each retry emits a `log()` naming the label and the
      attempt number. A run that quietly absorbs six stalls and finishes an hour
      late is indistinguishable from a fast one that worked — and the ledger
      cannot record what the report never said. Silence here re-opens exactly the
      hole req #28 closed for mid-ticket stops.
    - **Exhaustion returns `null`, it does not re-throw.** The last failed
      attempt falls out of the wrapper as `null`, which is the shape req #10's
      guards already handle: the run aborts with its survivor report instead of
      dying with a stack trace. This is the whole reason the wrapper is the fix
      for both requirements at once.
    - **The report states the tolerance it used.** Surface the total number of
      stall retries actually consumed in the run's `verification` block. Zero is
      the normal answer and worth printing, because a non-zero one is the only
      evidence a human ever gets that the machine went away — and a report that
      omits it turns a two-hour nap into an unexplained two-hour run.

    Do **not** retry a `null`. A `null` is the engine's report of a terminal
    failure after real, billed attempts (rate limit, credit pool), and looping on
    it burns budget to arrive at the same place. Retry the throw; abort on the
    `null`.

36. **Scopes another owner authors are fenced on every writing agent.** See *A
    scope the run can change is not always a scope it may change*. Generated only
    where `build.readOnlyScopes` names one or more paths. Four pieces:

    - **One block, on every agent that writes.** Generate `READONLY_SCOPES` as a
      single script-level constant naming each path, its owner, and the
      permitted/forbidden verbs, and interpolate it into the implement prompt,
      the rework prompt, and any red-gate fix prompt. One constant for the same
      reason req #34 gives for the gate prompt: two hand-written fences drift,
      and the site that drifts is the one nobody re-reads. A check pins the
      single declaration and counts its call sites, and the count is the number
      of writing agents — a fence present on two of three prompts is a fence on
      none.
    - **Read and check are explicitly permitted.** The block states that the path
      may be read, and that the profile's own checks against it still run.
      Otherwise a literal-minded agent reads a bare prohibition and stops running
      the secondary check that covers it, converting an ownership rule into the
      verification hole req #34 exists to close.
    - **A blocked ticket reports; it does not route around.** The block tells the
      agent what to do when its ticket genuinely needs a change inside a fenced
      path: stop that ticket, name the path and the change, return it so
      close-out carries it as a hand-over item. State both prohibitions
      explicitly — no equivalent change made elsewhere to avoid the fence, and no
      silent omission of the requirement. An agent told only *don't* will pick
      one of those two on its own.
    - **The report names what the fence stopped.** Surface the fenced hand-over
      items in the run's report and on the ticket, so the owner of that path
      learns a change is wanted there. A fence that silently absorbs work is how
      a requirement disappears without anyone deciding to drop it.

    Where `build.readOnlyScopes` is `none`, generate none of it. An empty fence
    block reads as a considered boundary where there is none, which is the same
    failure mode as an empty secondary-check block.

37. **A measurement names the place it is read from, never just its tier.** See
    *Two measurements of the same shape need two places, not two names*.
    `build.evidenceFields` supplies each field's source as a path or artefact, and
    the generated gate prompt carries that path **beside the field it fills**.
    Where two required fields are read from the same-shaped artefact, both paths
    appear in the prompt; a prompt that names only the tiers has now produced two
    runs' worth of swapped labels, in two different agent roles. Do not derive one
    tier's total from another's to resolve the ambiguity — the fields are
    independent readings, and a derivation makes one of them unfalsifiable.

38. **Only close-out moves a ticket past the claim.** See *The claim is the
    building agent's only write*. Generate `tracker.claim` on the implement path
    and **no other tracker transition anywhere outside phase 7** — not on the
    implement path, not in an abort, not in a rework agent. The implement prompt
    carries the prohibition in words, ending with **"never transition it past the
    claim"**, because the agent that has just finished building is the one most
    convinced the work is ready. Where a building agent comments, the comment
    attributes its measurements to itself; a self-report shaped like a gate result
    is the specific failure this closes.

39. **An abort writes to the tracker before it returns.** See *An abort tells the
    tickets it already read*. Generate one script-level
    `trackerBlocked(keys, reason, survivors)` helper that performs the blocked write
    — comment, `tracker.blockedLabel`, assign `tracker.reviewerDefault`, leave in
    `tracker.blockedState` — and call it from **both** consumers: close-out's
    blocked bucket and every `abort()` path. One helper for the reason req #36
    gives for the fence: two hand-written write sequences drift, and the one that
    drifts is the one that runs least often, which here is precisely the abort.
    The single exemption is req #33's unreadable ticket, which writes nothing.

40. **Every agent that runs git in a checkout gets its own worktree.** See *A
    read-only agent still needs a checkout it owns*. `isolation: 'worktree'` is not
    reserved for the agents that write: the reporting agent asks for one too,
    because it reads git state and the only checkout it could otherwise read is the
    user's. An agent that touches no checkout still asks for nothing. Do not
    resolve this the other way by exempting read-only agents from the
    `LOCATION_CHECK` — see req #25, and note that the exemption would land on the
    agent whose report a human reads last.

41. **The language-server surface is a hook into a skill, never guidance copied
    into the script.** See *Language-server awareness*. Where
    `skills.codeNavigation` names a skill, generate:
    - **one** probe agent, spawned once per run after the banner and before phase
      1, at low effort — never one per ticket, and never folded into a resolve
      agent, which runs N times;
    - a `log()` line carrying the **per-language verdict**, enumerated over
      `skills.codeNavigationLanguages`, beside the run banner;
    - the skill resolved **by name** through the same lookup recipe as every other
      skill (req #1's home-relative rule applies — never a literal per-user path),
      cited in the probe, implement and review prompts;
    - **the probe section named once, as one constant.** `skills.codeNavigationProbe`
      supplies the heading text; the script declares it exactly once as
      `const PROBE_SECTION = '<slot value>'` and every prompt interpolates that
      constant. Do not spell the heading a second time — not in another prompt, not
      in a comment, and note that this spec never spells it either, which is why
      you are reading a slot name here and not a quoted string. This is req #1's
      two-lists-must-agree rule applied to a cross-file reference: the heading
      lives in the skill, the pointer to it lives in the profile, and the script
      holds one copy. Three literals of the same string is the shape where a
      rename fixes two of them;
    - the words that make an unresolved server unavailable, so a generation cannot
      quietly treat *answered* as *healthy*;
    - the per-worktree re-check, stated in the implement prompt, because req #40
      gives every writing agent its own checkout and a run-level verdict does not
      reach inside one.

    **And generate nothing that can fail on it.** No preflight throw, no `abort()`
    path, no blocked ticket and no gate field may reference a language server: the
    surface is an optimisation, and the failure mode this requirement exists to
    prevent is a run that dies because a probe did. A negative check belongs in the
    registry for exactly this half, because it is the half a generation drops
    silently — the positive half is visible in the prompts, and its absence is not.

    Where `skills.codeNavigation` is `none`, generate none of it — no probe agent,
    no verdict line, no prompt mention. As with `browser.present`, an absent
    capability is not a skipped one and must not be reported as one.

### Authoring discipline
- The script begins with a pure-literal `export const meta = { name: 'AfkBuild',
  description, phases: [...] }` — no variables, calls, or interpolation in `meta`.
- Author the script and **write it to `.claude/workflows/AfkBuild.js`. Do not
  smoke-test it** on a real ticket — no dummy-ticket run, no letting it touch git /
  the tracker CLI / agents. Surface a `git diff` for review instead.
- **Verification pass (do this before surfacing):** run every check in
  `reference/verification-checks.md` against the freshly generated script. A
  script that fails any check is not handed over — fix and rebuild. Parsing is
  the floor, not the gate: the checks are what confirm the *behavioural*
  requirements above survived generation. Probe P1 (`args: ""`) also serves as
  the parse check — reaching the `AfkBuild needs a job to do` throw proves the
  file parses, at 0 agents and no spend. A `Script parse error` instead means an
  unbalanced brace/quote (see req #11); the reported line is downstream of the
  fault, so suspect the nearest preceding inline-schema `agent()`, fix, and
  re-run until it reaches preflight.
- **Porting and the harness.** The registry doubles as a porting checklist, but
  only half of it does, and the half that does not is silently green. The
  asymmetry, and what a porter may and may not conclude from an all-green pass in
  a new repository, is stated in `reference/verification-checks.md` under *Porting
  and the harness*. Each profile's *Verification bindings* table names the rows
  that bind to its own values.

### Invocation (how a run is actually triggered)
A raw `.claude/workflows/*.js` is **not** auto-registered as a `/AfkBuild` slash
command — that requires the interactive `/workflows` → save step. To run it
unattended (e.g. a container entrypoint), drive it via the **Workflow tool's
`scriptPath`** (loads the file off disk), passing tickets + config tokens as the
workflow's `args` string. `claude -p` blocks until the workflow completes and
prints its report. (`/AfkBuild …` examples elsewhere in this spec describe the
*argument shape*, not a working slash command.)
