---
# CNCL-BDI's own Profile (AFK-32) — the asr-service module, building over the
# maven Template. Everything here is what Maven cannot know: where the repository
# is, which module is the build and which is the frontend, what the tracker is
# called, and the paragraphs that name this project's own container policy, its
# fenced scope and its verify contract script.
#
# This file is the SECOND consumer, and that is its point. A format proved against
# one project proves only that the format can describe that project; the split
# between "what the build system makes true" and "what this repository answers"
# is only real when two repositories with different build systems sit on the same
# harness and each renders its own run unchanged.
extends: maven-template
repo: /Users/hartmut/workspaces/BDI/CNCL-BDI
module: asr-service
frontendModule: asr-participant-portal
main: main
verify.docs.cmd: ./testing-support/verify docs
verify.docs.duration: ~28 s quiet (measured 2026-08-30 running `testing-support/verify docs` on a warm target/, COMP-861)
verify.docs.minutes: 0.6
verify.docs.proves: the repository's document guards only — org.bdinetwork.asr.docs.*Test, 57 tests: the internal doc-link check, which reads `git ls-files` and so spans BOTH modules by construction rather than being scoped to one, plus the unit tests of the scanner it does that with. Surefire only, one Maven invocation, `test` and not `verify`: no failsafe tier, no Docker, no DevServices, no packaging, so NO production code is started or exercised and nothing this rung reports says anything about behaviour
# AFK-242: which of the five ladder-promise slots (GATE_STEP_NAMES) this rung's
# own `proves` line above says it runs, in run order — read by the gate prompt's
# per-step-rows request, so it must never claim more than `proves` does. Still
# surefire, still the `unit` slot, even though what it runs is doc guards.
verify.docs.steps:
  - unit
verify.focused.cmd: ./testing-support/verify focused {sel}
verify.focused.duration: ~30 s (contract estimate — AFK-139 quiet-measured fast/standard/full only, not focused)
verify.focused.minutes: 0.5
verify.focused.proves: the named classes only — NOTHING else in this module is verified by this rung
verify.focused.steps:
  - unit
verify.fast.cmd: ./testing-support/verify fast
verify.fast.duration: ~1.5 min quiet, up to ~2 min contended (quiet-measured 01:26 as `./mvnw -B -DskipITs=true test`, AFK-139)
verify.fast.minutes: 2.1
verify.fast.proves: every non-database unit test; NO database, NO browser
verify.fast.steps:
  - unit
verify.standard.cmd: ./testing-support/verify standard
verify.standard.duration: ~6.5 min quiet, up to ~8.5 min contended (quiet-measured 06:24 as `./mvnw -B -Pci-skip-browser-e2e verify`, AFK-139)
verify.standard.minutes: 8.4
verify.standard.proves: unit + database integration; NO browser e2e
verify.standard.steps:
  - unit
  - integration
verify.full.cmd: ./testing-support/verify full
verify.full.duration: ~9 min quiet, up to ~12 min contended (quiet-measured 09:05 as `./mvnw -B clean verify`, AFK-139)
verify.full.minutes: 12
verify.full.proves: everything, including browser e2e and the packaging checks
# No `frontend` here: that slot is asr-participant-portal's own vitest tier, a different
# module with its own rung table below — this module's `full` does not run it.
verify.full.steps:
  - unit
  - integration
  - checks
  - browser

# COMP-861: the frontend module's own rung table. asr-participant-portal costs a fraction of
# what asr-service costs to verify, and WAIT_POLICY derives its budget from these
# numbers — so a run launched with `module=asr-participant-portal` against the backend's
# table waits six times too long for every rung and quotes the agent durations its
# own build will not take. Selected by MODULE, so it is dormant on an ordinary
# backend run and reached only when an operator names the frontend.
#
# There is no `docs` rung here: the table was measured (COMP-861, 2026-08-28)
# before AFK-232 added one, and inventing a duration nobody measured is the exact
# fault these rows exist to prevent. A docs run against this module therefore
# degrades to `full` by the harness's own `|| VERIFY.full` rule — wider than
# asked for, never narrower.
verifyByModule.asr-participant-portal.focused.cmd: ./testing-support/verify focused {sel}
verifyByModule.asr-participant-portal.focused.duration: ~5 s quiet (measured 2026-08-28 at 00:02 running `testing-support/verify focused CountryTag` on a warm node_modules, COMP-861)
verifyByModule.asr-participant-portal.focused.minutes: 0.2
verifyByModule.asr-participant-portal.focused.proves: the named vitest specs only — NO eslint, NO vue-tsc, NO Java, NO browser e2e, and nothing else in this module
verifyByModule.asr-participant-portal.focused.steps:
  - frontend
