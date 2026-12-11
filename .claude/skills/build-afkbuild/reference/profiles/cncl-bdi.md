# AfkBuild profile — CNCL-BDI (`asr-service` / `asr-participant-portal`)

The project half of AfkBuild. `afkbuild-spec.md` describes what the workflow
**is**; this file describes what this repository **is**. `/build-afkbuild` reads
both and generates `.claude/workflows/AfkBuild.js` from the pair.

Every slot the spec's *Profile interface* declares is answered here, in the same
order, under the same slot name. A slot the spec marks optional may be answered
`none` — the spec says what the workflow does when it is.

**This file is generation-time input, not runtime input.** The generated script
has no env/cwd/fs access, so nothing here is read while a run executes: the
values below are baked into the script's config defaults and prompt blocks when
the script is authored. A value that must change *per run* is a config arg (see
the spec's *Input*), not a profile slot.

---

## 1. `project`

| Slot | Value |
|---|---|
| `project.name` | CNCL-BDI — the BDI Association Register (ASR) |
| `project.repoDefault` | `/Users/hartmut/workspaces/BDI/CNCL-BDI` |
| `project.agentsDoc` | `AGENTS.md` at the repository root — naming follows the glossary (condensed in `docs/ai/GLOSSARY.md`), commit messages explain WHY, conventional-commit style, never add `Co-Authored-By` or "Generated with" footers |

`project.repoDefault` is a *default*, overridable by `repo=`; it is the one
user-specific path the generated script is permitted to carry, because a
container or another host overrides it. (Verification row S4 pins that it is the
only one — see *Verification bindings*.)

---

## 2. `tracker`

**Scope decision for this profile: consolidated, not pluggable.** Everything
tracker-specific lives in this one section; a port to another tracker rewrites
this section and nothing else in the profile. The spec records why in
*The tracker seam*.

| Slot | Value |
|---|---|
| `tracker.name` | Jira — project **COMP** on `topsectorlogistiek.atlassian.net` |
| `tracker.cli` | **`acli-comp`, never bare `acli`** (see the `atlassian-cli` skill). `acli-comp auth status` must pass on the host/container before launch; an unauthenticated call stalls the run. Bare `acli` reads a *global, mutable* active-account setting that another agent — or an earlier session — can leave parked on `first8.atlassian.net`; every COMP lookup then fails with **"Issue does not exist or you do not have permission to see it"**, which reads as a permissions problem on a ticket that is in fact fine. `acli-comp` pins the site and cannot be flipped out from under a run. |
| `tracker.keyForm` | `COMP-<n>` — a project prefix, a hyphen, a number |
| `tracker.keyRegex` | key `/^([A-Za-z][A-Za-z0-9]*-\d+)$/`; range `/^([A-Za-z][A-Za-z0-9]*?)-(\d+)\.\.(?:([A-Za-z][A-Za-z0-9]*?)-?\|-)?(\d+)$/` |
| `tracker.rangeSupported` | yes — `COMP-30..COMP-34`, `COMP-30..-34`, `COMP-30..34` are equivalent |
| `tracker.itemTypes` | AfkBuild may transition only **Taak (Task)** and **Sub-task** items. Epic / Story / Bug are human-owned and read-only. |
| `tracker.statusModel` | a status field with the flow `To Do → Ready for dev → Doing → In Review → Done` |
| `tracker.claim` | `acli-comp jira workitem transition --key <KEY> --status "Doing" --yes` |
| `tracker.close` | `acli-comp jira workitem transition --key <KEY> --status "Done" --yes` (if the board disallows a direct jump, go via `In Review` first) |
| `tracker.blockedState` | left in `Doing` — a blocked or unlanded ticket is never advanced |
| `tracker.blockedLabel` | `help-wanted` |
| `tracker.unreadableRetry` | one retry with `acli-comp` spelled explicitly, then `acli-comp jira auth status` to name the site actually authenticated against. The wrong-site trap in `tracker.cli` is by far the likeliest cause here, and it reports as a permissions error on a ticket that is fine. (What the run *does* once a ticket is unreadable is a discipline, not a project fact — the spec owns it, under *Stop conditions* and generation req #33.) |
| `tracker.reviewerDefault` | `@me` — the `acli-comp`-authenticated user, i.e. whoever launched the run |
| `tracker.commentFormat` | ADF: every `COMP-<n>` carries a link mark, and a story-derived ticket opens by naming its story — see §2.1.1 |
| `tracker.writeFailureMode` | a refused `edit` prints `✗ Failure: …` on stdout and **exits 0** — see §2.1 |

### 2.1 `tracker.commands`

    Read:       acli-comp jira workitem view <KEY> --json
    Comments:   acli-comp jira workitem comment list --key <KEY>
    Links:      acli-comp jira workitem view <KEY> --json --fields issuelinks
    Comment:    acli-comp jira workitem comment create --key <KEY> --body "..."
    Transition: acli-comp jira workitem transition --key <KEY> --status "<Status>" --yes
    Assign:     acli-comp jira workitem assign --key <KEY> --assignee "<user>" --yes
    Label add:  acli-comp jira workitem edit --key <KEY> --labels "help-wanted" --yes
    Label rm:   acli-comp jira workitem edit --key <KEY> --remove-labels "help-wanted" --yes

Every command is `acli-comp`. Substituting bare `acli` is the failure that lost
COMP-412/413/414 on 2026-08-10 — see `tracker.cli`.

The comment body flag is **`--body`**, not `--comment`. `--comment` is rejected
outright (`unknown flag`), so an agent handed it burns turns discovering the
right one; a generated prompt carrying it is a defect, not a cosmetic slip.
Verified 2026-08-10 against `comment create --help`, along with the rest of this
list: `transition --key --status --yes`, `assign --key --assignee --yes` and
`edit --key --labels / --remove-labels --yes` are all correct as written.

Label operations add and remove only — they never replace the ticket's other
labels.

**A refused write still exits 0.** `acli jira workitem edit` prints a rejected
payload as a line beginning `✗ Failure:` on **stdout** and exits 0, so an agent
reading the exit code — or only the last line — records a write that never
happened. Check the output for a leading `✗`. The known refusal is a description
whose ADF payload exceeds 32768 bytes. `bdi-core/docs/agents/issue-tracker.md` states the
same rule to a human.

### 2.1.1 `tracker.commentFormat`

Every comment and description AfkBuild writes goes into **ADF** (Atlassian
Document Format), where plain text does **not** auto-link. Two rules, so the
ticket graph stays walkable by clicking:

- **Every `COMP-<n>` in the text is a link** to
  `https://topsectorlogistiek.atlassian.net/browse/COMP-<n>`, as a link mark on
  the key's own text node. A bare key renders as dead characters. (The old wiki
  markup auto-linked keys, which is why so many older tickets read as dead text.)
- **A ticket AfkBuild creates that came out of a story opens by naming it** on
  the first line — `This is part of story COMP-<n> '<story title>'`, key linked.
  The reader wants the story, not the wayfinder map it was spun out of.

`tools/jira/navlinks.py COMP-<n>` applies both to **one ticket at a time** and is
idempotent — call it right after creating each ticket. There is no bulk/sweep
mode any more (a project-wide `apply` once silently discarded ticket bodies via
a `with_intro` bug; fixed, but the sweep capability was removed with it, not
just the bug). `bdi-core/docs/agents/issue-tracker.md` states the producer side to a
human; COMP-467 added both rules.

### 2.2 `tracker.dependencyReading`

Dependencies are the tracker's own **`Blocks`** links, read with
`view --json --fields issuelinks` — **not** `link list`, which blanks the outward
key and labels both directions "Blocks", so it cannot tell blocker from blocked
(the `atlassian-cli` skill's *Issue links (Blocks)* section states the rule).

- an **inward** link (`inwardIssue`, "is blocked by") on `<KEY>` means `<KEY>` is
  blocked by that issue and must not build before it;
- an **outward** link (`outwardIssue`) means `<KEY>` blocks the other ticket and
  does not constrain `<KEY>`'s own order.

The link graph is the source of truth; "Blocked by" prose in a description is
not. `bdi-core/docs/agents/issue-tracker.md` states the same rule to the ticket author.

### 2.3 `tracker.keyVerbatimHazard`

**Present, and expensive.** GitHub Issues are frozen and off-limits — never `gh`,
never a bare `#N`. A key stripped to its bare number (`9`) hits the frozen GitHub
issue #9 rather than COMP-9, so every call names the full key verbatim.

### 2.4 `tracker.seamsConvention`

A leaf ticket carrying the `ready-for-agent` label names its seams in a **`Seams`
section** in the description. `bdi-core/docs/agents/issue-tracker.md` states the producer
side of the convention; the spec's phase 1 and 2 are the consumer side. A ticket
without the section yields an empty list, which is what makes the plan phase
infer.

### 2.5 `tracker.docPointer`

`bdi-core/docs/agents/issue-tracker.md` — the project's own statement of the tracker
rules, including the seam convention and the dependency-link rule. Agents are
told the rules inline; only the spec cites this file, and only by the rule it
states.

---

## 3. `vcs`

| Slot | Value |
|---|---|
| `vcs.defaultBranch` | `main` |
| `vcs.branchPattern` | `feat/<KEY>` — the FULL ticket key, per `AGENTS.md`. A taken name becomes a numbered variant (`feat/COMP-9-2`); nothing is ever deleted to free one. |
| `vcs.commitSubject` | `<type>(<KEY>): <subject>` — conventional commit, the ticket key as the scope |
| `vcs.ticketLinkage` | **the commit subject scope and nothing else.** No `Closes #N`; the former GitHub `Refs: #N` requirement is dropped. |
| `vcs.retiredBranchForms` | `feat/t<N>` (the bare T-number form) — retired, never generated |
| `vcs.commitIdentity` | inherited from the invoking user. The host clone must not pin a local `user.name`/`user.email`; the container's `run.sh` forwards the host identity and `entrypoint.sh` applies it. |

---

## 4. `build`

| Slot | Value |
|---|---|
| `build.module` | `asr-service` |
| `build.frontendModule` | `asr-participant-portal` |
| `build.command` | `./mvnw -B verify` |
| `build.cleanCommand` | `./mvnw -B clean verify` |
| `build.runFrom` | the module directory inside the agent's worktree |
| `build.stack` | Quarkus, Java 25, Maven via `./mvnw` |
| `build.testStack` | DevServices **Docker** — Postgres + Keycloak. DB-backed tests (`@Tag("requires-database")`) and integration tests need it. |
| `build.reducedSuiteFlag` | `-DskipITs=true` (activates the pom `no-docker` profile) |
| `build.expectedDuration` | 30–45 minutes for a full `verify` |

### 4.1 `build.scopeInvariant`

**The invariant.** Every build command AfkBuild generates targets **exactly one
module** — a module-local `./mvnw` run from that module's directory, or
`mvn -f <module>/pom.xml` run from the worktree root — and **never a
repository-root reactor**. That phrase is a pinned substring in `BUILD_POLICY`.

**The rule is live, not hypothetical.** A root `pom.xml` does exist here —
`nl.bdi.asr:bdi-aggregator`, `<packaging>pom</packaging>`, modules `asr-participant-portal`
then `asr-service`. It is a *pure* aggregator (neither child declares it as
`<parent>`, so a standalone module build is unaffected), but it is a real reactor
that also drives, as `exec-maven-plugin` executions, a yarn/keycloakify build of
`keycloak-theme/` and a `docker buildx` Keycloak image. A bare `mvn -B verify`
one directory above the module therefore does not merely widen the test scope —
it reaches for yarn and Docker, and on a Docker-less container run it fails on
work nobody asked for.

**The wrapper-versus-toolchain-`mvn` choice, decided.** The generated **default**
is the module wrapper, run from the module directory. Three facts decide it, all
re-checked 2026-11-11:

- The `docker/afkbuild` image installs **JDK 25 and no Maven** — by design; its
  Dockerfile says the wrapper fetches Maven itself. In that variant the module
  wrapper is the only Maven that exists, and a `mvn` default would die on the
  first build of every containerised run.
- The `build=`/`buildclean=` **token** form cannot repair that: the args string is
  split on whitespace *and* commas, so a multi-word command survives only in the
  object form, and `entrypoint.sh` passes a string. The shipped default *is* the
  command the container runs.
- In this repo the root `./mvnw` **does express** a root-reactor build, and a module
  `./mvnw` delegates to it, so the module scope comes from the directory the command
  runs in. A wrong cwd at the repository root therefore builds the whole reactor
  rather than failing; the generated commands always `cd` into the module first.

**The standing project rule still wins on the host.** This repo's convention —
nix-provided `mvn -f <module>/pom.xml`, no wrapper — is what a
human runs here, and nix exists precisely so a build does not download its own
toolchain (the wrapper pins Maven 3.9.15; the nix host currently offers 3.9.16).
A host run honours it with the object form
(`{ build: 'mvn -B -f asr-service/pom.xml verify', buildclean: 'mvn -B -f
asr-service/pom.xml clean verify' }`). Both forms satisfy the invariant, which is
the thing being pinned; the wrapper is a **default**, not a constraint.

**One thing the invariant does not license.** Module-scoped does not mean
`clean`-safe: an `asr-participant-portal` `clean verify` that fails before `package` deletes
`target/quarkus-app/quarkus-run.jar`, and the next `asr-service` browser-e2e run
then fails on a missing BFF — a false red. The worktree preparation below
therefore packages and never cleans.

**Audit, 2026-11-11 — recorded so it is not re-derived.** Re-run from scratch; it
corrects an earlier version of the spec and the `asr-maven-invocation` memory,
which both claimed there was no root pom:

| Claim | Result |
|---|---|
| Root wrapper | **Present** — `./mvnw` at the repository root pins Maven 3.9.15. |
| Root pom | **Present** — `nl.bdi.asr:bdi-aggregator`, tracked since 2026-07-23, aggregating asr-participant-portal, asr-admin-portal and asr-service in that order. The earlier "no root reactor" claim was false. |
| Module wrappers | **Present and tracked** — `asr-service/mvnw`, `asr-admin-portal/mvnw`, `asr-participant-portal/mvnw`, each a delegate to the root wrapper. `asr-service/mvnw -v` prints Maven 3.9.15. |
| Toolchain `mvn` | Present on the host via nix (3.9.16); **absent** in `docker/afkbuild`. |
| Both invocation forms on this host | Verified working — transcripts of three unattended runs, plus this re-check. |

No defect today: the shipped default already runs from the module directory, so
its scope is already the module build the project rule intends. What was missing
was the rule. It is above; nobody needs to re-derive it, and nobody should "fix"
the non-problem.

### 4.2 `build.aggregatorSpellings` (banned in generated text)

`-pl `, `-am `, `bdi-aggregator`, `-f ../…`, `-f pom.xml`, `-f ${REPO}/pom.xml`.
No generated command may reach the aggregator by any of them. A run that
genuinely wants toolchain Maven overrides `build`/`buildclean` in the object
form; the invariant binds the override too.

### 4.3 `build.secondaryChecks`

**Two items.** `build.command` is
`asr-service`-scoped, and `asr-participant-portal`'s lint + unit tests are **not** reached
by it. They are also not reached by the worktree preparation, which packages the
BFF jar with `-DskipTests` precisely so it stays fast — so Quinoa's `npm ci`,
lint and vitest, which *would* run inside a full `asr-participant-portal` Maven `package`,
are skipped there too.

| | |
|---|---|
| Name | `frontend` |
| Command | `npm run test` — `package.json` defines it as `npm run lint && vitest run`, and `pretest` runs `generate:api` first, so the generated API types are refreshed as part of it |
| Runs from | `<frontendmodule>/src/main/webui` |
| Total | the vitest summary's passing test count (`Tests  <n> passed`), or **`-1` when the frontend checks were SKIPPED** |

| | |
|---|---|
| Name | `test-automation` |
| Command | `npx tsc --noEmit` and then `npx eslint . --ext .ts,.tsx,.js` — **never with `--fix`**; the `package.json` `lint` script carries `--fix`, and a gate that edits the tree it is measuring is not a measurement. The dependencies come from §6.3, not from this command |
| Runs from | `test-automation` at the worktree root |
| Total | how many of those two checks passed, **`2` being clean**, or **`-1` when the test-automation checks were SKIPPED** |

**Why a passed-checks count and not an error count.** Every other evidence field
is a number where higher is better, and `mergeGate` reads a *lower* value on a
re-gate as a measurement drop. An error count inverts that: 3 errors → 0 would be
recorded as a regression and 0 → 3 as an improvement, silently, in the one
mechanism that exists to notice degradation. Counting checks that passed keeps the
field in the same direction as the rest, so the drop detector needs no special case.

**The Playwright suite is deliberately NOT in this item.** It needs a live stack
the gate's worktree does not have, and the standing project instruction is that
browser e2e runs nightly or by hand and never gates. What this item buys is that
the scope *compiles and lints* — which is the part a run can break without anyone
noticing until a nightly goes red.

**Why this is a gate item and not an implement-agent habit.** The implement
agents here do run it — that is how the gap stayed hidden. On 2026-08-10 the
COMP-411 implement agent ran it green at its own commit, a rework agent then
changed `asr-participant-portal` sources, the gate re-ran `asr-service` only, reported
green, and the ticket closed `Done` over two red vitest cases
(`RequestsListView.spec.ts`, stale row/action counts the rework had invalidated).
Every number in that report was true; the join was not. Any agent may edit any
file in the worktree, so the scopes a run can change are all of them.

### 4.3.1 `build.readOnlyScopes`

**One path, authored in under rules** (TDR-CORE-0073, since 2026-10-05 — before that it was read-only). The slot keeps its name because the harness reads it as `READONLY_SCOPES` on all three authoring prompts.

| | |
|---|---|
| Path | `test-automation/` at the repository root |
| Design | the project's dedicated test engineer — the suite's design and every brand-new test's sketch are hers |
| May | read any file; run `build.secondaryChecks`' `test-automation` item against it (`npx tsc --noEmit`, `npx eslint . --ext .ts,.tsx,.js`); run its §6.3 dependency install; fix the drift the ticket's product change causes and extend an existing test |
| How | every change on `test/<KEY>-<slug>`, same key, cut from the ticket branch at the first edit, holding `test-automation/` changes only; merged back `--no-ff` as `test(<KEY>): merge test/<KEY>-<slug>` with a *Judgement calls* list and a `Test-Branch:` trailer, without waiting for review |
| May not | delete, skip or `.fixme` a test; weaken an assertion; loosen a timeout or retry; edit a test to match behaviour the ticket does not state; write a brand-new test without the test engineer's sketch; report an edit as passing the Playwright suite, which the run cannot execute |
| When a ticket needs a change the rules do not allow | stop that ticket, name the path and the change wanted, return it as a hand-over item; never make an equivalent change elsewhere to avoid the fence, and never drop the requirement silently |

**Why this path and not the other two test tiers.** The repository has three test
tiers with two owners. `asr-service`'s surefire and failsafe suites — including
the `*BrowserE2EIT` classes — and `asr-participant-portal`'s vitest suite are authored by
whoever changes the code they cover, which on an AfkBuild run is the implement
agent. That is ordinary TDD and the fence must not reach it. `test-automation` is
a separate npm Playwright suite (`@playwright/test`, its own toolchain, its own
Node) whose design is a person's, so an agent's changes there land as their own
merge, findable by trailer, instead of mixed into product commits.

**Checked and authored under rules is the intended combination.** This path is in
`build.secondaryChecks` *and* here: the gate compiles and lints it every round, so
the run cannot break it silently, and the rules here bound what the run writes to
it. Reading the rules as permission to stop checking would re-open exactly the
hole §4.3 closed.

**Observed 2026-08-11, which is why this slot exists.** The COMP-413 run's
implement agent edited code in this path. Nothing in the generated script said it
should not — the ticket did not mention ownership, the scope was visible in the
worktree like any other, and every incentive on that prompt pointed at making the
ticket pass. The run was allowed to continue by decision; the fence was the fix, and the rules
that replaced it on 2026-10-05 keep its point — nothing reaches this path without
a prompt saying how.

### 4.4 `build.evidenceFields`

The gate schema's required list, pinned **verbatim** here (verification row S20
greps for it):

    required: ['green', 'surefireTotal', 'failsafeTotal', 'frontendTotal', 'testAutomationChecks', 'browserSuites', 'buildLine']

| Field | Where the number comes from |
|---|---|
| `surefireTotal` | the `Tests run:` summary total read from **`target/surefire-reports`** — the directory, not the tier name: both tiers print the same line, so the path is the only thing that distinguishes this number from the next one (req #37) |
| `failsafeTotal` | the `Tests run:` summary total read from **`target/failsafe-reports`**, or **`-1` when integration tests were SKIPPED** — a required integer with a sentinel, never a nullable field: nullable re-opens the information-free hole, while "skipped" is a measurement the run must *state*, not omit. That description substring is pinned. |
| `frontendTotal` | the vitest summary's passing test count from `build.secondaryChecks`' frontend item, or **`-1` when the frontend checks were SKIPPED** — same sentinel rule, same reason, and that description substring is pinned too |
| `testAutomationChecks` | how many of `build.secondaryChecks`' test-automation checks passed — `2` is clean, or **`-1` when the test-automation checks were SKIPPED**. Same sentinel rule and same reason as the two above, and that description substring is pinned too. Counted upward on purpose: see §4.3 |
| `browserSuites` | the count of `*BrowserE2EIT` classes that reported results — `0` when the suite did not run |
| `buildLine` | the verbatim `BUILD SUCCESS` / `BUILD FAILURE` line, grepped out of the build log, never the shell exit code (a `tee` wrapper prints it empty even on success) |

---

## 5. `browser`

| Slot | Value |
|---|---|
| `browser.present` | **yes** |
| `browser.harness` | Playwright + Chromium, Failsafe-bound (ADR-00015) |
| `browser.suiteNaming` | `*BrowserE2EIT` |
| `browser.observableBehaviour` | **only what the real stack alone can prove**: a real token, a real IdP redirect (OIDC/PKCE login, eHerkenning step-up), a real row persisted and read back through the real endpoint. **Not** UI screens or "the click called the right endpoint" — that is tier 2, see §5.2 |
| `browser.requires` | a launchable browser (Chromium — baked into `docker/afkbuild` at build time) **and** a runnable stack the suite can reach (the DevServices Keycloak+Postgres the flows log in against, which themselves need Docker) |
| `browser.unavailableWhen` | `container=true`, or a probe finding no browser or no reachable stack. The in-container variant mounts no Docker socket, so DevServices cannot come up and browser e2e only runs on a Docker host. |

### 5.1 `browser.knownRace`

The browser harness reserves its two pre-startup ports by opening a
`ServerSocket` on `0`, reading the OS-assigned port back and closing it — Quarkus
needs both values as config *before* startup. Re-verified against `E2EPorts` on
2026-08-07, after the port work: the reserve→bind window is **still open, and
still cannot be closed here**, because Quarkus/DevServices — not the reserving
code — performs the eventual bind. A lost race surfaces as a `*BrowserE2EIT`
class failing at **startup** with a `BindException`.

The rule this obliges — a browser-e2e gate absorbs one re-run of that red before
believing it — is generic and lives in the spec. This profile satisfies it
through the browser-e2e entry in `nonDefectReds` below, which is the single place
that signature is written down. The dedicated CI job
(`.github/workflows/asr-service-browser-e2e.yml`) does the same with a bounded
two-attempt retry.

### 5.2 `browser.admissionRule`

**An implementing agent must not create a new `*BrowserE2EIT` for frontend
behaviour.** Frontend behaviour — what a screen renders, which endpoint a click
calls, how a list partitions — is proven in tier 2: vitest against the mock seam
at `bdi-core/portal-shared/src/data/mock/`, with no backend running.

A new browser suite is admitted only when it names something **only the real
stack can show**: a real token, a real IdP redirect, a real row persisted and
read back through the real endpoint. Test: if the assertion survives with the
backend stubbed, it is tier 2 and does not belong here.

This slot was corrected on 2026-08-12 (COMP-474). It previously read "UI screens,
… admin attestation views", which told the implement agent the opposite and is
why 18 such classes exist. They are **not** precedent and are migrating under
COMP-477. Authority: [ADR-00023](../../../../../bdi-core/docs/arc42/09-decisions/00023-test-strategy.md);
short form for agents: [`bdi-core/docs/agents/test-tiers.md`](../../../../../bdi-core/docs/agents/test-tiers.md).

Regenerating `AfkBuild.js` from this profile is a separate, user-invoked step.

---

## 6. `worktreePrep`

An isolated worktree is a clean checkout: no build output, no `node_modules`, and
none of the git-ignored generated files this repo needs. Two items, both
**preconditions** rather than flakes — a build failing on either fails
identically on a retry, so neither joins `nonDefectReds`.

### 6.1 The packaged frontend jar

The browser e2e tests boot the frontend from
`<frontendmodule>/target/quarkus-app/quarkus-run.jar`.

- **Trigger** (stated positively, and only positively): the browser-capability
  probe says the e2e suite will actually run **and this worktree has no build
  output yet**. That second phrase is a pinned substring. Packaging is
  per-worktree; a jar in the main checkout does not count.
- **Symptom when skipped:** `SelfServiceIntakeEmailOtpBrowserE2EIT` and
  `ApplicationWizardBrowserE2EIT` fail at **startup** with
  `Unable to start ... BffFrontendTestResource` →
  `IllegalStateException: Packaged asr-participant-portal BFF not found at
  <worktree>/asr-participant-portal/target/quarkus-app/quarkus-run.jar`, while every other
  test passes.
- **Command:** from `<frontendmodule>` in this worktree,
  `cd <frontendmodule> && ./mvnw -B package -DskipTests` — that module's own
  wrapper, carrying its own module anchor per `build.moduleScopeRule`.

The retired trigger — "the run touched frontend sources" — must appear nowhere in
the generated text, not even as something to avoid. COMP-434 touched only backend
files in a new worktree and hit the red anyway (2026-08-07).

### 6.2 The frontend toolchain and generated API types

`node_modules` and
`<frontendmodule>/src/main/webui/src/data/api-types.gen.d.ts` are both git-ignored
(TDR-CORE-0010); the types are generated from the committed `openapi/openapi.json`.
Missing or stale, `vue-tsc` reports errors that read like genuine type bugs — the
expensive failure, because it invites an agent to "fix" code that is correct. It
has bitten three times.

The repo already self-heals its *hooked* paths, so do not over-solve this:
`package.json` runs `generate:api` from `prebuild` and `pretest`, and Quinoa
drives `npm ci`, lint, vitest and the bundle inside the frontend module's Maven
`package`. The exposure is the **unhooked** paths. So route frontend work through
the frontend module's Maven build or a pre-hooked npm script, and when a direct
`vue-tsc` or a bare `npm run lint` is genuinely needed, run
`npm ci && npm run generate:api` in `<frontendmodule>/src/main/webui` first.

### 6.3 The test-automation dependencies

`test-automation/node_modules` is git-ignored, so it is **absent in every fresh
worktree** — confirmed against the COMP-412 integration worktree on 2026-08-11.

- **Trigger** (positive only): a test-automation check is about to run in this
  worktree and it has no build output yet.
- **Symptom when skipped:** `tsc --noEmit` cannot resolve `@playwright/test` and
  emits errors across every spec and page-driver file at once. Expensive for the
  usual reason — a wall of type errors reads as genuine breakage rather than as a
  missing install, and invites an agent to "fix" correct code.
- **Command,** from `test-automation`: `npm ci --ignore-scripts`

**`--ignore-scripts` is the whole point of this entry, not a detail.** That
module's `postinstall` is `playwright install chromium`, so a plain `npm ci`
makes the gate download a browser into the shared user-level
`~/Library/Caches/ms-playwright` (890 MB as measured). The gate runs `tsc` and
`eslint`; neither launches a browser. Reaching for the network — and writing to a
cache shared with every other checkout on the host — to satisfy a typecheck is
cost the gate must not pay, and it is exactly the kind of slow step that makes a
run "feel like it takes very long" for a reason nobody can see in the output.

**Related, and NOT fixed here — the frontend suite runs on a different Node than
the build does.** Quinoa installs its own Node (`quarkus.quinoa.package-manager-install.node-version=22.14.0`,
into `asr-participant-portal/.quinoa/node`) and uses it for `npm ci`, lint, vitest and the
bundle inside the Maven `package`. `build.secondaryChecks`' frontend item runs
`npm run test` directly, on whatever Node is on PATH — v24.16.0 on this host. Both
satisfy the module's `engines` (`^20.19.0 || >=22.12.0`), so nothing is broken,
but the gate is not measuring the environment the build uses. Recorded so it is a
known divergence rather than a surprise; deciding what to do about it belongs with
the wider "how much do we test, when and where" question.

---

## 7. `nonDefectReds`

Four red signatures here are environmental rather than code. The gate re-runs a
matching command **once** and reports red only if the second run fails the same
way (the generic rule is the spec's).

- An **ArchUnit discovery error as the only error**, with no test failure
  anywhere — an orphan `*.dumpstream` a killed run left in the failsafe reports.
- A **bind exception on a fixed port**.
- A **browser-e2e class failing at startup with a bind exception** — the
  reserve-then-bind window of `browser.knownRace`, which a fresh boot resolves.
- A **corrupted-channel / forked-VM message in the failsafe summary**.

---

## 8. `concurrency`

| Slot | Value |
|---|---|
| `concurrency.buildSlotsDefault` | **2** |
| `concurrency.sharedResource` | the host Docker daemon — every building agent boots its own DevServices Postgres + Keycloak on it |
| `concurrency.calibration` | one DevServices stack per building agent against a measured **7.65 GiB** daemon, which fits roughly one to two heavyweight `verify` runs. The engine's own cap is `min(16, cores - 2)` — 8 on the 10-core host that built this — and it counts *agents*, not containers, so it is four to eight times the real ceiling, in the direction that OOMs the host. |
| `concurrency.stallRetries` | **8** — see 8.4 |
| `concurrency.portsIsolated` | **yes.** Both modules bind an OS-assigned port under `%test` (`%test.quarkus.http.test-port=0` and `%test.quarkus.management.test-port=0` in `asr-service`, `%test.quarkus.http.test-port=0` in `asr-participant-portal`, COMP-434/435), and the browser harness picks free ports per JVM. COMP-436 measured it: five overlapping runs on one host bound 67 distinct ports, none reused, zero `BindException`. So running the module's `verify` by hand beside a live run is safe. |

### 8.1 `concurrency.reuseRule`

The host-global `~/.testcontainers.properties` — not in this repo, and not
something the workflow may edit — carries `testcontainers.reuse.enable=true`, and
**Ryuk deliberately never reaps a reusable container**. Verified: after a clean
`BUILD SUCCESS`, Ryuk killed Keycloak and itself on JVM exit and left Postgres
running indefinitely. The reuse hash is keyed on the DevService config *including
the working directory*, so every worktree path mints a fresh never-reaped
Postgres; a run spawning ~20 worktrees leaves one orphan per (path ×
config-hash), snowballing toward ~200 at 50–100 MB each. Worktree-per-agent and
container reuse are incompatible by construction.

The lever a workflow has is the environment variable, so every build command runs
with **`TESTCONTAINERS_REUSE_ENABLE=false`** exported. That spelling is a pinned
substring.

### 8.2 `concurrency.teardownRule`

**`kill the JVM, never the published port`** — pinned substring, stated this way
round, positively naming the JVM — the agent's *own* JVM: kill the pid it
recorded, or the one `pgrep -fl java | grep -F "<worktree path>"` names; Ryuk
reaps the containers behind it. Never kill by pattern (`pkill -f "quarkus:dev"`
was the old spelling): one machine runs the user's own `quarkus:dev` session and
peer builds next to the run, and a pattern kill takes them all. The listener on a container's published port is
the Docker *backend proxy*, not the application: killing the process holding that
port bounces the whole daemon. Observed — it took down unrelated stacks, the
daemon needed `open -a Docker` to come back, and the containers it orphaned then
needed manual removal, which an agent is not permitted to perform. So the mistake
strands the agent in a state it cannot clean up.

The kill-by-port spelling (`lsof -ti`, `lsof -t -i`, `lsof -i tcp`) must appear
nowhere in the generated text: a prompt that spells it out half-reads as licence
to run it.

### 8.3 `concurrency.reclaimIsHuman`

Sweeping leftover containers (`docker rm -f` over the testcontainers label) is a
human step for the operating manual. The workflow generates no container-removal
command (`docker rm`, `docker kill`) and no agent prompt asks for one — the
auto-mode classifier denies container removal to agents, so an instruction to do
it produces a stalled agent, not a clean daemon.

### 8.4 `concurrency.stallRetries`

**8 retries.** The engine gives each `agent()` call 6 attempts at a 180 s stall
window — about 18 minutes of wall clock before it throws — so 8 further attempts
buys roughly **2.5 hours** of tolerated freeze. That is sized for a lunch, a
commute or a school run, which is what actually interrupts a run on this host: a
MacBook on battery, where closing the lid sleeps unconditionally.

It is affordable because a stalled attempt is not a billed one. Measured
2026-08-10 on run `wf_6cf269d0-4b8`: five successive attempts against a sleeping
machine produced transcripts of the prompt plus an interruption, **no assistant
turn and no tokens**, so the tolerance costs wall-clock time and nothing else.

The operator precondition this cannot replace: keep the machine on AC power, or
leave the lid open. On battery, lid-close sleeps regardless of `caffeinate`,
which blocks only *idle* sleep — `pmset -g custom` on this host reads `sleep 1`
on battery against `sleep 0` on AC. Recovery when the tolerance is exceeded is
`Workflow({scriptPath, resumeFromRunId})`, which replays the completed agents
from cache and re-runs only the one that died. Both belong in
`docs.operatingManual`, not in a generated prompt.

---

## 9. `skills`

| Slot | Value |
|---|---|
| `skills.codingStandard` | `java-coding-standard`, project-owned, in `${REPO}/.claude/skills/` |
| `skills.codingStandardApplies` | every line of Java written |
| `skills.codeNavigation` | `code-navigation`, project-owned, in `${REPO}/.claude/skills/` |
| `skills.codeNavigationProbe` | the section headed **Verify it resolved the project** |
| `skills.codeNavigationLanguages` | `java` (`jdtls`, serving `asr-service` and `asr-participant-portal`) and `typescript` (`typescript-language-server`, serving the Vue front end) |

Both servers have been on `PATH` since 2026-08-12 and need no `settings.json`
entry. The Java one is the reason the probe exists rather than a bare
availability check: measured 2026-08-13 on this repo, an unimported `jdtls`
answered `findReferences` on `spi/Criterion` with 2 references in 1 file where 9
files under `asr-service/src/main/java` mention the type, and reported that state
only as a diagnostic — which the `LSP` tool does not expose. TypeScript resolved
correctly in the same session, which is why the verdicts are per language here and
not one flag.

The generic skills (`implement`, `tdd`, `codebase-design`, `code-review`) are the
spec's, not the profile's: they are the same wherever AfkBuild runs, and the
lookup recipe that resolves them is generic too.

---

## 10. `docs`

| Slot | Value |
|---|---|
| `docs.conventions` | `${REPO}/AGENTS.md` (glossary condensed in `docs/ai/GLOSSARY.md`) |
| `docs.issueTracker` | `bdi-core/docs/agents/issue-tracker.md` |
| `docs.operatingManual` | the project's AfkBuild operating runbook under `docs/agents/` |

---

## 11. `container`

| Slot | Value |
|---|---|
| `container.image` | `docker/afkbuild` — JDK 25, Chromium, **no Maven** (the module wrapper fetches its own) |
| `container.dockerSocket` | **not mounted**, so DevServices cannot come up and neither DB/integration tests nor browser e2e run there |
| `container.entrypoint` | `entrypoint.sh` passes the workflow args as a **string**, so a multi-word `build=` override only survives in the object form |
| `container.pluginCache` | the mattpocock plugin cache is not in the image: mount the host's `~/.claude/plugins` read-only at the container user's `$HOME` (see `docker/afkbuild/run.sh`) |
| `container.gitIdentity` | `run.sh` forwards the host user's git identity; `entrypoint.sh` applies it |

---

## 12. Verification bindings

The checks in `verification-checks.md` are mostly generic, but some pin a string
this profile supplies. Those rows are marked **profile-dependent** there, and
this is where their values come from. A port answers this table and the rows
follow.

| Row | Binds | Value for this profile |
|---|---|---|
| P1–P9 args | `tracker.keyForm` | keys spelled `COMP-<n>`; ranges supported, cap 20 |
| S1 | `vcs.retiredBranchForms` | `feat/t<N>` |
| S4 | `project.repoDefault` | exactly 1 `/Users/` match — the `cfg.repo` fallback |
| S14 | `worktreePrep` jar artefact | `quarkus-run.jar` |
| S15 | `worktreePrep` types hook | `generate:api` |
| S17 | `worktreePrep` retired trigger | `touched frontend`, `frontend sources` |
| S20 | `build.evidenceFields` | `required: ['green', 'surefireTotal', 'failsafeTotal', 'frontendTotal', 'testAutomationChecks', 'browserSuites', 'buildLine']` |
| S65/S66/S67 | `build.secondaryChecks` | two items — `frontend` (`npm run test` from `${FE_MODULE}/src/main/webui`, total `frontendTotal`) and `test-automation` (`npx tsc --noEmit` + `npx eslint`, from `test-automation`, total `testAutomationChecks`) |
| S68 | `build.secondaryChecks` frontend sentinel | `-1 means the frontend checks were SKIPPED` |
| S78 | `build.secondaryChecks` test-automation sentinel | `-1 means the test-automation checks were SKIPPED` |
| S85/S86 | `build.evidenceFields` sources | `target/surefire-reports` and `target/failsafe-reports` — the two same-shaped tiers named by path |
| S79 | `build.evidenceFields` drop detection | `testAutomationChecks` is one of `GATE_MEASUREMENTS` |
| S80 | `build.secondaryChecks` test-automation command | `npx tsc --noEmit` |
| S81 | `worktreePrep` §6.3 test-automation deps | `npm ci --ignore-scripts` |
| S82/S83 | `build.readOnlyScopes` | one path — `test-automation/`, its authoring rules on all three authoring prompts (implement, red-gate fix, rework) |
| S84 | `build.readOnlyScopes` blocked-ticket rule | `never make an equivalent change elsewhere` |
| S90 | `skills.codeNavigation` | the probe agent is present, labelled `lsp-probe` |
| S91 | `skills.codeNavigationProbe` — the **skill path** only | `${REPO}/.claude/skills/code-navigation/SKILL.md`; the heading itself is derived by the row from the script's `PROBE_SECTION` constant, so no copy of it is pinned here |
| S92 | `skills.codeNavigationLanguages` | the verdict line enumerates `java` and `typescript` |
| S21/S22 | `browser.present` = yes | the derived `browserRan` / `browserPartial` constants exist |
| S25 | `build.evidenceFields` sentinel | `-1 means integration tests were SKIPPED` |
| S31/S32 | `build.command` / `build.cleanCommand` | `./mvnw ` |
| S33 | `build.scopeInvariant` | `never a repository-root reactor` |
| S34 | `build.runFrom` | the gate prompt names `${intWorktree}/${MODULE}` beside `${BUILD_CLEAN}` |
| S35 | `build.aggregatorSpellings` | `-pl `, `-am `, `bdi-aggregator`, `-f ../`, `-f pom.xml`, `-f ${REPO}/pom.xml` |
| S36 | `worktreePrep` jar command | `cd ${FE_MODULE} && ./mvnw` |
| S41 | `concurrency.reuseRule` | `TESTCONTAINERS_REUSE_ENABLE=false` |
| S42 | `concurrency.teardownRule` | `kill the JVM, never the published port` |
| S43 | `concurrency.teardownRule` ban | `lsof -ti`, `lsof -t -i`, `lsof -i tcp` |
| S44 | `concurrency.reclaimIsHuman` | `docker rm`, `docker kill` |
| S74 | `concurrency.stallRetries` | `8` — about 2.5 h of tolerated freeze on this host |

Every other row asserts over the workflow's own machinery and carries across a
port unchanged.
