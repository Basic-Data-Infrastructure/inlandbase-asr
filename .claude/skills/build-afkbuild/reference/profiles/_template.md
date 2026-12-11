# AfkBuild profile — `<project name>` (TEMPLATE — copy, do not edit in place)

Copy this file into the project it describes:

    <project-repo>/.claude/afkbuild/profiles/<name>.md

then answer **every** slot. The profile says what a *repository* is; the spec
(`reference/afkbuild-spec.md` in the `build-afkbuild` skill) says what the
*workflow* is. The two are read together at generation time and neither is
complete alone.

Two rules that keep this file from drifting into a fork of the spec:

- **A profile never states a discipline.** Fail-closed reporting, evidence on a
  verdict, proving work from the branch ref, the mid-ticket stop, the detached
  wait, the location check — those are properties of unattended agents, not of a
  repository, and they live in the spec. A profile that restates one is a
  profile drifting toward a fork.
- **Every optional slot may be answered `none`, and `none` has a defined
  generation.** The spec's *Profile interface* table says what gets generated
  then — sometimes "generate nothing", sometimes "generate a block that says
  there is none". Those differ. Do not leave a slot blank; write `none` and let
  the table decide.

Where a slot is a *number*, say what it was measured against. The next host has
to recalibrate rather than inherit a guess.

---

## 1. `project`

| Slot | Answer |
|---|---|
| `project.name` | |
| `project.repoDefault` | |
| `project.agentsDoc` | |

## 2. `tracker` (consolidated — porting to another tracker means rewriting this section)

| Slot | Answer |
|---|---|
| `tracker.name` | |
| `tracker.cli` | |
| `tracker.keyForm` | |
| `tracker.keyRegex` | |
| `tracker.rangeSupported` | |
| `tracker.itemTypes` | |
| `tracker.statusModel` | |
| `tracker.claim` | |
| `tracker.close` | |
| `tracker.blockedState` | |
| `tracker.blockedLabel` | |
| `tracker.unreadableRetry` | |
| `tracker.reviewerDefault` | |
| `tracker.commands` | |
| `tracker.commentFormat` | |
| `tracker.writeFailureMode` | |
| `tracker.dependencyReading` | |
| `tracker.keyVerbatimHazard` | |
| `tracker.seamsConvention` | |
| `tracker.docPointer` | |

## 3. `vcs`

| Slot | Answer |
|---|---|
| `vcs.defaultBranch` | |
| `vcs.branchPattern` | |
| `vcs.commitSubject` | |
| `vcs.ticketLinkage` | |
| `vcs.retiredBranchForms` | |
| `vcs.commitIdentity` | |

## 4. `build`

| Slot | Answer |
|---|---|
| `build.module` | |
| `build.frontendModule` | |
| `build.command` | |
| `build.cleanCommand` | |
| `build.runFrom` | |
| `build.stack` | |
| `build.testStack` | |
| `build.reducedSuiteFlag` | |
| `build.expectedDuration` | |
| `build.scopeInvariant` | |
| `build.aggregatorSpellings` | |
| `build.secondaryChecks` | |
| `build.readOnlyScopes` | |
| `build.evidenceFields` | |

## 5. `browser`

| Slot | Answer |
|---|---|
| `browser.present` | |
| `browser.harness` | |
| `browser.suiteNaming` | |
| `browser.observableBehaviour` | |
| `browser.requires` | |
| `browser.unavailableWhen` | |
| `browser.knownRace` | |

## 6. `worktreePrep`

Zero or more items, each with a **trigger**, the **symptom** a missed item
produces, and the **command**. `none` generates a block stating this project
needs no preparation — which is not the same as omitting the block.

| Trigger | Symptom | Command |
|---|---|---|
| | | |

## 7. `nonDefectReds`

Red signatures the gate re-runs **once** before believing them. An empty list
still generates the block, stating that no signature is known and every red
counts on its first occurrence.

| Signature | Why it is not a defect | What the re-run proves |
|---|---|---|
| | | |

## 8. `concurrency`

| Slot | Answer |
|---|---|
| `concurrency.buildSlotsDefault` | |
| `concurrency.sharedResource` | |
| `concurrency.calibration` | |
| `concurrency.portsIsolated` | |
| `concurrency.reuseRule` | |
| `concurrency.teardownRule` | |
| `concurrency.reclaimIsHuman` | |
| `concurrency.stallRetries` | |

## 9. `skills`

| Slot | Answer |
|---|---|
| `skills.codingStandard` | |
| `skills.codeNavigation` | |
| `skills.codeNavigationProbe` | |
| `skills.codeNavigationLanguages` | |

## 10. `docs`

| Slot | Answer |
|---|---|
| `docs.conventions` | |
| `docs.issueTracker` | |
| `docs.operatingManual` | |

## 11. `container`

Answer `none` for the whole group if this project has no container variant; then
`container=` is never declared and no environment branch is generated.

| Slot | Answer |
|---|---|
| `container.image` | |
| `container.dockerSocket` | |
| `container.entrypoint` | |
| `container.pluginCache` | |
| `container.gitIdentity` | |

## 12. Verification bindings (required — a profile without this is incomplete)

The harness cannot be run against a profile that has not bound its
profile-dependent rows. For each row `reference/verification-checks.md` marks
*(profile)*, either bind it to a value here or **strike** it with a reason. A
struck row is not a passing row.

Read *Porting and the harness* in the registry first: rows that expect **at
least N matches** go red when the thing they pin is missing (which is what a
porter wants), while rows that expect **no output** go *vacuously green* when the
construct they ban cannot occur here at all. A ban whose subject cannot occur is
**retired, not carried**.

| Row | Binding, or STRUCK + reason |
|---|---|
| | |

**A path in a row's *Retires* column is a binding too.** Some rows cite a file by
where it lives — the tracker document behind S51, the code-navigation skill
behind S91, the third scope's `node_modules` behind S81. Those paths are
properties of a *repository*, so the registry names the slot instead of the path
(`docs.issueTracker`, `skills.codeNavigation`, `build.secondaryChecks`) and this
table is where the slot is given a value. A profile that leaves one unanswered
has a row pointing at a file that may not exist here, which fails in the
direction that reads as success.

**Citations that are evidence stay put.** A run id or a ticket key beside a
measured failure records *what was observed*, not where anything lives. It is
never rebound and never struck — a row stripped of its evidence is an assertion
with no provenance behind it.

Report the pass as "N of M rows carried across; K struck (k counting, k bans)",
never as "M/M green".