verifyByModule.asr-participant-portal.fast.cmd: ./testing-support/verify fast
verifyByModule.asr-participant-portal.fast.duration: ~15 s quiet, allow ~30 s contended (measured 2026-08-28 at 00:15 on a warm node_modules, COMP-861)
verifyByModule.asr-participant-portal.fast.minutes: 0.5
verifyByModule.asr-participant-portal.fast.proves: eslint, vue-tsc -b and the vitest unit specs; NO production vite build, NO Java, NO browser e2e
verifyByModule.asr-participant-portal.fast.steps:
  - frontend
  - checks
verifyByModule.asr-participant-portal.standard.cmd: ./testing-support/verify standard
verifyByModule.asr-participant-portal.standard.duration: ~40 s quiet, allow ~1.5 min contended (measured 2026-08-28 at 00:37 on a warm node_modules and a warm ~/.m2, COMP-861)
verifyByModule.asr-participant-portal.standard.minutes: 1.5
verifyByModule.asr-participant-portal.standard.proves: everything fast proves, plus the production vite build, this module's Java surefire tests and spotless:check; NO Quinoa packaging, NO failsafe ITs, NO browser e2e
verifyByModule.asr-participant-portal.standard.steps:
  - frontend
  - checks
  - unit
verifyByModule.asr-participant-portal.full.cmd: ./testing-support/verify full
verifyByModule.asr-participant-portal.full.duration: ~1 min quiet, allow ~3 min cold or contended (measured 2026-08-28 at 01:09 on a warm node_modules and a warm ~/.m2, COMP-861)
verifyByModule.asr-participant-portal.full.minutes: 3
verifyByModule.asr-participant-portal.full.proves: everything, including the Quinoa-packaged jar and the failsafe ITs
verifyByModule.asr-participant-portal.full.steps:
  - frontend
  - checks
  - unit
  - integration

# COMP-1351: the admin portal's own rung table. COMP-951 split asr-admin-portal out of
# the frontend with the same npm scripts and Quinoa wiring but no testing-support/verify,
# so a `module=asr-admin-portal` run fell back to asr-service's table and gated a Vue
# diff on the backend. Same script, same rung names, measured on this module.
verifyByModule.asr-admin-portal.focused.cmd: ./testing-support/verify focused {sel}
verifyByModule.asr-admin-portal.focused.duration: ~5 s quiet (measured 2026-09-30 at 16:30 running `testing-support/verify focused DecisionPanel` on a warm node_modules, COMP-1351)
verifyByModule.asr-admin-portal.focused.minutes: 0.2
verifyByModule.asr-admin-portal.focused.proves: the named vitest specs only — NO eslint, NO vue-tsc, NO Java, NO browser e2e, and nothing else in this module
verifyByModule.asr-admin-portal.focused.steps:
  - frontend
verifyByModule.asr-admin-portal.fast.cmd: ./testing-support/verify fast
verifyByModule.asr-admin-portal.fast.duration: ~16 s quiet, allow ~30 s contended (measured 2026-09-30 at 16:30 on a warm node_modules, COMP-1351)
verifyByModule.asr-admin-portal.fast.minutes: 0.5
verifyByModule.asr-admin-portal.fast.proves: eslint, vue-tsc -b and the vitest unit specs; NO production vite build, NO Java, NO browser e2e
verifyByModule.asr-admin-portal.fast.steps:
  - frontend
  - checks
verifyByModule.asr-admin-portal.standard.cmd: ./testing-support/verify standard
verifyByModule.asr-admin-portal.standard.duration: ~35 s quiet, allow ~1.5 min contended (measured 2026-09-30 at 16:31 on a warm node_modules and a warm ~/.m2, COMP-1351)
verifyByModule.asr-admin-portal.standard.minutes: 1.5
verifyByModule.asr-admin-portal.standard.proves: everything fast proves, plus the production vite build, this module's Java surefire tests and spotless:check; NO Quinoa packaging, NO failsafe ITs, NO browser e2e
verifyByModule.asr-admin-portal.standard.steps:
  - frontend
  - checks
  - unit
verifyByModule.asr-admin-portal.full.cmd: ./testing-support/verify full
verifyByModule.asr-admin-portal.full.duration: ~70 s quiet, allow ~3 min cold or contended (measured 2026-09-30 at 16:32 on a warm node_modules and a warm ~/.m2, COMP-1351)
verifyByModule.asr-admin-portal.full.minutes: 3
verifyByModule.asr-admin-portal.full.proves: everything, including the Quinoa-packaged jar and the failsafe ITs
verifyByModule.asr-admin-portal.full.steps:
  - frontend
  - checks
  - unit
  - integration

# AFK-237: asr-service's rungs all run Maven, so surefire is the reading that
# always exists there. asr-participant-portal's start with vitest — and on wf_efc34c2f-a65 a
# frontend-only ticket was declared "unmeasured" over a surefire total for a diff
# with no Java in it, while its 1369 passing / 4 failing vitest specs sat unread.
mandatoryTier: unit
mandatoryTierByModule.asr-participant-portal: frontend
mandatoryTierByModule.asr-admin-portal: frontend

