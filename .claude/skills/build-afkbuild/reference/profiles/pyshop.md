# AfkBuild profile — `pyshop` (the port probe)

**What this is.** A second profile, written to test whether the profile interface
is complete. `pyshop` is a *plausibly shaped* repository, not a live one: a
single-package Python service, issues in GitHub rather than Jira, `uv` + `pytest`
rather than Maven, no browser suite, no containers, no coding-standard skill.
Nothing here was run; this is a paper port.

**Why a paper port still proves something.** The claim under test is that porting
AfkBuild is a configuration job. A profile is a document, so writing one for a
genuinely different shape and asking "which slot holds this?" finds the same gaps
a real port would find at the same stage — the ones where the spec has no slot,
or where a generic rule turns out to name a Maven/Jira/Docker fact. What it
cannot find is a gap that only appears when the script actually runs. That limit
is stated plainly rather than papered over.

**Everything it could not express was fixed in the spec, not noted here.** The
list of what changed is in *What this port changed*, at the bottom, so the fixes
are auditable against the shape that forced them.

---

## 1. `project`

| Slot | Value |
|---|---|
| `project.name` | pyshop — an order-intake service |
| `project.repoDefault` | `/srv/src/pyshop` |
| `project.agentsDoc` | `CONTRIBUTING.md` at the repository root — conventional commits, imperative subjects, no generated-by footers |

---

## 2. `tracker`

**Scope decision for this profile: consolidated.** This section is the whole
rewrite unit; nothing outside it names GitHub.

| Slot | Value |
|---|---|
| `tracker.name` | GitHub Issues on `acme/pyshop` |
| `tracker.cli` | `gh` (`gh auth status` must pass before launch) |
| `tracker.keyForm` | `#<n>` — a bare issue number, written `#123` |
| `tracker.keyRegex` | key `/^#(\d+)$/`; **no range form** |
| `tracker.rangeSupported` | **no** |
| `tracker.itemTypes` | any issue **not** carrying the `epic` label. An `epic` issue is human-owned and read-only. |
| `tracker.statusModel` | **open/closed plus labels** — there is no status field |
| `tracker.claim` | `gh issue edit <KEY> --add-label in-progress` and `gh issue edit <KEY> --add-assignee @me` |
| `tracker.close` | `gh issue close <KEY> --reason completed` |
| `tracker.blockedState` | left **open** with the `in-progress` label still on it |
| `tracker.blockedLabel` | `help-wanted` |
| `tracker.reviewerDefault` | `@me` |

### 2.1 `tracker.commands`

    Read:       gh issue view <N> --json number,title,body,labels,state
    Comments:   gh issue view <N> --comments
    Links:      gh issue view <N> --json body   (see tracker.dependencyReading)
    Comment:    gh issue comment <N> --body "..."
    Claim:      gh issue edit <N> --add-label in-progress --add-assignee @me
    Close:      gh issue close <N> --reason completed
    Assign:     gh issue edit <N> --add-assignee "<user>"
    Label add:  gh issue edit <N> --add-label "help-wanted"
    Label rm:   gh issue edit <N> --remove-label "help-wanted"

`<KEY>` is `#<n>`; `gh` takes the bare `<n>`, so the profile's commands strip the
`#` and the workflow passes the key through unchanged everywhere else.

### 2.2 `tracker.dependencyReading`

**Prose only.** GitHub has no typed blocker link, so dependencies are read from a
`Blocked by: #<n>` line in the issue body. This is weaker than a link graph and
the profile says so: a missing or misspelled line is invisible, and the plan
phase will partition as if the tickets were independent. A porter who needs
stronger ordering adds a `blocked-by:<n>` label convention and answers this slot
with it.

### 2.3 `tracker.keyVerbatimHazard`

`none` — there is no second, frozen tracker to collide with.

### 2.4 `tracker.seamsConvention`

`none` — this project has no convention for naming seams on an issue. Every
ticket therefore reaches the plan phase with an empty list, the plan infers every
one, and the seam-placement check never runs. The run's coverage line is
correspondingly empty, which is the honest reading.

### 2.5 `tracker.docPointer`

`none`.

---

## 3. `vcs`

| Slot | Value |
|---|---|
| `vcs.defaultBranch` | `main` |
| `vcs.branchPattern` | `feat/issue-<n>` |
| `vcs.commitSubject` | `<type>: <subject>` with a `Refs: #<n>` trailer |
| `vcs.ticketLinkage` | **the `Refs: #<n>` trailer.** Deliberately not `Closes #<n>`: AfkBuild closes the issue itself at close-out, and a `Closes` trailer would close it at merge time, before the finding audit has run. |
| `vcs.retiredBranchForms` | `none` |
| `vcs.commitIdentity` | inherited from the invoking user |

---