verifyScriptPath: testing-support/verify
fallbackVerify: ./mvnw -B -Prelease clean verify
trackerCli: acli-comp
# Without this the harness names no tracker skill at all, so no agent is pointed
# at the one document describing this CLI's traps: link-create echoes Blocks
# inverted, Markdown in a description is stored as literal characters, and
# `view --json` returns five fields so any other field reads null as if unset.
trackerSkill: atlassian-cli
trackerProject: COMP
trackerSite: topsectorlogistiek.atlassian.net
statusClaim: Doing
statusDone: Done
# AFK-321: this board's own item-type names, observed against the live project
# rather than assumed. COMP is Dutch, so the harness default ['Task','Sub-task']
# classifies Subtask only by hyphen-folding and misses Taak entirely — which is
# most of the board, and why close-out stranded Taak items with a fabricated
# item-type reason (AFK-319). No confirmed read-only Dutch type name is
# documented for this board, so readOnlyItemTypes stays none: that falls back to
# DEFAULT_READ_ONLY_ITEM_TYPES rather than inventing an unverified name.
transitionableItemTypes:
  - Taak
  - Subtask
readOnlyItemTypes: none
tierShort.unit: surefire
tierShort.integration: failsafe
tierShort.frontend: frontend
tierShort.checks: test-automation
tierShort.browser: browser suites
standardSkill: java-coding-standard
navSkill: code-navigation
navLanguages:
  - java
  - typescript
buildSlots: 2
selfCheckMarkers:
  - ./testing-support/verify
  - acli-comp
  - asr-service
gateFixRounds: 3
# AFK-412: Enforcer fix rounds, a budget of their own; without this slot it is gateFixRounds.
enforcerFixRounds: 3
noProgressPasses: 2
ticketsPerPass: 1
ticketAttempts: 4
implementCloseRung: standard
# AFK-354: this repository's compliance Enforcers (afkbuild GLOSSARY: Enforcer).
# Each command runs from the worktree root with AFKBUILD_TICKET, AFKBUILD_BASE and
# AFKBUILD_TRACKER_CLI set; exit 0 clean, non-zero red. Test matrix:
# scripts/afkbuild-enforcers/test-enforcers.sh. Write-time rules (bare ticket tags,
# a WHY body, AI attribution) live in .githooks instead: AfkBuild measures on the
# integration branch, where a merged commit can no longer be reworded.
compliance.red-then-green: ./scripts/afkbuild-enforcers/red-then-green.sh
compliance.forbidden-constructs: ./scripts/afkbuild-enforcers/forbidden-constructs.sh
compliance.protected-files: ./scripts/afkbuild-enforcers/protected-files.sh
# Measured 2026-11-08: 0.9-1.2 s per run against live Jira; 30 s leaves room for a slow tracker.
# Measured 2026-11-09 on 60 merged tickets: forbidden-constructs 0.2-1.0 s, protected-files
# 0.1-0.5 s (it reads Jira only when a ticket adds a *BrowserE2EIT).
complianceTimeoutSeconds: 30
# AFK-398: a successful ticket labelled `bug` goes to In Review, assigned to its
# reporter, who retests it, instead of Done.
retest.label: bug
retest.status: In Review
retest.assignee: reporter
# AFK-348: no ledger threshold or owner is declared yet; the harness never invents
# one. Entries accumulate at the default path and the report says nothing fires.
complianceLedgerPath: none
complianceLedger: none
# The three tiers Maven itself cannot describe: this project HAS a frontend
# module and a test-automation module, so it overrides those leaves and
# inherits the surefire and failsafe ones unchanged.
text.tierDescriptions.frontend: the vitest summary passing count ("Tests <n> passed") from the frontend secondary check; -1 means the frontend checks were SKIPPED
text.tierDescriptions.checks: how many of the two test-automation checks (tsc --noEmit, eslint) passed, so 2 is clean; -1 means the test-automation checks were SKIPPED
text.tierDescriptions.browser: how many *BrowserE2EIT classes reported results; 0 when the browser suite did not run
---

## worktreePrep
WORKTREE PREPARATION — a step you run, never a red you discover.
An isolated worktree is a clean checkout: no build output, and none of the
git-ignored generated files this repository needs. Items 2 and 3 below are
PRECONDITIONS you run, not flakes — a build failing on one fails identically on a
retry, so they are excluded from the re-run-once rule and there is nothing to
re-run. Item 1 is no longer one of them: the verify script now handles it, and
that item is kept only so you can read its two reds correctly.