## 4. `build`

| Slot | Value |
|---|---|
| `build.module` | `.` — the repository root is the only build scope |
| `build.frontendModule` | `none` |
| `build.command` | `uv run pytest -q` |
| `build.cleanCommand` | `uv sync --frozen && uv run pytest -q` |
| `build.runFrom` | the worktree root |
| `build.stack` | Python 3.13, `uv`, `pytest`, `ruff`, `mypy` |
| `build.testStack` | `none` — every test runs in-process against SQLite; nothing needs a container |
| `build.reducedSuiteFlag` | `none` — there is no conditional skip, so no build can be partial |
| `build.expectedDuration` | ~4 minutes |

### 4.1 `build.scopeInvariant`

`none` — there is one build scope and no wider one to widen to. The spec's
module-scope machinery is inert for this profile: `BUILD_POLICY` states where the
commands run and stops there.

### 4.2 `build.aggregatorSpellings`

`none`.

### 4.3 `build.evidenceFields`

    required: ['green', 'testsTotal', 'buildLine']

| Field | Where the number comes from |
|---|---|
| `testsTotal` | the `N passed` count on pytest's summary line |
| `buildLine` | the verbatim pytest summary line (`=== N passed in Ns ===` / `=== N failed …`), never the shell exit code |

There is no second test tier, so there is no `failsafeTotal` and **no sentinel
pretending there is one**. Adding a field the project cannot measure would
reintroduce exactly the information-free hole the required list exists to close.

---

## 5. `browser`

| Slot | Value |
|---|---|
| `browser.present` | **no** |

`browser.harness`, `browser.suiteNaming`, `browser.observableBehaviour`,
`browser.requires`, `browser.unavailableWhen` and `browser.knownRace` are
**not applicable** — the spec requires them only where `browser.present` is yes.

The workflow's whole browser surface is inert: Resolve classifies no ticket as
browser-observable, Plan demands no browser test, the gate schema carries no
suite count, and no ticket can be browser-unverified. The report says the project
has no browser suite rather than that one was skipped — a skip is a measurement
that did not happen, and there is nothing here to measure.

---

## 6. `worktreePrep`

One item.

**The virtualenv.** A fresh worktree has no `.venv`, and `uv run` would build one
implicitly on first use, serialising oddly under the build ceiling and burning a
lockfile resolve per worktree.

- **Trigger:** this worktree has **no build output yet**.
- **Symptom when skipped:** the first `uv run` in the worktree spends minutes
  resolving, and a concurrent second one fails on a lock contention error that
  reads like a dependency conflict.
- **Command:** from the worktree root, `uv sync --frozen`.

A precondition, not a flake: it fails identically on a retry.

---

## 7. `nonDefectReds`

**Empty.** No environmental red signature is known for this project. The gate
still carries the catalogue block, stating that none is known and that every red
therefore counts on its first occurrence — an empty catalogue is a fact about the
project, not a missing block, and a gate with no block at all would be a
regression a reader could not see.

---

## 8. `concurrency`

| Slot | Value |
|---|---|
| `concurrency.buildSlotsDefault` | **4** |
| `concurrency.sharedResource` | CPU only — the suite is CPU-bound and runs in-process |
| `concurrency.calibration` | four concurrent `pytest` runs on an 8-core runner, measured against wall-clock rather than memory. There is no container stack, so the daemon-memory reasoning that sets this project's sibling profile to 2 does not apply. |
| `concurrency.portsIsolated` | yes — the test client binds nothing |
| `concurrency.reuseRule` | `none` |
| `concurrency.teardownRule` | `none` |
| `concurrency.reclaimIsHuman` | `none` |

---

## 9. `skills`

| Slot | Value |
|---|---|
| `skills.codingStandard` | `none` — the implement agents run on `/implement` + `/tdd` + `/codebase-design` alone, and the review's Standards axis reviews against `CONTRIBUTING.md`, supplied inline |

---

## 10. `docs`

| Slot | Value |
|---|---|
| `docs.conventions` | `${REPO}/CONTRIBUTING.md` |
| `docs.issueTracker` | `none` |
| `docs.operatingManual` | `none` |

---

## 11. `container`

`none` — AfkBuild runs on the host here. There is no container variant, so
`container=` is never declared and the build policy has no environment branch.
`container.image`, `container.dockerSocket`, `container.entrypoint`,
`container.pluginCache` and `container.gitIdentity` are all **not applicable**.

---

## 12. Verification bindings