1. The packaged frontend jar — ALREADY AUTOMATED. DO NOT RUN THIS BY HAND.
   The *BrowserE2EIT classes boot the PACKAGED {FE_MODULE} BFF from
   <worktree>/{FE_MODULE}/target/quarkus-app/quarkus-run.jar. Packaging is
   per-worktree; a jar in some other checkout does not count. But since COMP-622
   the `full` rung of {MODULE}/{slot.verifyScriptPath} packages it itself, as a
   preflight, and `full` is the only rung that runs browser e2e at all. So there
   is nothing here for you to prepare: run the rung you were asked for and the
   preflight fires on its own.
   This item survives to tell you what the two possible reds MEAN, because they
   are opposites and the wrong reading cost a run on 2026-09-18:

   a) "IllegalStateException: Packaged {FE_MODULE} BFF not found at ...", with
      every other test green, is NOT a missing precondition and NOT the known
      non-defect it resembles. The preflight cannot have run, so THIS ROUND DID
      NOT GO THROUGH {slot.verifyScriptPath} — someone ran a hand-rolled Maven
      command instead. Check before you attribute it: the wrapper prints
      `verify: rung=full` as the FIRST line of its log, and
      `verify: packaging the {FE_MODULE} BFF jar (missing or stale)` when the
      preflight fires. A log whose first line is `[INFO] Scanning for projects...`
      is raw Maven. Report the runner, re-run through the wrapper, and do not
      file this against the ticket's diff.

   b) "error: packaging the {FE_MODULE} BFF jar failed — browser e2e cannot run
      without it" IS A REAL RED. The preflight ran and the frontend build under
      it genuinely failed — a vue-tsc type error, a failing vitest spec, a broken
      npm install. Diagnose THAT failure, which is printed directly above the
      line. Re-running the build without the wrapper is not a workaround: it
      converts this honest red into red (a) and hides the actual cause. That is
      exactly what happened on 2026-09-18, and the run reported a non-defect over
      a real frontend break.

2. The frontend toolchain and the generated API types.
   TRIGGER: you are about to run a frontend check in this worktree and it has no
     build output yet.
   SYMPTOM if skipped: node_modules and src/data/api-types.gen.d.ts are both
     git-ignored, and without them vue-tsc reports errors that read like genuine
     type bugs. That is the expensive one: it invites you to "fix" code that is
     correct. It has bitten three times.
   COMMAND, from {FE_MODULE}/src/main/webui:
       npm ci && npm run generate:api
   package.json already runs generate:api from prebuild and pretest, so a hooked
   script self-heals; this is for the unhooked paths.

3. The test-automation dependencies.
   TRIGGER: you are about to run a test-automation check in this worktree and it
     has no build output yet.
   SYMPTOM if skipped: test-automation/node_modules is git-ignored and therefore
     absent in every fresh worktree, so tsc --noEmit cannot resolve
     @playwright/test and emits errors across every spec and page-driver file at
     once. Same expensive shape as item 2: a wall of type errors reads as genuine
     breakage rather than as a missing install.
   COMMAND, from test-automation at the worktree root:
       npm ci --ignore-scripts
   --ignore-scripts is the point of this item, not a detail. That module's
   postinstall is "playwright install chromium", so a plain npm ci makes the gate
   download a browser into a user-level cache shared with every other checkout on
   this host. The checks here are tsc and eslint; neither launches a browser.

4. Prepare first, then verify — never both at once in one module.
   TRIGGER: you are about to start a verify rung, or you already have one running
     detached, in a module with a webui.
   RULE: run items 2 and 3 to completion BEFORE you start the verify. While a
     detached verify runs in a module, run no `npm ci` and no `npm install` in it,
     and start no second vitest run there (no `npm run test`, no `npx vitest`).
     Wait for the verify's verdict first; checks you want in parallel belong in a
     different module.
   SYMPTOM if broken: `npm ci` deletes node_modules under the running vitest. The
     unit step fails with `exit=1` and no FAIL summary, the next npm step fails
     with `command not found` (`exit=127`), and neither says anything about the
     ticket's diff. Worse, vitest's fork workers outlive their crashed main as
     orphans under PID 1 and spin at full CPU until killed, starving every later
     check on this host. Before re-running, list them with
     `ps -o pid,ppid,%cpu,command -A | grep 'node (vitest'` and kill only those
     whose PPID is 1 — another checkout's live run looks the same otherwise.

## trackerLore
{TRANSITION_RULE_TEXT}
A key stripped to its bare number hits the frozen GitHub issue of that number
instead. GitHub Issues are frozen and off-limits here — never gh, never a bare #N.

## conventions
PROJECT CONVENTIONS
- Follow {REPO}/AGENTS.md: naming follows the project glossary (condensed in
  bdi-core/docs/arc42/12-glossary/GLOSSARY.md), conventional-commit style, and commit messages explain WHY.
  Never add a Co-Authored-By trailer or a "Generated with" footer.
- The stack is Quarkus on Java 25, Maven via ./mvnw.
- bdi-core/portal-shared/openapi/openapi.json is HAND-SPLICED, never
  regenerated wholesale. Add or edit only the lines your change needs. The
  contract test compares PARSED TREES (MAPPER.readTree), so formatting,
  key order and whitespace are invisible to it — which means a regeneration
  proves nothing the splice does not, and costs a merge conflict across the
  whole document for two lines of meaning.
- Nobody can answer a question while this runs. Never stall waiting for a
  confirmation that cannot arrive: make the call, and report what you assumed.

## verificationLadder
VERIFICATION LADDER — module-scoped, and environment-aware.

SCOPE. Every rung runs from {MODULE} inside YOUR OWN worktree and targets exactly
that one module: never a repository-root reactor. This is not pedantry. A root
aggregator pom does exist here, and it is a real reactor that also drives a
yarn/keycloakify build and a container image as plugin executions — so a build one
directory up does not merely run more tests, it reaches for other toolchains and
fails on work nobody asked for. Two different hazards; this project has the second.

    focused <selection>: cd <your-worktree>/{MODULE} && {verifyCmd focused <selection>}
                          ({verify.focused.duration}) proves: {verify.focused.proves}
    fast:                 cd <your-worktree>/{MODULE} && {verifyCmd fast}
                          ({verify.fast.duration}) proves: {verify.fast.proves}
    standard:             cd <your-worktree>/{MODULE} && {verifyCmd standard}
                          ({verify.standard.duration}) proves: {verify.standard.proves}
    full:                 cd <your-worktree>/{MODULE} && {verifyCmd full}
                          ({verify.full.duration}) proves: {verify.full.proves}

docs is NOT a rung you choose, so it has no row above. The harness PINS a round to
it when every live ticket's measured diff is documents-only (AFK-232) and names its
command in the gate prompt itself. It is deliberately absent from the table because
this table is per-MODULE and the docs rung is not: it spans the whole repository by
construction, and a module whose own rung table omits it would be shown the wrong
numbers under a docs label.

NO TICKET CLOSES ON ANYTHING BUT A full GREEN. The cheap rungs exist to accelerate
a loop, never to stand in for the close. If you run anything below full, your
result's tier MUST name the rung you actually ran — never the rung you were asked
for — so a scoped green is never laundered into an unscoped one.

Module-scoped does not mean clean-safe: a frontend clean that fails before package
deletes the jar the browser e2e suite boots from, which is a false red in the next
run. Prepare, do not clean, per the worktree-preparation block.

ENVIRONMENT. fast needs no Docker. standard and full need it — DevServices brings
up Postgres and Keycloak, and both the database-tagged tests
(@Tag("requires-database")) and the integration tests depend on it.
{?container}
{= absent}  This run passed no container declaration, so PROBE: a working "docker info" against a reachable daemon means the need is met.
{= true}  This run declared container=true: Docker is NOT available here. The need is unmet.
{= false}  This run declared container=false: Docker IS available. The need is met.
{?}
  Need met   -> run the rung you were asked for, with no skip flag. Skipping here
                silently masks coverage.
  Need unmet -> you cannot legitimately reach standard or full: run fast instead
                and report tier=fast honestly. A green from such a run is a
                SCOPED green, never a full verification, and you must state in
                your result exactly which tests were skipped.

FALLBACK — the script does not exist yet. {?fallback}{= overridden}Not applicable this run — build= / buildclean= overrode every rung above with one literal command, so there is no script left to go missing.{= script}Every command above assumes
{MODULE}/{slot.verifyScriptPath} exists (its own header states the rung contract, COMP-622).
Until it lands: cd <your-worktree>/{MODULE} && test -x {slot.verifyScriptPath} ||
echo ABSENT. If it prints ABSENT, run {slot.fallbackVerify} instead of whichever
rung above you were asked for. Never fold this fallback into a rung's own command
string: it is a run-time substitution, not a fifth rung.

THE FALLBACK IS ONLY REACHED WHEN THE SCRIPT IS ABSENT. It is not a way to re-run
a rung the script refused, and it is not a quicker equivalent of one. The script
does work no raw build command does — it installs the Keycloak login theme jar and
it packages the {FE_MODULE} BFF — so substituting the raw command when the script
EXISTS silently drops both, and the browser tier then fails at startup in a way
that reads like the known non-defect described under worktreePrep. Verified on
2026-09-18: that substitution is how a real frontend build failure got reported as
an environmental non-defect.

And because of that, this fallback does NOT cover everything in a fresh worktree:
it has no BFF preflight, so its browser tier fails at boot rather than running.
Report tier=full only if the browser suite actually reported results; if it did
not, say so in your result and report the browser tier as unmeasured rather than
folding a startup failure into a coverage claim.{= none}Not applicable to this profile — every rung above is a literal command, never a script that could go missing.{?}