| Row | Binds | Value for this profile |
|---|---|---|
| P1 | — | unchanged |
| P2, P3, P4 | `tracker.rangeSupported` | **not applicable** — no range form, so the three range throws do not exist and the rows are struck for this profile |
| P5, P6 | `tracker.keyForm` | sentinel key `#999999` in place of `ZZZ-1` |
| P7, P8, P9 | — | unchanged (`#9` for `COMP-9`) |
| S1 | `vcs.retiredBranchForms` | **struck** — no retired form to ban |
| S4 | `project.repoDefault` | **struck** — `/srv/src/pyshop` is not under `/Users/`; the equivalent row greps `/srv/` for exactly 1 |
| S14, S15, S17 | `worktreePrep` | **struck**; replaced by one row pinning `uv sync --frozen` at ≥1 |
| S16 | `worktreePrep` trigger | unchanged — `no build output yet` |
| S20 | `build.evidenceFields` | `required: ['green', 'testsTotal', 'buildLine']` |
| S21, S22 | `browser.present` | **struck** — no browser surface to derive |
| S25 | `build.evidenceFields` | **struck** — no sentinel field |
| S31, S32 | `build.command` / `build.cleanCommand` | `uv run pytest` / `uv sync` |
| S33, S34, S35, S36 | `build.scopeInvariant` | **struck** — one build scope |
| S41, S42, S43, S44 | `concurrency` container rules | **struck** — no containers |
| S49, S51, S52, S53, S54 | `tracker.seamsConvention` | unchanged. The convention is absent, so every ticket is inferred — which is precisely when the honesty machinery matters most, and it stays. |
| S55–S61 | `tracker.seamsConvention` | unchanged, for the same reason. Every verdict is `notChecked` and the coverage list is empty; the rows assert that the run cannot claim otherwise. |

Everything not listed carries across unchanged: 43 of the 71 rows.

**The struck rows are the porting checklist**, and only the *counting* ones are.
See the spec's *Porting and the harness* and the registry's own note: a row
expecting ≥N goes red when the thing it pins is gone; a row expecting no output
goes **silently green**. S43 and S44 are struck above because a reader should
know they are watching nothing here, not because the harness would have told
anyone.

---

## What this port changed

Each item is something this shape could not express, fixed in
`afkbuild-spec.md` or the profile interface rather than noted as future work.

1. **Ranges were assumed.** The key regex, the three range throws (#16) and
   probes P2–P4 were unconditional, and none of them means anything for a bare
   numeric key. `tracker.rangeSupported` is now a slot, the spec states that a
   profile answering `no` generates neither the range parse nor its three throws,
   and req #18's throw table marks those three rows conditional.

2. **Claim and close were modelled as status transitions.** GitHub has no status
   field. The slots are now `tracker.claim` / `tracker.close` / `tracker.blocked`
   as **command lists** the profile supplies, with the *lifecycle* — claim before
   building, close only after the audit, never advance a blocked ticket — staying
   in the spec. A tracker with a status flow answers with a transition command; a
   tracker without one answers with a label edit.

3. **The gate's evidence field list was Maven-shaped.** `surefireTotal` and
   `failsafeTotal` name two Maven test tiers. The *rule* — every measurement the
   verdict rests on is a required field, no nullable holes — is generic; the field
   list is not. `build.evidenceFields` is now a profile slot, pinned verbatim by
   the profile rather than by the spec, and the spec states the rule the list must
   satisfy. This project supplies three fields and no sentinel, because inventing
   a `failsafeTotal: -1` for a project with one test tier would report a skip that
   never happened.

4. **The browser surface had no "absent" answer.** `browser.present = no` had no
   defined behaviour: the honest reading is not "skipped" but "there is nothing
   here to run". The spec now states what the whole browser chain degrades to,
   and that the report distinguishes *no suite* from *a suite that did not run*.

5. **`NON_DEFECT_REDS` had no empty case.** An empty catalogue would have read as
   a dropped block. The spec now requires the block to be generated regardless,
   stating that no signature is known and that every red counts on its first
   occurrence.

6. **The module-scope invariant named a Maven reactor.** The pinned phrase
   `never a repository-root reactor` is a fact about a multi-module Maven build.
   The generic rule is *the generated commands target exactly the declared build
   scope and never widen it*; the phrase that names the wider scope is now
   `build.scopeInvariant`, and a single-scope project answers `none`.

7. **The seam convention had no "absent" answer.** With `tracker.seamsConvention`
   `none`, every ticket is inferred. The spec now says so explicitly and points
   out that this is the case the honesty rules were written for, so none of the
   seam machinery is profile-conditional — only the *convention* is.

8. **The build-duration assumption was in the generic wait policy.** "A full
   verify here takes 30–45 minutes" is this project's number; the detached-wait
   discipline is not. `build.expectedDuration` is a slot, and the policy states
   the discipline with the number interpolated.

9. **The coding-standard skill had a "if present" hedge and no slot.**
   `skills.codingStandard` is now an explicit slot answering `none`, and the spec
   states what the review's Standards axis reviews against when there is none.