## browserPolicy
BROWSER POLICY — probe, run or skip, and never a silent skip.
The browser suite (Playwright + Chromium, Failsafe-bound, classes named
*BrowserE2EIT) is the ONLY thing that exercises what the real stack alone can
prove: a real token, a real IdP redirect (OIDC/PKCE login, eHerkenning step-up),
or a real row persisted and read back through the real endpoint. It is NOT where a
screen's rendering or "the click called the right endpoint" is proven — that is
tier 2, vitest against the mock seam with no backend running. An ordinary build
never drives a browser, so a ticket about that narrow behaviour can pass the
ordinary gate while the behaviour itself is broken.

A browser run needs BOTH: a launchable browser (Chromium), and a runnable stack
the suite can log in against (the DevServices Keycloak + Postgres, which need
Docker).
{?container}
{= absent}  No container declaration was passed, so PROBE for both.
{= true}  This run declared container=true. The in-container variant mounts no Docker socket, so DevServices cannot come up and the browser suite STRUCTURALLY cannot run here. That is an architectural limit, not a flake: report it as a skip, honestly, and do not paper over it.
{= false}  This run declared container=false: both requirements are expected present.
{?}
  All present -> run the suite as part of verification and report how many
                 *BrowserE2EIT classes actually reported results.
  Any absent  -> the suite reports nothing, browserSuites is 0, and you state
                 plainly that browser e2e was SKIPPED. Never report a
                 browser-unverified result as fully green.

COUNT TESTS PER SUITE XML. NEVER COUNT SUITE FILES.
A tier that was zeroed keeps every one of its TEST-*.xml files, so
`ls target/failsafe-reports/*BrowserE2EIT*.xml | wc -l` still says 18 and looks
perfect. Assert at least one test in each:

    for f in target/failsafe-reports/*BrowserE2EIT*.xml; do
      grep -o 'tests="[0-9]*"' "$f" | head -1
    done

Any `tests="0"` is a SILENTLY SKIPPED suite. Count only suites with tests >= 1
into browserSuites, and name every zeroed one in browserFailures.

Why this rule exists (wf_0d2725e3-2db, 2026-08-12): three Keycloak DevServices
boot timeouts made Quarkus disable the ENTIRE browser tier. Every other suite
printed `Tests run: 0, Failures: 0, Errors: 0, Skipped: 0` at [INFO] level — not
counted as skipped, so no skip count anywhere reveals it — while the middle of
the log still read green. This is the mirror of the -1 fault: a green that was
never measured. Two further traps from that run:
  - The root error appears only on the FIRST class per @TestProfile, because
    Quarkus disables that profile's followers once it boot-fails. 3 errors masked
    15 suites. NEVER size the damage from the error count.
  - Do not accept a narrative explanation for a `Tests run: 0` hit. One was
    explained away as "the surefire summary — this module runs everything under
    failsafe", which was false. Demand the log path. If `target/` is already
    gone the explanation is unfalsifiable: report it as unverified, not answered.

Script the sum; do not add the numbers in your head. Doing that by hand has
already produced a wrong total once.

## nonDefectReds
NON_DEFECT_REDS — known environmental reds, re-run ONCE.
Some red signatures here are environmental rather than code, and a gate with
nothing telling it so can spend every round of fix agents chasing one. On a match,
re-run the SAME command once. Report red only if the second run fails the same
way, and name the matched signature in failures when it recurs. Re-running cannot
mask a regression: a deterministic failure fails both attempts.

- An ArchUnit discovery error as the ONLY error, with no test failure anywhere —
  an orphan *.dumpstream a killed run left in the failsafe reports.
- A bind exception on a fixed port.
- A *BrowserE2EIT class failing at STARTUP with a bind exception — the harness
  reserves its two pre-startup ports by opening a socket on 0, reading the
  OS-assigned port back and closing it, because Quarkus needs both values as
  config before startup. Quarkus/DevServices performs the eventual bind, so that
  reserve-then-bind window cannot be closed here. A fresh boot resolves it.
- A corrupted-channel or forked-VM message in the failsafe summary.
- "zip file is empty" (or a sibling signature — "error in opening zip file",
  "invalid LOC header", a JarException reading a dependency jar) resolving a
  dependency out of ~/.m2/repository. AFK-10: this is concurrent-run cache
  poisoning — two AfkBuild runs sharing one local repository, one of them
  killed mid-download, leaves a TRUNCATED (zero-length) jar behind for every
  other run to trip over. This, like every signature on this list, is an
  ENVIRONMENT-tagged fault attributed to NO ticket: it is not evidence against
  any ticket's code, so the attribution entry you report for it carries NO key
  at all — omit the field. That field is built to carry a fault naming no
  ticket for precisely this case. REPAIR BEFORE YOU RE-RUN, not after: find the zero-length file
  under ~/.m2/repository (a real jar is never 0 bytes) and delete it, then let the build re-resolve
  that dependency, and only THEN re-run the same command once. Deleting after the retry
  has already failed the same way again wastes the one re-run this rule grants you.

The worktree-preparation items are preconditions and are NEVER on this list.

NOT ON THIS LIST, however much it resembles an entry: "Packaged {FE_MODULE} BFF
not found at .../quarkus-app/quarkus-run.jar" with every other test green. It is
not environmental and re-running it changes nothing. It means the round did not
go through {slot.verifyScriptPath}, whose `full` rung packages that jar as a
preflight — see worktreePrep item 1, which tells the two reds behind this symptom
apart. Match it against a log line, not against a remembered signature: the
wrapper's log begins `verify: rung=full`, and raw Maven's begins
`[INFO] Scanning for projects...`.

## dockerPolicy
DOCKER POLICY — the daemon is shared by every building agent.
- Export TESTCONTAINERS_REUSE_ENABLE=false for every build command. The host-global
  testcontainers config here enables reuse, and Ryuk deliberately never reaps a
  reusable container. The reuse hash is keyed on the DevService config INCLUDING
  the working directory, and this workflow mints a working directory per agent —
  so with reuse on, every worktree mints its own never-reaped Postgres and they
  snowball across runs. Worktree-per-agent and container reuse are incompatible by
  construction.
- To stop a build: kill the JVM, never the published port. Kill the pid you
  recorded; Ryuk reaps the containers behind it. Without a recorded pid, find
  yours with ps -eo pid,args | grep java | grep -F "<your worktree path>" and
  kill that pid.
  Never kill by pattern (pkill -f, killall): it matches every JVM on the machine,
  including the user's own quarkus:dev session and peer builds. The
  listener on a container's published port is the Docker backend proxy, not the
  application, so killing whatever holds that port bounces the whole daemon: it
  takes down unrelated stacks and strands orphans you are not permitted to clean up.
- Sweeping leftover containers is a HUMAN step, recorded in the project's AfkBuild
  operating runbook under bdi-core/docs/agents/. Do not attempt it. The permission layer
  denies it to agents, so an attempt stalls you rather than freeing anything.

## secondaryChecks
SECONDARY_CHECKS — scopes the primary build does not reach.
Every rung of this ladder is {MODULE}-scoped. Any agent in this run may edit any file in the
worktree, so the scopes this run CAN change are all of them — and a scope the gate
does not check is a blind spot shaped exactly like that scope, invisible in the
gate's own output because every number it reports is true and none of them is
about the code it did not check. Run these IN ADDITION to the primary build, on
the same integrated tree, in the same round.

1. frontend
   Command:   npm run test
              (package.json defines it as: npm run lint && vitest run, and pretest
              runs generate:api first, so the API types refresh as part of it)
   Runs from: <worktree>/{FE_MODULE}/src/main/webui
   Total:     the vitest summary passing count ("Tests  <n> passed") -> frontendTotal
   Note:      the worktree preparation packages the BFF jar with -DskipTests
              precisely so it stays fast, so lint and vitest are NOT reached there
              either. This is the only place they run.
   If you cannot run it at all, report frontendTotal as -1 and say so.

2. test-automation
   Command:   npx tsc --noEmit
              then: npx eslint . --ext .ts,.tsx,.js
              NEVER pass --fix. That module's own lint script carries it, and a
              gate that edits the tree it is measuring is not a measurement.
              Run npm ci first if the dependencies are not installed.
   Runs from: <worktree>/test-automation
   Total:     how many of those two checks passed -> testAutomationChecks, so 2 is
              clean. Count upward like this even though they report errors: every
              other measurement is higher-is-better, and the re-gate merge reads a
              lower number as a degradation.
   Note:      this scope holds the Playwright journeys and their page drivers. Do
              NOT run the Playwright suite itself — it needs a live stack this
              worktree does not have, and it runs nightly or by hand. What this
              item buys is that the scope compiles and lints, which is the part a
              run can break silently.
   If you cannot run it at all, report testAutomationChecks as -1 and say so.

For EACH numbered item above, report each check's own pass/fail in
secondaryCheckResults — the command you ran, and whether that one passed. The totals
are counts, and a count cannot say which check failed: a report holding only the
count either says it does not know, or guesses. Neither is a measurement you took.

"We did not check that scope" is a measurement you STATE, never a field you leave
blank.

## implTiers
WHICH TIER A NEW TEST GOES IN — pick it by SURFACE, meaning what has to be running
for the assertion to mean anything, never by what feels thorough.
- Frontend behaviour goes in tier 2: vitest against the mock seam at
  {FE_MODULE}/src/main/webui/src/data/mock/, with no backend running. What a
  screen renders, which endpoint a click calls, how a list partitions — all tier 2.
- DO NOT CREATE A NEW *BrowserE2EIT FOR FRONTEND BEHAVIOUR. A new browser suite is
  admitted only when it names something ONLY THE REAL STACK CAN SHOW: a real token,
  a real IdP redirect, a real row persisted and read back through the real
  endpoint. The test is simple — if the assertion survives with the backend
  stubbed, it is tier 2 and does not belong there.
- Editing an existing *BrowserE2EIT is fine. The 18 that exist today were written
  under a superseded strategy; they are not precedent, and a repository hook will
  ask you to justify a new one out loud.

## readonlyScopes
A SCOPE YOU AUTHOR IN UNDER ITS OWN RULES — someone else designs this code.

The path below sits in your worktree looking exactly like every other path, and
every incentive on this prompt points at making your ticket pass. You may change
it, but only as the rules below allow: its design belongs to the project's test
engineer, and every change you make there is one she reads after the fact
(TDR-CORE-0073).

    test-automation/          the tier-3 Playwright suite; design: the test engineer

YOU MAY: read any file under it; run its checks — npx tsc --noEmit and
npx eslint . --ext .ts,.tsx,.js — and its dependency install. The green gate
compiles and lints this scope every round precisely so this run cannot break it
silently. Fix the drift your ticket's product change causes there — a locator, a
testid, navigation, a route, an expected value the ticket itself states — and
extend an existing test with a variation or a new path of a journey it already
covers.

YOU MAY NOT, anywhere under it: delete, skip or .fixme a test; weaken an assertion
(an exact match turned into contains, a dropped check); loosen a timeout or a
retry; edit a test to match behaviour your ticket does not state. Each one turns
red into green without the behaviour being right. And do not write a BRAND-NEW
test — a journey no existing spec covers — unless the ticket hands you the test
engineer's sketch of it.

EVERY CHANGE THERE GOES ON ITS OWN BRANCH, AND YOU MERGE IT BACK. At your first
edit under test-automation/, cut a test branch from your ticket branch, with the
SAME ticket key:
    git switch -c test/<KEY>-<slug> <your ticket branch>
That branch holds test-automation/ changes only. A product change on it, or a
test-automation/ change committed straight to your ticket branch, destroys the
record this rule exists for. When its edits are done and its checks pass, merge
it back — a merge commit, never a rebase or a squash — in exactly this shape:
    git switch <your ticket branch>
    git merge --no-ff test/<KEY>-<slug> \
      -m "test(<KEY>): merge test/<KEY>-<slug>" \
      -m "Judgement calls:
    - <one line per edit you were not sure was right, with your reasoning>" \
      -m "Test-Branch: test/<KEY>-<slug>"
Write "Judgement calls: none" when there were none. Do not wait for a review: the
merge is yours to make, and the ticket's own pull request is reviewed as usual.
The Test-Branch trailer is how the test engineer finds every such merge later; a
merge without it is invisible to her. End on your ticket branch — it is what this
run gates, reviews and reports.

WHAT THE GATE PROVES THERE: that the scope compiles and lints, nothing more. The
Playwright suite itself needs a live stack this worktree does not have. Never
report a test-automation/ edit as passing it.

IF YOUR TICKET GENUINELY NEEDS A CHANGE THERE THAT THE RULES ABOVE DO NOT ALLOW:
stop that ticket, name the path and the change you wanted, and return it as a
fenced hand-over item so the test engineer is told. Do not work around this:
never make an equivalent change elsewhere to avoid the fence, and never drop the
requirement in silence. Both leave a ticket closing over work nobody knows is
missing, and the second one leaves no trace at all.

## standardNote
Also load {SKILL_STANDARD} — it applies to every line of Java
you write.

## planTierGuidance
true ONLY when the behaviour is something the real
stack alone can prove — a real token, a real IdP redirect (OIDC/PKCE login,
eHerkenning step-up), a real row persisted and read back through the real
endpoint. A screen's rendering, or a click calling the right endpoint, is
browserObservable: false — that behaviour is proved in tier 2, by vitest
against the mock seam with no backend running. The test: if the assertion
would survive with the backend stubbed, this is not browser-observable.

## navRootNote
STAY AT THE REPOSITORY ROOT: the Java server keys its index on the current
directory, so a cd into a module builds a second index instead of reusing the one
that is already there — and rooting at one module blinds the server to the other.

## scopesCovered
{MODULE} (primary build), {FE_MODULE} (lint + vitest) and test-automation (typecheck + lint only — its Playwright suite is not run) — all measured by the gate itself

## scopesFenced
test-automation (authored in under rules only — on a same-ticket test/ branch merged back with a Test-Branch trailer; nothing deleted, skipped or weakened; a brand-new test only from the test engineer's sketch)
