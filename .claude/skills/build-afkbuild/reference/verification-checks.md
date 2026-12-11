# AfkBuild verification checks (the registry)

The checks `/build-afkbuild` runs against the script it just generated, before
handing it over. Regeneration is non-deterministic: a behavioural requirement can
be dropped from `AfkBuild.js` while the file still parses, and nothing notices
until a run reports green over work that never landed. Each check below closes one
of those holes.

**The pass is a gate.** A generated script that fails any check is not surfaced as
done — fix the spec (or the generation) and rebuild until every check passes.
Report the pass as a per-check list, so a reader sees which requirement each
result speaks for.

## Every row is in exactly one terminal state (AFK-2)

The pass above was model-executed: a reader ran each command by hand. That
arrangement has one fault it cannot escape, and it is the fault this whole file
exists to remove elsewhere — **a row whose target has moved prints nothing, and
so does a row that is genuinely clean.** Red-on-a-missing-target and
silently-green are the same output, so a clean pass never distinguished a check
that watched something from one that watched nothing.

Every row now carries a **State** cell, and it is one of exactly three things:

- `test: <path>` — **migrated.** The row is executed by that test file under
  `node --test`, with a positive control proving it can fail. The row stays
  here because the *Retires* column is the only record of why the check exists;
  what moved is the running of it.
- `struck: <reason>` — **struck.** The construct the row pins or bans cannot
  occur under this profile, so per *Porting and the harness* rule 4 the row is
  retired rather than carried as a green that means nothing.
- `model-only: <reason>` — **kept for a reader.** No test can reach it, and the
  reason says why.

`test/registry-completeness.test.mjs` reads this file and asserts that every row
is in exactly one of those states, that a migrated row's test file exists and
names the row **in an executable position**, and — its own positive control —
that a synthetic registry with one untreated row makes it fail. "Every row
handled" is therefore a measurement, not a claim.

**Executable position** means the id survives a comment strip of the test file:
a `test(...)` or `describe(...)` title counts, `// Registry row S73, executed`
does not. AFK-64 is why the distinction is spelled out. The check used to search
the raw bytes, and a comment naming a row satisfies that search while nothing
named the row runs — worse, the comment outlives the deletion of the code it
describes, so the pointer reads as intact precisely when it has rotted. Seven
rows were in that state (S62, S73, S76, S77, S91, S92, S93) and all seven were
reported as migrated.

### Citations in the *Retires* column

Two kinds of citation live there and they are treated differently.

- **Evidence** — a run id (`wf_…`) or a ticket key beside a measured failure. It
  says *what was observed*, it is the reason the row exists, and it is never
  stripped. A row whose evidence is deleted becomes an assertion with no
  provenance.
- **A path** — where a file lives. It says *where something is*, which is a
  property of a repository and not of this workflow, so it is **bound to the
  profile slot that supplies it** (`docs.issueTracker`, `skills.codeNavigation`,
  `build.secondaryChecks`, …) and the row is marked *(profile)*. A path written
  out longhand is stale the moment the harness is ported, and it goes stale
  silently.

## Three subjects, and one of them is a profile

Every row asserts over `.claude/workflows/AfkBuild.js` (`$F`) unless it is an
M-row, which asserts over this registry. What a row *pins*, though, may come from
either half of the generator: the workflow spec, or the **profile** the script was
generated with (`${REPO}/.claude/afkbuild/profiles/<name>.md`).

A row whose pinned string comes from the profile is **profile-dependent** and is
marked *(profile)* in its Defends column. Its command and its expectation are
correct for the profile named at the top of the pass; under another profile they
come from that profile's *Verification bindings* table instead. Everything else
asserts over the workflow's own machinery and carries across a port unchanged.

State which profile a pass was run against. A pass with no profile named is not
reproducible: the reader cannot tell which rows were meaningful.

### The Subject column, and the substitution the executing tests make

Every row carries its subject in its own cell rather than leaving it to be
inferred from a `$F` buried in the command, because a consuming project reads
these rows to run them and "over what?" is the first thing it has to know.

| Symbol | What a consumer runs the row against | What the executing test reads instead |
|--------|--------------------------------------|---------------------------------------|
| `$F` | `.claude/workflows/AfkBuild.js` — the generated workflow script | `baseline/AfkBuild.js`, resolved through `test/pure-core.mjs` |
| `$R` | this registry file | the same file — no substitution |

**The `$F` substitution is the one thing on this page that is not what it
appears to be, so it is recorded rather than left to be discovered.** This
repository owns `baseline/AfkBuild.js`; `.claude/workflows/AfkBuild.js` is a
vendored copy of it, written by `scripts/vendor-afkbuild.sh`. The substitution is
sound only because those two are the same bytes, and that is itself asserted:
`test/vendored-copy.test.mjs` fails if they diverge. Remove that assertion and
every `$F` row silently changes what it speaks for — it would go on reporting
green about a file the run does not execute.

`test/registry-completeness.test.mjs` asserts the column is not decoration: a
migrated row's test file must actually read the subject its cell names (`$F`
rows through `test/pure-core.mjs`, `$R` rows by reading this file), and a row
whose subject names something its test never reads is reported.

### Every row carries a runnable form

Migration did not make these rows something a reader only reads. In a consuming
project every row is still run **by hand** — that is what this page is for — so
a row whose Command cell describes its check in prose cannot be run at all: the
reader has to invent the command, and two readers invent two different ones. S4
was in that state until AFK-64 gave it one.

- An **S-** or **M-row**'s runnable form is a shell command, in backticks,
  naming its own subject symbol. A command over any other file would be run
  against the wrong thing and report clean.
- A **probe**'s runnable form is the args string alone. What wraps it is the one
  invocation stated under *Running the pass*, and repeating that template on
  every probe row would be nine copies of one line.
- A **struck** row is exempt. It is retired; nobody runs it.

`test/registry-completeness.test.mjs` asserts this, with a control that feeds it
a prose-only form, an empty one, a command over the wrong subject and a probe
with no lift-able args, and requires all four to be reported.

### The row as written and the row as executed are compared

Migration created a second place for a row to be wrong, and for a while nothing
looked at it. A row could read `≥3` on this page while the test executing it
asserted `≥1`, or read `no output` for a construct the test counts. Each half
is internally consistent, so the divergence is invisible from either side alone
— and this page is the half a consuming project runs by hand.

`test/verification-registry.test.mjs` now reads the **Expect** cell of every row
it executes and compares the COUNT and the DIRECTION against the assertion that
runs: `no output …` is a ban, `≥N …` a floor, `exactly N …` or `N matches …` a
pin, and a shape row must say outright that its count is not pinned. The stated
spread (*at least N distinct top-level declarations*) is compared the same way.
The id sets are compared in both directions too, so a row executed here but
absent from the page — or sent here by the page and never executed — is a
migration only one side believes in.

The rest of the Expect cell is prose for a reader and is not compared: a grammar
for it would be a second thing to maintain and the first thing to rot.

**The sweep at AFK-64 found one row to correct and no count or direction
divergences.** The corrected row is S4, whose Command was prose rather than a
command (see above); its Expect now states the shape and says explicitly that
the count is not pinned, which is what the executing `shaped` row asserts. No
row had to be struck.

## Inventory

Every account of this registry's size used to be an approximation in prose —
"~110 rows", written once and never recounted. An unchecked number is the fault
this page exists to remove, applied to the page itself: it cannot go red, so it
goes stale, and a reader plans against it. The count below is asserted against
the parsed table by `test/registry-completeness.test.mjs`, which reads these
numbers off this section rather than carrying its own copy — edit the table
without editing this list and the suite goes red naming both numbers.

- Probe rows: **9**
- Structural rows: **94**
- Self-check rows: **1**
- Total rows: **104**

And the completion count, on the same terms:

- Migrated to a test: **101**
- Struck: **3**
- Model-only: **0**

That is what bounds the remaining work: it is not "~110 rows, mostly done" but
104 rows of which 101 execute, 3 are retired with a reason and none is waiting.
A row added tomorrow moves both lists or the suite says so.

## Two tiers

- **Probes** execute the script's preflight — pure JavaScript that runs before any
  agent, any git operation and any spend. Crafted `args` genuinely *test* the
  behaviour. This is the strong tier: carry every requirement it can reach.
- **Structural assertions** grep the generated source. They reach behaviour that
  only manifests at runtime — who gets a worktree, what a schema marks required,
  which phase consumes which result — at the price of proving text, not conduct.
  Reach for a probe first; use this tier when no probe can get there.

## Running the pass

Run **structural first, probes second**: the structural tier is free, and two
probes depend on it (see the fail-safe rule).

A probe is one Workflow tool call:
`Workflow({scriptPath: '.claude/workflows/AfkBuild.js', args: '<probe args>'})`.
It passes when the workflow **fails** with the expected message and the run
reports **`agent_count` 0** — that count is the evidence nothing spawned; a probe
that throws the right error after spawning an agent has still failed.

### Two rules for authoring a probe

1. **Trailing fail-safe token.** End every probe's args with
   `modelBuild=__probe__`. Model validation is the last preflight throw, so if the
   guard under test has been lost in regeneration, the run still dies before any
   agent — the probe fails loudly instead of launching a real fleet on a typo.
2. **Gate a probe that cannot carry the fail-safe.** P5 and P6 test model
   validation itself, so they cannot use it as a backstop. They are gated by S6:
   run S6 first, and skip them if it fails. A probe whose args would start a real
   run if its guard were missing must be gated this way. Both also use the
   sentinel key `ZZZ-1` rather than a live `COMP-` key, so total guard failure
   still could not transition a real ticket.

Every probe args string must be one preflight *rejects*. A valid args string
spawns agents and spends — there are no positive probes.

### What a change obliges you to re-run

The three tiers have different **subjects**, and the subject decides what a change
obliges you to re-run. Probes and S-rows assert over `.claude/workflows/AfkBuild.js`;
M-rows assert over this registry file.

So a change that touches only this file and leaves `AfkBuild.js` **byte-identical**
leaves the probe tier's subject and its assertions both unchanged, and its previous
result carries forward. **Say "probe tier inherited from `<ticket>`" and give the
evidence** — the identical blob hash (`git rev-parse <ref>:.claude/workflows/AfkBuild.js`
on both refs) and zero changed `P` rows — rather than spending one Workflow
invocation per row to re-derive a result that could not have moved. Do **not**
write "probes incomplete": a future reader reads that as a gap.

Re-run the structural and M tiers in full regardless. M's subject is exactly what
changed, and a repaired S-row may start reporting a real violation that was
sitting unreported.

The corollary is about the commit, not the pass: **no generation requirement
changed means no regeneration and no `chore(...)` commit.** A no-op regeneration
is noise in a stack where every other `chore` means something. First applied by
COMP-459, which inherited COMP-442's 9/9 at `agent_count` 0.

## Probe registry

| # | Subject | Args | Expect (error contains) | Defends | Retires | State |
|---|---------|------|------------------------|---------|---------|-------|
| P1 | `$F` | `` (empty) | `AfkBuild needs a job to do` | req #2 | A bare `/AfkBuild` resolving, planning or touching git with nothing to build. Doubles as the parse gate: reaching preflight proves the script parses. | test: test/preflight-args.test.mjs |
| P2 | `$F` | `COMP-30..20 modelBuild=__probe__` | `is reversed` | req #16 *(profile)* | A transposed range silently expanding to nothing, or to the wrong direction. | test: test/preflight-args.test.mjs |
| P3 | `$F` | `COMP-30..60 modelBuild=__probe__` | `spans 31 tickets (cap 20)` | req #16 *(profile)* | A typo'd range launching a fleet — 31 tickets built unattended because a digit slipped. | test: test/preflight-args.test.mjs |
| P4 | `$F` | `COMP-30..XYZ-34 modelBuild=__probe__` | `end prefix XYZ does not match COMP` | req #16 *(profile)* | A cross-project range quietly resolving against the start's prefix, building tickets nobody asked for. | test: test/preflight-args.test.mjs |
| P5 | `$F` | `ZZZ-1 modelBuild=nope` (gated by S6) | `modelBuild="nope" is not a model` | req #17 *(profile)* | A misspelled model silently falling back to a default — a whole run's execution tier on the wrong model. | test: test/preflight-args.test.mjs |
| P6 | `$F` | `ZZZ-1 modelThink=nope` (gated by S6) | `modelThink="nope" is not a model` | req #17 *(profile)* | The same, on the judgment tier, where a wrong model cascades into every implement agent. | test: test/preflight-args.test.mjs |
| P7 | `$F` | `COMP-9 feat/COMP-140 modelBuild=__probe__` | `does not understand "feat/COMP-140"` | req #27 | A token matching no legal form falling out of the parse loop in silence. This is the orphaned *value* of the expensive typo: `/AfkBuild COMP-434 base feat/COMP-140` dropped both words and built the whole run on the default branch. | test: test/preflight-args.test.mjs |
| P8 | `$F` | `COMP-9 base feat/COMP-140 modelBuild=__probe__` | `did you mean main=` | req #27 | The message stopping at "use key=value" and leaving the user to discover that the base pin is spelled `main`, not `base` — the guess is what turns the error into a fix. Separate row from P7 because a message can name the token and still guess nothing. | test: test/preflight-args.test.mjs |
| P9 | `$F` | `sequential no-review repo=/work/repo modelBuild=__probe__` | `AfkBuild needs a job to do` | req #27 | The negative control for req #27's `key=value` exemption: config pairs are consumed by a *later* pass, so an unexempted guard rejects them as unknown — including `modelBuild=__probe__`, which would break every probe above at once. Flags and pairs must still fall through to the no-ticket throw, unchanged. | test: test/preflight-args.test.mjs |

These nine rows cover the complete set of intentional preflight throws the spec
declares — seven throws (req #2, #16, #17, #27), one row each, plus P8 for the
unknown-token throw's guess suffix and P9 for the no-ticket throw's exemption
control. A new throw in the spec means a new row here.

P2–P4 exist only where the profile's `tracker.rangeSupported` is yes: a profile
without ranges generates neither those three throws nor the parse behind them, so
the three rows are **struck** in that profile's bindings rather than left as rows
that can no longer fire. P5 and P6 use a sentinel key in the profile's
`tracker.keyForm` — never a live key, so a total guard failure still could not
transition a real ticket.

## Structural registry

Each row is one command over `.claude/workflows/AfkBuild.js`. `$F` is that path,
and every S-row targets it — a row whose subject is anything else belongs in the
self-check registry below, which names its own target. Where a match is expected,
the count is stated and any *delta* is the violation: read the new match and
decide whether it is a real regression or a reword.

| # | Subject | Command | Expect | Defends | Retires | State |
|---|---------|---------|--------|---------|---------|-------|
| S1 | `$F` | `grep -nE "feat/t[0-9<]" $F \| grep -vi retired` | no output | req #1 *(profile)* | Regeneration reviving the retired bare `feat/t<N>` branch form, so branches stop matching the `feat/COMP-<n>` convention and cleanup sweeps miss them. | struck: `vcs.retiredBranchForms` is a profile slot and `feat/t<N>` is another project's retired form; the construct cannot occur here, and the registry retires a ban whose subject cannot occur rather than carrying a vacuously green row |
| S2 | `$F` | `grep -nE -e 'config user\.' -e '\-\-author' -e 'AUTHOR_NAME' -e 'AUTHOR_EMAIL' $F` | no output | req #4 | The script pinning a synthetic commit identity instead of inheriting the invoking user's — attribution belongs outside the script. | test: test/verification-registry.test.mjs |
| S3 | `$F` | `grep -nE -e 'reset --hard' -e 'clean -f' -e 'push --force' $F \| grep -v NEVER` | no output | req #7 | A destructive git op reaching the script, where git-guardrails blocks it pending an approval an unattended run cannot give — the branch hangs. The one permitted match is the `GIT_RULES` prohibition itself. | test: test/verification-registry.test.mjs |
| S4 | `$F` | `grep -n '/Users/' $F` | every line printed is a profile-default `repo:` line and no other shape — the count is deliberately NOT pinned, since a profile added tomorrow adds a legitimate line (there are 2 today) | req #1 *(profile)* | A user-specific absolute path baked into a skill lookup or worktree path, so the script only runs on one person's machine. The `REPO` default is allowed: it is overridable config, not a hardcoded path. | test: test/verification-registry.test.mjs |
| S5 | `$F` | `sed -n '1,15p' $F \| grep '\${'` | no output | req #9 | Args interpolated into `meta` — the engine rejects a non-literal `meta` and the run dies at launch. | test: test/verification-registry.test.mjs |
| S6 | `$F` | `grep -n "MODELS.includes" $F` | 2 matches (`MODEL_BUILD`, `MODEL_THINK`) | req #17 | Loss of either model guard. **Gates P5 and P6** — without this, those probes would launch a real run instead of failing. | test: test/verification-registry.test.mjs |
| S7 | `$F` | `grep -nE "pipeline\(" $F` | no output | req #19 | Review and rework regenerated as two stages of one `pipeline()`, whose second stage runs concurrently across tickets — in a sequential run that puts every rework agent in one shared worktree, where a `git switch` discards another's uncommitted work. Observed 2026-08-06: three of five green-tested fixes lost, silently. | test: test/verification-registry.test.mjs |
| S8 | `$F` | `grep -nE "landed: *\{ *type: *'boolean'" $F` | ≥1 — the rework result's per-finding `landed` | req #20 | The rework result collapsing back to a flag the script sets itself, so "reworked" means only that an agent was spawned and a lost fix reads as done. | test: test/verification-registry.test.mjs |
| S9 | `$F` | `grep -c "unlandedKeys" $F` | ≥3 — close-out helper parameter, success-set filter, third-bucket listing | req #21 | Close-out picking its `Done` set by implementation status alone, so a ticket whose review finding never landed still transitions to `Done` on a green gate. | test: test/verification-registry.test.mjs |
| S10 | `$F` | `grep -n "WAIT_POLICY" $F` | ≥4 lines — the definition plus its injection sites. **Plus the spread: at least 4 distinct top-level declarations read it.** A count of mentions cannot tell 4 interpolations spread across 4 prompts from 4 inside one; the spread can, and it is executed. Which prompts they are is not mechanically distinguishable — the prompts are assembled through intermediate constants — so no row claims to name them. | req #22 | A build-running prompt losing the detached-wait discipline, so its agent polls in filler turns and dies mid-poll — which aborts the run with `subagent completed without calling StructuredOutput` at **zero agent errors**, reading as a crash rather than as a starved agent. Observed 2026-08-07 (COMP-434). | test: test/verification-registry.test.mjs |
| S11 | `$F` | `grep -c "kill -0" $F` | ≥1 — the single blocking wait on the recorded pid | req #22 | The wait degrading into a poll loop of short filler turns, which is the exact shape that killed the COMP-434 run. | test: test/verification-registry.test.mjs |
| S12 | `$F` | `grep -c "BUILD SUCCESS" $F` | ≥1 — the verbatim build line named as the result | req #22 | The result being read off the shell exit code, which a `tee` wrapper prints empty even on success — a green build reported red. | test: test/verification-registry.test.mjs |
| S13 | `$F` | `grep -n "WORKTREE_PREP" $F` | ≥3 lines — the definition plus the build-running prompt sites. **Plus the spread: at least 3 distinct top-level declarations read it.** A count of mentions cannot tell 3 interpolations spread across 3 prompts from 3 inside one; the spread can, and it is executed. Which prompts they are is not mechanically distinguishable — the prompts are assembled through intermediate constants — so no row claims to name them. | req #23 | A fresh worktree discovered as a red instead of prepared as a step: the browser-e2e suites fail at *startup* on a missing BFF jar while every other test passes, and the gate spends fix rounds on a phantom code defect. | test: test/verification-registry.test.mjs |
| S14 | `$F` | `grep -c "quarkus-run\.jar" $F` | ≥1 — the packaged-jar artefact the e2e suite boots from | req #23 *(profile)* | The jar half of the preparation dropping out, so the first build in every new worktree fails at startup on an absent artefact. | test: test/verification-registry.test.mjs |
| S15 | `$F` | `grep -c "generate:api" $F` | ≥1 — the API-type generation hook | req #23 *(profile)* | The generated-types half dropping out — the expensive one: `vue-tsc` then emits errors that read as genuine type bugs and invite an agent to "fix" correct code (three occurrences). | test: test/verification-registry.test.mjs |
| S16 | `$F` | `grep -c "no build output yet" $F` | ≥1 — the pinned newness trigger (req #23 pins this substring) | req #23 *(profile)* | The trigger drifting off worktree newness onto something else, so a worktree that needs preparing does not get it. | test: test/verification-registry.test.mjs |
| S17 | `$F` | `grep -niE -e 'touched frontend' -e 'frontend sources' $F` | no output — req #23 requires the trigger stated positively, so the retired one appears nowhere, not even as something to avoid | req #23 *(profile)* | The jar trigger regenerating as "the run touched frontend sources" — disproved by COMP-434, which touched only backend files in a new worktree and hit the red anyway. | test: test/verification-registry.test.mjs |
| S18 | `$F` | `grep -c "NON_DEFECT_REDS" $F` | ≥2 — the catalogue plus the green-gate prompt | req #24 | The gate treating an environmental red as a code defect and burning all three rounds of fix agents on it. Losing it is quiet: the run merely looks slow, then red. | test: test/verification-registry.test.mjs |
| S19 | `$F` | `grep -n "LOCATION_CHECK" $F` | ≥2 lines — the block plus the shared prompt text (the `GIT_RULES`/`BUILD_POLICY` idiom). **Plus the spread: at least 4 distinct top-level declarations read it.** A count of mentions cannot tell 4 interpolations spread across 4 prompts from 4 inside one; the spread can, and it is executed. Which prompts they are is not mechanically distinguishable — the prompts are assembled through intermediate constants — so no row claims to name them. | req #25 | The agents that inherit the session's cwd running against whatever checkout it last pointed at — observed with resolve and plan reading a *previous* run's worktree, so the plan's per-ticket file lists came from a stale tree. | test: test/verification-registry.test.mjs |
| S20 | `$F` | `grep -c "required: \['green', 'surefireTotal', 'failsafeTotal', 'frontendTotal', 'testAutomationChecks', 'secondaryCheckResults', 'browserSuites', 'buildLine'\]" $F` | exactly 1 — the gate schema's pinned required list (the profile's `build.evidenceFields` pins it verbatim; req #26 states the rule the list must satisfy) | req #26 *(profile)* | The gate schema requiring `green` alone, so a retry after a validation failure emits `{green: true}` and the run reports a browser-unverified green over 621 unit tests, 436 ITs and eleven browser-e2e suites that all passed. Observed 2026-08-07: the schema did not merely permit the empty green, it taught the retry what the cheapest legal answer was. | test: test/verification-registry.test.mjs |
| S21 | `$F` | `grep -nE -e 'browserRan: *\{' -e 'browserPartial: *\{' $F` | no output — neither is a schema property; both are derived. (A *no-output* expectation over an alternation is sound where a count is not: nothing printed proves both branches absent. That is why this row stays one row across two patterns.) | req #26 *(profile)* | The agent being asked again for what the suite count already says, so a wrong assertion outranks the measurement beside it. | test: test/verification-registry.test.mjs |
| S22 | `$F` | `grep -cE "^const browserRan = " $F` | exactly 1 — the script-level derivation from the suite count | req #26 *(profile)* | The derivation regenerating back into a field the agent asserts, or vanishing so consumers read an undefined flag and every frontend ticket reads browser-verified. | test: test/verification-registry.test.mjs |
| S23 | `$F` | `grep -c "mergeGate" $F` | ≥3 — the helper plus both re-gate sites (red-gate loop rounds 2–3, post-rework). Not `mergeGate(`: the helper is declared in the script's arrow-function idiom (`const mergeGate = (standing, next) =>`), which that pattern misses, leaving the definition unchecked. | req #26 | A re-gate replacing the standing verification state wholesale, so one degraded verdict rewrites the whole run's measurement record. | test: test/verification-registry.test.mjs |
| S24 | `$F` | `grep -nE -e '^ *gate = await agent' -e '^ *gate = regate' $F` | no output — every re-gate assigns through `mergeGate`. The leading anchor matters: unanchored, `gate = await agent` also matches the legitimate `const regate = await agent(…)` that still fetches the post-rework result before merging it. | req #26 | The merge existing but one of the two sites still assigning straight over `gate` — the post-rework site is the one the ticket named, the fix loop the one it did not. | test: test/verification-registry.test.mjs |
| S25 | `$F` | `grep -c -- "-1 means integration tests were SKIPPED" $F` | ≥1 — the pinned sentinel description on the profile's skippable tier | req #26 *(profile)* | The "integration tests were skipped" distinction regenerating as a nullable or omitted `failsafeTotal`, which re-opens the information-free hole the required field was added to close. | test: test/verification-registry.test.mjs |
| S26 | `$F` | `grep -cE "stoppedMidTicket: *\{ *type: *'boolean'" $F` | exactly 1 — the per-result flag on `IMPL_SCHEMA` | req #28 | The agent having no way to say it stopped *inside* a ticket, so a half-built ticket comes back looking like any other result. | test: test/verification-registry.test.mjs |
| S27 | `$F` | `grep -c 'const isComplete = r => !r.blocked && !r.stoppedMidTicket' $F` | exactly 1 — the completeness predicate, pinned verbatim by req #28 | req #28 | The flag existing but completeness still reading `!r.blocked` alone, so the mid-ticket ticket is dropped from `remaining` and the chain builds its dependents on work that was never finished. Observed 2026-08-07 (two passes). | test: test/verification-registry.test.mjs |
| S28 | `$F` | `grep -c "MID-TICKET STOP" $F` | ≥1 — the serial implement prompt's block | req #28 | The schema field arriving with nothing telling the agent when to set it or what the handoff must add to resume *inside* the ticket, so it stays unset and the guard never fires. | test: test/verification-registry.test.mjs |
| S29 | `$F` | `grep -c "noProgressPasses" $F` | ≥3 — the counter's declaration, its update, and the guard reading it | req #28 | The loop re-attempting a ticket nobody finishes, pass after pass, because a stop that completes nothing is not distinguished from a rollover that completed several. One resume attempt is legitimate; two in a row is the burn. | test: test/verification-registry.test.mjs |
| S30 | `$F` | `grep -c "isComplete" $F` | ≥3 — the predicate plus its two consumers: the serial loop's `done` set and the `live` set feeding integrate/gate/review/close-out | req #28 | The predicate existing but `live` still filtering on `!r.blocked`, so the abandoned half-built ticket is integrated, gated, reviewed and closed `Done` — the same roll-forward, one phase later. | test: test/verification-registry.test.mjs |
| S31 | `$F` | `grep -cE "^const BUILD = .*'\./mvnw " $F` | exactly 1 — the verify default is a module-local wrapper (the profile's `build.command` pins the command form; the goals after it are free) | req #29 *(profile)* | The default regenerating as a bare `mvn -B verify`, which names no module: run one directory up it drives the root aggregator — a yarn keycloakify build and a `docker buildx` image on top of both modules — and in the container, which carries a JDK and no Maven, it does not run at all. | struck: the verify command is profile config (`build.command`, read as `PD.build`), not a script-level `mvnw` literal — the drift this row names cannot occur |
| S32 | `$F` | `grep -cE "^const BUILD_CLEAN = .*'\./mvnw " $F` | exactly 1 — the same, for the gate's clean build | req #29 *(profile)* | The same drift on the command the green gate actually runs. A separate row from S31 on purpose: one `grep -cE` over a `BUILD(_CLEAN)?` alternation returning 2 would also be satisfied by two `BUILD` lines and no `BUILD_CLEAN`. | struck: the same, for `build.cleanCommand` |
| S33 | `$F` | `grep -c "never a repository-root reactor" $F` | ≥1 — the pinned invariant substring in `BUILD_POLICY`, which every build-running prompt interpolates | req #29 *(profile)* | The rule surviving only in the spec: with the commands module-scoped but nothing saying *why*, a later rebuild reads the module directory as incidental and is free to widen it. Losing this is silent — the run still builds, just against whatever scope the next generation chose. | test: test/verification-registry.test.mjs |
| S34 | `$F` | `grep -cE '\$\{BUILD_CLEAN\} from \$\{moduleDir\(intWorktree\)\}' $F` | ≥1 — the gate prompt names the module directory on the line it interpolates the command | req #29 *(profile)* | The directory clause being reworded away from beside the command. A relative `./mvnw` has no anchor of its own, so the gate agent is left to guess its cwd: from the worktree root it dies on `no such file or directory` mid-run, at the phase that decides whether the whole run is green. | test: test/verification-registry.test.mjs |
| S35 | `$F` | `grep -nE -e '\-pl ' -e '\-am ' -e 'bdi-aggregator' -e '\-f +\.\./' -e '\-f +pom\.xml' -e '\-f +\$\{REPO\}/pom\.xml' $F` | no output — no generated invocation reaches the aggregator by any spelling. Separate `-e` patterns, not one alternation, per the pattern-form convention below. | req #29 *(profile)* | A `-f` path resolving at or above the repository root, or a reactor build spelled with `-pl`/`-am`: the module-scoped rule honoured in the default and then bypassed by one prompt's hand-written command. | test: test/verification-registry.test.mjs |
| S36 | `$F` | `grep -cE 'cd \$\{FE_MODULE\} && \./mvnw' $F` | ≥1 — the worktree-prep jar command carries its own module anchor | req #29 *(profile)* | Req #23's prep command regenerating as a bare `./mvnw -B package -DskipTests` with the module directory only implied. It runs before the gate, in a fresh worktree, and from the wrong cwd it fails at 127 — read as a broken worktree rather than a missing `cd`. | test: test/verification-registry.test.mjs |
| S37 | `$F` | `grep -cE "^const BUILD_SLOTS = .*cfg\.buildslots" $F` | exactly 1 — the build ceiling is an explicit script-level constant, sourced from config. The default *number* is deliberately not pinned: req #30 invites recalibration on a bigger daemon, so pinning it would make a correct change red. | req #30 | The ceiling falling back to the engine's implicit `min(16, cores - 2)`, which counts agents rather than containers: on the 10-core host that is 8 concurrent DevServices stacks against a 7.65 GiB daemon, four to eight times what fits. Also catches the ceiling regenerating as a hardcoded literal, which no run could lower on a smaller host. | test: test/verification-registry.test.mjs |
| S38 | `$F` | `grep -cE "^const withBuildSlot = " $F` | exactly 1 — the limiter's declaration, in the script's arrow-function idiom. Not `withBuildSlot(`: that pattern matches only the call sites and would leave the definition unchecked, which is exactly how S23's `mergeGate(` shipped blind. | req #30 | `BUILD_SLOTS` surviving as a constant nothing reads — a documented ceiling that enforces nothing, which reads as compliance in a diff. | test: test/verification-registry.test.mjs |
| S39 | `$F` | `grep -c "withBuildSlot(" $F` | ≥6 — every build-capable `agent()` call site: implement parallel fan-out, implement serial pass, green-gate round, post-rework re-gate, fix, rework. The declaration does not match this pattern, so all 6 are call sites. | req #30 | The ceiling being applied to the implement fan-out alone. Rework fans out across worktrees and the fix agents build inside the gate loop, so a half-applied limiter still lets a red-gate round put more stacks on the daemon than it holds. | test: test/verification-registry.test.mjs |
| S40 | `$F` | `grep -n "DOCKER_POLICY" $F` | ≥5 lines — the definition plus its injection sites. **Plus the spread: at least 4 distinct top-level declarations read it.** A count of mentions cannot tell 4 interpolations spread across 4 prompts from 4 inside one; the spread can, and it is executed. Which prompts they are is not mechanically distinguishable — the prompts are assembled through intermediate constants — so no row claims to name them. | req #30 | The reuse and teardown rules existing as a block no prompt interpolates, so the agents that actually run builds never read them — the same silent-drop shape S10 defends against for `WAIT_POLICY`. | test: test/verification-registry.test.mjs |
| S41 | `$F` | `grep -c "TESTCONTAINERS_REUSE_ENABLE=false" $F` | ≥1 — the pinned reuse-disable export (req #30 pins the substring) | req #30 *(profile)* | Container reuse staying on, where Ryuk deliberately never reaps a reusable container and the reuse hash is keyed on the working directory: every worktree mints its own permanent Postgres, ~20 per run at 50–100 MB each, accumulating across runs until the daemon OOMs. The ceiling does not touch this leg — it caps concurrency, not accumulation. | test: test/verification-registry.test.mjs |
| S42 | `$F` | `grep -c "kill the JVM, never the published port" $F` | ≥1 — the pinned teardown rule (req #30 pins the substring) | req #30 *(profile)* | The teardown rule regenerating as "kill whatever holds the port". The listener there is the Docker backend proxy, so killing it bounces the whole daemon: unrelated stacks go down, the daemon needs `open -a Docker` to return, and the containers it orphans then need a manual removal the agent is not permitted to run — stranding it in a state it cannot clean up. | test: test/verification-registry.test.mjs |
| S43 | `$F` | `grep -nE -e 'lsof -ti' -e 'lsof -t -i' -e 'lsof -i tcp' $F` | no output — req #30 requires the teardown rule stated positively, naming the JVM, so the kill-by-port spelling appears nowhere, not even as something to avoid | req #30 *(profile)* | The forbidden command reaching a prompt as a literal. A prompt that spells it out half-reads as licence to run it — the same negation trap S17 closes for the retired jar trigger. | test: test/verification-registry.test.mjs |
| S44 | `$F` | `grep -nE -e 'docker rm' -e 'docker kill' $F` | no output — reclaim is a human step in the operating manual, never a generated command | req #30 *(profile)* | An agent being told to sweep leftover containers. The auto-mode classifier denies container removal to agents, so the instruction does not clean the daemon — it stalls the agent that was told to try. | test: test/verification-registry.test.mjs |
| S45 | `$F` | `grep -c "isolation:" $F`, comment lines excluded | exactly 6 — every `agent()` call site that touches a checkout, and only those: the implement fan-out, each serial implement pass (conditional on the first pass, still one site), integrate, `rework:<key>` (AFK-81), `closeout:measure-shas` (AFK-8 — read-only, but it runs `git log` on each about-to-close branch, so it needs a checkout of its own for the same reason the reporter does), and `report:commits` (req #40 — it writes nothing but it reads git, and the only checkout it could otherwise read is the user's). This row *is* the call-site count req #25 keeps out of the generated text, so a legitimate new site is a deliberate edit here. | req #25, req #40 | Either direction of drift in who gets a checkout. **Up:** an agent that touches no checkout (resolve, plan, review, finding audit, and the close-out agent that writes to the tracker) gaining a worktree, which for the reading phases means a tree that is not the one under discussion, and for the close-out writer means an `acli` write anchored to a throwaway directory. **Down:** an implement or integrate site losing its worktree, putting two concurrent writers in the parent session's checkout — the shared-directory shape that lost three of five fixes on 2026-08-06, now one phase earlier where no per-finding audit is watching. **The count moved 3 → 4 on 2026-08-11** (`wf_19296d93-df2`): the reporter, being read-only, had been left to inherit the user's checkout, another session switched its branch mid-run, and a fully green 93-minute run reported that it had stopped without writing anything. **The count moved 4 → 5 on 2026-08-15** (AFK-8): close-out used to carry the implement agents' *claimed* shas into the ticket comment and let `report:commits` check them one phase too late, so `closeout:measure-shas` was added to read each about-to-close branch from git first — a reading agent, and therefore the fifth checkout. **The count moved 5 → 6 on 2026-08-16** (AFK-81): the rework agents had been left to inherit the parent session's checkout on the argument that they must stand on the merged failing code — which is true of the green-gate FIX agents and not of rework, which is sent at one ticket branch each. On `wf_71e0aa53-9f4` the parent had been launched from the repository root, every Edit and Write in the phase was refused, and two confirmed mustFix defects were diagnosed and none authored. | test: test/verification-registry.test.mjs |

| S46 | `$F` | `grep -nE -e 'as /tdd prescribes' -e 'discipline it prescribes' -e 'commits as /tdd' $F` | no output — the commit series is stated by the prompt, never handed to a skill | req #31 | The commit discipline being delegated to `/tdd`, which does not carry it: the agent reads that skill, finds nothing about commits, falls through to `/implement`'s *"Commit your work to the current branch"* and lands one squashed commit per ticket. Both halves of the workflow's ticket bookkeeping then degrade at once — the Jira linkage rides the commit subject and nothing else, and req #20's rework proves a fix landed by reading the branch ref. Observed 2026-08-07: the delegation was live for the whole 1.0 → 1.2.3 window. | test: test/verification-registry.test.mjs |
| S47 | `$F` | `grep -c "one commit per green slice" $F` | ≥1 — the discipline in the prompt's own voice (req #31 pins the substring) | req #31 | S46 passing because the clause was deleted rather than restated. A prompt that says nothing about commits delegates by omission just as effectively, and reads clean in a diff. This row is why S46 means something. | test: test/verification-registry.test.mjs |
| S48 | `$F` | `grep -c "the refactor step stays in this loop" $F` | ≥1 — refactoring's placement stated as AfkBuild's own override of whatever a loaded skill says (req #31 pins the substring) | req #31 | The pipeline losing its only refactor step. Traced 2026-08-07: upstream moved refactoring out of the red-green loop into review, and AfkBuild's Review cannot act on it — a refactoring observation is neither a checklist violation nor a correctness bug nor a security issue, so it is classified `niceToHave`; only `mustFix` findings reach a rework agent, and `niceToHave` findings are reported in `followUps` and never applied. Adopt the upstream placement and refactoring happens nowhere at all, with `/implement`'s own review step already skipped so no second pass catches it. | test: test/verification-registry.test.mjs |
| S49 | `$F` | `grep -c "ARE the pre-agreed seams" $F` | ≥1 — the unattended substitute for the user's agreement, as the third named workflow adjustment (req #31 pins the substring, capitals included) | req #31 | The implement agent inheriting `/tdd`'s "confirm the seams with the user, no test at an unconfirmed seam" with no user to ask, in a run whose own prompt tells it nobody can answer questions. Both failure modes are silent: it stalls on a confirmation that cannot arrive, or it decides it has the agreement and tests wherever it likes — and the second one still goes green. | test: test/verification-registry.test.mjs |
| S50 | `$F` | `grep -nE -e 'refactoring happens in the workflow' -e 'refactoring belongs to' -e 'refactoring reaches the code through' $F` | no output — no generated text may claim the Review phase is where refactoring happens | req #31 | The false relocation returning. A rebuild that reads the upstream skill and believes it writes "refactoring belongs to the review stage" into the prompt — true of the skill, **false of this workflow**, where review files such a finding `niceToHave` and nothing applies it. The first generation of req #31 wrote exactly that and pinned it as a positive check, so an agent would have been told to defer tidying to a pass that discards it. Caught by a second reader tracing `mustFix`/`niceToHave` through to `followUps`, not by any grep. | test: test/verification-registry.test.mjs |
| S51 | `$F` | `grep -c "inferred, not agreed" $F` | ≥1 — the honesty rule for a seam list the plan derived rather than a human agreeing it (req #31 pins the substring) | req #31 *(profile)* | The run reporting an inferred seam as an agreed one. Most tickets predate the `Seams` convention, so the inference path is the *common* one — collapse the two and every unattended run claims a human confirmation that never happened, which is the exact thing the seams arrangement exists to prevent. Matches the producer-side precedence in the tracker document the profile names in `docs.issueTracker`; the two must not drift apart. | test: test/verification-registry.test.mjs |
| S52 | `$F` | `grep -cE "seamsInferred: \{ type: 'boolean'" $F` | exactly 2 — the plan-schema ticket item and the `IMPL_SCHEMA` results item | req #31 | S51's phrase surviving with nowhere to record the answer. The prompt tells the implement agent to set `seamsInferred`, so if the field is missing from either schema the instruction is unfollowable: dropped from the plan item and provenance never reaches the ticket block, dropped from the result item and the agent's report of it is discarded. Same pairing as S46/S47 — the ban and the pin only mean something together. | test: test/verification-registry.test.mjs |
| S53 | `$F` | `grep -cE "^const seamsInferredTickets = " $F` | exactly 1 — the run-level derivation of which tickets were built against seams no human agreed, in the script's `const` idiom (the `browserRan` / `mergeGate` lesson: pin the declaration, not a call) | req #31 | `seamsInferred` arriving on the implement result and going nowhere. The prompt tells the agent that setting the flag means the run "records them as inferred, not agreed"; with no consumer that is a promise the workflow does not keep, and the agent cannot tell. A reader of the report then cannot distinguish a human-confirmed boundary from a plan agent's guess — which is the entire distinction the field exists to carry. | test: test/verification-registry.test.mjs |
| S54 | `$F` | `grep -cE "t\.seamFindings" $F` | ≥1 — the report reads the field. Pinned as the *read* (`t.seamFindings`), not as a label near it: the first draft of this row matched a nearby comment and stayed green with the consumer deleted. | req #31 | An implement agent's seam objection being collected and discarded — the same shape as the `niceToHave` hole this ticket exists to close, one field further on. Adjustment (c) instructs the agent to report a seam it judges wrong instead of quietly testing elsewhere; if that report is dropped, the instruction buys nothing and the ticket author never learns the list was wrong. | test: test/verification-registry.test.mjs |
| S55 | `$F` | `grep -cE "^const seamsAgreedFor = " $F` | exactly 1 — the provenance predicate, declared script-side in the arrow idiom (pin the declaration, not a call — the `mergeGate(` / `withBuildSlot(` lesson) | req #32 | The review side deciding for itself whether a seam list was agreed — from the ticket text, from how the list reads, from anything but the plan entry `ticketBlock` printed for the implementer. Provenance is the one fact the whole check rests on, and a reviewer is the one party that cannot establish it. | test: test/verification-registry.test.mjs |
| S56 | `$F` | `grep -c "seamAxis(" $F` | exactly 1 — the review prompt's single injection site. The block is declared `const seamAxis = key =>`, which this pattern does **not** match, so the count is call sites only. | req #32 | The seam axis existing as a block no prompt interpolates, so no reviewer is ever asked the question — the same silent-drop shape S10 and S40 defend against for `WAIT_POLICY` and `DOCKER_POLICY`. Losing it is quiet: every ticket comes back with a `notChecked`-shaped verdict and the run reads as if the seams were simply never agreed. | test: test/verification-registry.test.mjs |
| S57 | `$F` | `grep -cE "^const seamVerdictFor = " $F` | exactly 1 — the script-side verdict, which returns the reviewer's `seamCheck` only when `seamsAgreedFor` holds | req #32 | An inferred ticket reading as checked. Without this the guarantee rests on the reviewer obeying an instruction, and the failure is invisible in exactly the direction that matters: an `atAgreedSeams` over a list the plan invented is a check that cannot fail, wearing a check's authority. This row is the code fact behind AC2 — no grep can confirm the reviewer judged placement *well*, but this one confirms the run cannot claim it judged placement at all where it did not. | test: test/verification-registry.test.mjs |
| S58 | `$F` | `grep -cE "review\.seamCheck" $F` | ≥1 — a consumer reads the schema field. Pinned as the *read*, per the rule below: negative-control it by deleting the consumer, not by inventing a violation. | req #32 | `seamCheck` declared, described and demanded of the reviewer, and consumed by nothing — the fourth instance of the shape listed below (`seamsInferred`/`seamFindings`, COMP-438's gate evidence, the `niceToHave` hole). The prompt would then promise that a placement verdict is recorded while the run discards it, and the reviewer has no way to tell. | test: test/verification-registry.test.mjs |
| S59 | `$F` | `grep -c "seamPlacementCheckedTickets" $F` | ≥2 — the run-level derivation and the report's `verification` block | req #32 | The report printing per-ticket verdicts without ever naming the set the check actually ran on. A reader who sees verdicts on every ticket and no coverage line reads the whole run as examined; the tickets carrying a derived list are the majority, since most tickets predate the `Seams` convention. | test: test/verification-registry.test.mjs |
| S61 | `$F` | `grep -cE "^const seamPlacementCheckedTickets = live\.filter\(t => seamVerdictFor\(" $F` | exactly 1 — the coverage list is derived from the **verdicts**, so a ticket is listed because an answer came back and never because it was eligible for one | req #32 | The list regenerating off `seamsAgreedFor` alone, which reads as the obvious derivation and is wrong twice. A `no-review` run has agreed-seam tickets and no verdicts at all, so the report would state the seam axis covered tickets on a run whose entire Review phase was skipped — and `no-review` is a documented invocation flag, not a corner. The enum also permits a reviewer to answer `notChecked` on a ticket the prompt told it to check, leaving the coverage line contradicting the verdict one field away. Both close the same way: derive from the verdict and the two fields cannot disagree. This row exists because the provenance-derived version was written first and caught in review, not by any check — the escape hatch was closed by prompt text where every other part of req #32 closes it in code. | test: test/verification-registry.test.mjs |
| S62 | `$F` | `for k in frontendmodule buildslots module repo main build buildclean container reviewer; do grep -o "for (const k of \[[^]]*\]" $F \| grep -q "'$k'" ; if [ $? -ne 0 ]; then echo "MISSING-IN-OBJECT-FORM $k"; fi; done` | no output — every config key the unrecognised-token guard knows is also read by the object-form loop | req #1 | A key accepted at the door and dropped on the floor. `CFG_KEYS` and the object-form loop are one contract in two places, and a key in the first but not the second makes `{ buildslots: 1 }` a silent no-op while `buildslots=1` works — the run takes the default with no error and nothing in the report. Found by a **cold regeneration** on 2026-08-09, not by this registry: `frontendmodule` and `buildslots` had been missing from the object loop since they were introduced, and the object form is the only one that can carry a multi-word build override, so the caller tuning a host run was exactly the one whose concurrency ceiling silently stayed at the default. | test: test/preflight-args.test.mjs |
| S63 | `$F` | `grep -c "unresolvableKeys" $F` | ≥2 — the derivation and the guard that returns the abort | req #33 | Resolve reporting a ticket it could not read as an ordinary result, so Plan, the implement fan-out, the gate and close-out all run over a ticket with no goal and no checklist. Observed 2026-08-10: three of four tickets came back "does not exist or you do not have permission to see it" — the tracker CLI was on the wrong site — and the run planned, fanned out and reported them `blocked`, as though they had been attempted. Pinned as the *consumer*: the schema field alone is the shape that has shipped dead four times here (see *Registering a new check*). | test: test/verification-registry.test.mjs |
| S64 | `$F` | `grep -nE -e 'continuing without them' -e 'could not resolve any ticket' $F` | no output — req #33 subsumes the warn-and-continue and all-failed paths into one abort, so neither survives beside it | req #33 | Both paths existing at once, which makes *which one fires* depend on how the resolve agent chose to fail: an agent that returns nothing hits the abort, while one that returns a fabricated `status: UNKNOWN` ticket hits the warning and the run continues. The second is the observed case and the quieter one — the run narrows its own scope below what was asked for and says so only in a log line nobody reads until afterwards. | test: test/verification-registry.test.mjs |
| S71 | `$F` | `grep -cE 'git switch -c .*\$\{MAIN\}' $F` | ≥1 — the worktree-agent clause of `LOCATION_CHECK` names the prompt's base as the ref its ticket branch is **created from** | req #25 | The block stating only the inherited-cwd rule, so a worktree agent asserts its engine-chosen `HEAD` equals the base and stops on a divergence that is expected by construction. Observed 2026-08-10, run `wf_b8ee5958-14d`: the engine branched the worktree from the default branch's remote tip, the agent found no ancestor relationship with the base its prompt named, and halted before writing. Earlier runs with the identical block had instead read that branch as a starting point and switched off the base without comment — so which happened was a coin toss, and the loud failure was the lucky direction. Pinned as the branch-**creation** spelling, because a clause that merely mentions the base near the word `worktreePath` leaves the equality assertion standing over both agent kinds. | test: test/verification-registry.test.mjs |
| S70 | `$F` | `grep -nE -e 'unresolved: missing' -e '^ *const missing = ' $F` | no output — req #33 subsumes the `missing` list into `unresolvableKeys`, so neither the declaration nor a reader of it survives | req #33 | The declaration being deleted while a **reader** of it lives on. Observed 2026-08-10, run `wf_4ca461a2-137`: COMP-464 removed `const missing = …` and left `unresolved: missing` at two sites, so the blocked-path return threw `ReferenceError: missing is not defined` and the run died with no report after 7 agents and 510k tokens. Neither S63 nor S64 could see it — S63 pins that the *replacement* exists and S64 pins that two removed *phrases* are absent, and a dangling identifier is neither. No probe could see it either: probes exercise preflight only, and this line is reachable only after the implement phase. When a change deletes an identifier, ban the identifier's readers, not just its former behaviour. | test: test/verification-registry.test.mjs |
| S65 | `$F` | `grep -c "SECONDARY_CHECKS" $F` | ≥2 — the block's definition plus the gate prompt site that interpolates it. **Plus the spread: at least 2 distinct top-level declarations read it.** A count of mentions cannot tell 2 interpolations spread across 2 prompts from 2 inside one; the spread can, and it is executed. Which prompts they are is not mechanically distinguishable — the prompts are assembled through intermediate constants — so no row claims to name them. | req #34 | The gate verifying the primary build scope alone, so a second scope with its own tests is never checked by the run that reports on it. Observed 2026-08-10: an implement agent ran the frontend suite green at its own commit, a rework agent then changed frontend sources, the gate re-ran the backend only and reported green, and the ticket closed `Done` over two red vitest cases. Every number in that report was true; the join was not. The same silent-drop shape S10 and S40 defend against for `WAIT_POLICY` and `DOCKER_POLICY`. | test: test/verification-registry.test.mjs |
| S66 | `$F` | `grep -cE "^const gatePrompt = " $F` | exactly 1 — the gate prompt is declared **once**, in the script's `const` idiom (pin the declaration, not a call — the `mergeGate(` / `withBuildSlot(` lesson) | req #34 | The round-1 gate and the post-rework re-gate regenerating as two hand-written prompts. They drift, and the drift is invisible from either one's output — the site that gets forgotten is the re-gate, which is the one running over code no reviewer has seen since it changed. One declaration makes divergence unspellable. | test: test/verification-registry.test.mjs |
| S67 | `$F` | `grep -c "gatePrompt" $F` | ≥3 — the declaration plus both `agent()` call sites: the red-gate loop's round and the post-rework re-gate | req #34 | S66 passing over a constant only one site actually uses, so the re-gate silently runs something else (or nothing). The ban and the pin only mean something together — the same pairing as S46/S47 and S52/S53. | test: test/verification-registry.test.mjs |
| S68 | `$F` | `grep -c -- "-1 means the frontend checks were SKIPPED" $F` | ≥1 — the pinned sentinel description on the profile's skippable secondary check | req #34 *(profile)* | The secondary total regenerating as a nullable or omitted field, which re-opens for the second scope exactly the information-free hole S25 closed for the first. "We did not check that scope" must be a thing the run states, not a field it leaves blank. | test: test/verification-registry.test.mjs |
| S69 | `$F` | `grep -cE "^const GATE_MEASUREMENTS = .*'frontendTotal'" $F` | exactly 1 — the secondary total is one of the measurements `mergeGate` watches for a drop | req #34 *(profile)* | The secondary total being reported but excluded from the re-gate merge, so a post-rework run that skipped the frontend checks overwrites a real number with a sentinel and `measurementDrops` says nothing. The drop detector is the only thing standing between a degraded re-gate and a report that reads as full coverage. | test: test/verification-registry.test.mjs |
| S72 | `$F` | `grep -cE "^const resilientAgent = " $F` | exactly 1 — the sleep-tolerant wrapper is declared **once**, at script level, in the arrow idiom (pin the declaration, not a call — the `mergeGate(` / `withBuildSlot(` lesson) | req #35 | The retry regenerating as a `try`/`catch` copied around the call sites, which is the shape that drifts: the site that gets forgotten is whichever one was added last, and its throw still escapes and kills the run. One declaration is also what makes S73's ban expressible at all. | test: test/verification-registry.test.mjs |
| S73 | `$F` | `grep -c "await agent(" $F` | exactly 1 — the **only** raw `await agent(` in the file is the one inside `resilientAgent`; every other site calls the wrapper | req #35 | A call site bypassing the wrapper. This is the failure that cannot be seen from the file's shape — a bare `await agent(...)` reads exactly like a wrapped one, works perfectly in every run where nothing stalls, and kills the run the first time the machine sleeps on that particular phase. The pin (S72) and the ban (S73) only mean something together, the same pairing as S46/S47 and S66/S67. | test: test/script-invariants.test.mjs |
| S74 | `$F` | `grep -cE "^const AGENT_STALL_RETRIES = 8\b" $F` | exactly 1 — the profile's calibrated tolerance, as one named script-level constant | req #35 *(profile)* | The retry count regenerating as a literal inside the wrapper, or silently as some other number. The tolerance is the one figure an operator tunes after a run dies short of their commute, and a value that cannot be found cannot be tuned. Bound to `concurrency.stallRetries` — a port that leaves this at 8 has guessed, not calibrated. | test: test/verification-registry.test.mjs |
| S75 | `$F` | `grep -c "stallRetriesUsed" $F` | ≥2 — the run-level accumulation and the report's `verification` block | req #35 | The wrapper absorbing stalls in silence. A run that swallowed six of them and finished two hours late looks exactly like one that never stalled, so the ledger records nothing and the operator never learns their machine slept. This is the same silent-drop shape S59 defends for seam coverage: a mechanism that works invisibly must still say that it worked. | test: test/verification-registry.test.mjs |
| S81 | `$F` | `grep -c -- "npm ci --ignore-scripts" $F` | ≥1 — the third scope's dependencies are installed **without** running its lifecycle scripts | req #23 *(profile)* | The gate downloading a browser to satisfy a typecheck. That scope's `node_modules` (the third entry in the profile's `build.secondaryChecks`) is git-ignored and therefore absent in every fresh worktree, and that module's `postinstall` is `playwright install chromium` — so a plain `npm ci` sends the gate to a browser CDN and writes into a user-level cache shared with every other checkout on the host (890 MB as measured). The gate runs `tsc` and `eslint`; neither launches a browser. Registered the day after S80 was, because S80 pins that the *command* reaches the prompt and says nothing about what it costs to make that command runnable — a check can be present, correct and quietly expensive. | test: test/verification-registry.test.mjs |
| S78 | `$F` | `grep -c -- "-1 means the test-automation checks were SKIPPED" $F` | ≥1 — the pinned sentinel description on the second skippable secondary check | req #34 *(profile)* | The third scope's total regenerating as a nullable or omitted field, re-opening for `test-automation` exactly the hole S25 closed for the integration tests and S68 for the frontend. Third instance of the same rule, which is the point: a project grows scopes, and each one arrives needing its own "we did not check that" to be sayable. | test: test/verification-registry.test.mjs |
| S79 | `$F` | `grep -cE "^const GATE_MEASUREMENTS = .*'testAutomationChecks'" $F` | exactly 1 — the third scope's total is one of the measurements `mergeGate` watches for a drop | req #34 *(profile)* | The scope being reported but excluded from the re-gate merge, so a post-rework round that skipped it overwrites a real number with a sentinel and `measurementDrops` says nothing. Separate row from S69 per the one-signal rule: a count over an alternation could not say which of the two totals was present. | test: test/verification-registry.test.mjs |
| S80 | `$F` | `grep -c -- "npx tsc --noEmit" $F` | ≥1 — the test-automation typecheck actually reaches the gate prompt | req #34 *(profile)* | `SECONDARY_CHECKS` naming the scope without carrying a runnable command, which reads as coverage in the block and buys nothing at the gate. Found by a merge, not by this registry: COMP-412 added a Playwright journey, two page drivers and a helper to `test-automation`, and no round of the gate ever compiled any of it. It happened to be clean; the frontend, in the same position one ticket earlier, was not. | test: test/verification-registry.test.mjs |
| S82 | `$F` | `grep -cE "^const READONLY_SCOPES = " $F` | exactly 1 — the ownership fence is one script-level constant, not prose repeated per prompt | req #36 *(profile)* | The fence regenerating as three hand-written paragraphs that drift, which is the same failure S66 pins for the gate prompt. The site that drifts is the one nobody re-reads, and here that is the rework prompt — the phase running under the most pressure to make one more thing pass. | test: test/verification-registry.test.mjs |
| S83 | `$F` | `grep -c "READONLY_SCOPES" $F` | ≥4 — the declaration plus **every** authoring prompt. **Plus the spread: at least 3 distinct top-level declarations read it.** A count of mentions cannot tell 3 interpolations spread across 3 prompts from 3 inside one; the spread can, and it is executed. Which prompts they are is not mechanically distinguishable — the prompts are assembled through intermediate constants — so no row claims to name them. | req #36 *(profile)* | A fence on some writing agents but not all, which is a fence on none. Three separate prompts in this script author code, and each is free to edit any file in the worktree — the same property that made req #34 necessary. Counting the sites, not just pinning the declaration, is what distinguishes a fence that is *installed* from one that merely *exists*; the S72/S73 pairing makes the same distinction for the stall wrapper. | test: test/verification-registry.test.mjs |
| S84 | `$F` | `grep -c -- "never make an equivalent change elsewhere" $F` | ≥1 — the fence tells a blocked agent to report, and bans both ways of routing around it | req #36 *(profile)* | An agent told only *don't*, which leaves it to pick between implementing the change somewhere it is allowed to write and dropping the requirement in silence. Both produce a ticket that closes over work nobody knows is missing, and the second is undetectable from the report. A prohibition without a prescribed alternative is an invitation to improvise. | test: test/verification-registry.test.mjs |
| S76 | `$F` | `grep -cE "^const successKeys = gateGreen \? " $F` | exactly 1 — close-out's success set is gated on the gate **verdict** as well as on `unlandedKeys`, derived in code rather than left to a prompt | req #21 | A ticket transitioned to the closed state over a gate that never went green. Observed 2026-08-11, run `wf_b231b7ae-f1f`: the post-rework re-gate ran out of turns mid-build and returned an honest incomplete red, `mergeGate` logged all four measurement drops — and close-out closed the ticket regardless, because `successKeys` read `live` minus `unlandedKeys` and nothing consumed the verdict. The generation was **faithful to req #21 as it was then worded**, which named only one of phase 6's two subtractions and carried a "regardless of gate colour" clause that reads, at speed, as *gate colour is not an input here*. This is the reads-as-coverage failure at its most expensive: not a number in a report, but a write to a tracker a human trusts. | test: test/close-out.test.mjs |
| S77 | `$F` | `grep -cE "^const runStatus = !gateGreen \? " $F` | exactly 1 — the run cannot report `'done'` over a red gate | req #21 | The report's own status contradicting its `verification` block two fields away. The same run returned `status: "done"` beside `green: false`, `buildLine: "BUILD IN PROGRESS"` and four recorded measurement drops. A reader who trusts the status never reaches the evidence — and the narrative agent, which *was* honest about it, is prose nothing downstream reads. Separate row from S76 because closing the right set and reporting the right status are two distinct consumers of the same verdict, and a generation can get either one alone. | test: test/close-out.test.mjs |
| S85 | `$F` | `grep -c -- "target/surefire-reports" $F` | ≥1 — the gate prompt names the **directory** the unit total is read from, beside the field it fills | req #37 *(profile)* | Two required fields fed by two tiers that print `Tests run:` identically, distinguished in the prompt only by the words "unit" and "integration". Observed twice, in two different agent roles: `wf_966255b5-5c1`'s two gate agents assigned the pair to opposite keys, and `wf_156742e6-630`'s implement agent reported the failsafe total as "unit/DB tests" and omitted the 680-test surefire tier. Neither run lost a test; both produced a report that reads as a collapse. Pinned as the path rather than as prose about tiers, because the path is the only part an agent cannot mis-map. | test: test/verification-registry.test.mjs |
| S86 | `$F` | `grep -c -- "target/failsafe-reports" $F` | ≥1 — and the integration total names its own directory, so the pair is disambiguated at both ends | req #37 *(profile)* | Naming one path and not the other, which leaves the ambiguity exactly where it was: an agent that knows where the unit total lives still has to guess that the other number is the one from somewhere else. Separate row from S85 because a generation can carry either path alone, and the failure needs both to be closed. Negative-controlled together with S85 against a scratch prompt naming the two tiers by name only. | test: test/verification-registry.test.mjs |
| S87 | `$F` | `grep -c -- "never transition it past the claim" $F` | ≥1 — the implement prompt states the prohibition, not just the claim command | req #38 | An agent that has just finished building, holding the authority to advance its own ticket. Observed 2026-08-11, `wf_156742e6-630`: the run aborted at Integrate with no gate, no review and no close-out, and the ticket was nonetheless in the review-handoff state carrying the implement agent's self-measured "green" numbers — one of them false. Pinned as prompt text rather than as the absence of a transition call, because absence is what a generation drops silently; a sentence that must be present is a thing a check can see. Negative-controlled against a scratch prompt that carries the claim command and no prohibition — the shape that shipped. | test: test/verification-registry.test.mjs |
| S88 | `$F` | `grep -cE "^const trackerBlocked = " $F` | exactly 1 — the blocked write is one script-level helper, not a sequence re-authored per call site | req #39 | Two hand-written write sequences that drift, with the drift landing in the path that runs least often. Note the shape of the bug this closes: the abort report was *already correct* — `wf_24580811-fd1` named the surviving branch, the worktree and how to resume — and none of it reached the ticket, because the only code that writes to a tracker lived in a phase the abort returns before. Pinned on the declaration **and** on its call sites (S89), for the reason S82/S83 are a pair. | test: test/verification-registry.test.mjs |
| S89 | `$F` | `grep -c "trackerBlocked(" $F` | ≥2 — **both** consumers: close-out's blocked bucket and the abort path. Two, not three: an arrow declaration reads `const trackerBlocked = (keys…`, which this pattern does not match, so every hit is a call site | req #39 | A helper that exists and is called from close-out only, which is the state that shipped and reads as coverage: the function is there, a row on its declaration is green, and an aborted run still leaves its ticket silent. Counting call sites is what distinguishes a write that is *wired* from one that merely *exists* — as S83 does for the fence and S72/S73 for the stall wrapper. The off-by-one in the expectation is not hypothetical: it was **found by negative-controlling this row**, and it is COMP-438's `grep 'mergeGate('` trap exactly. Do not "correct" the 2 to a 3 without re-reading how the helper is declared. | test: test/verification-registry.test.mjs |
| S60 | `$F` | `grep -c "seamFollowUps" $F` | ≥2 — the derivation from the verdicts and the spread into `followUps` | req #32 | A mismatch verdict landing nowhere a human reads, or — the worse direction — being routed as a `mustFix` instead. `mustFix` goes to a rework agent, then to an independent audit, and a finding the audit cannot locate holds the ticket open on a green gate (req #21); a seam mismatch is a redesign judgement a rework agent can rightly decline, so that path would block close-out on tickets that prove their checklist. This row pins the reported end of the classification req #32 argues for. | test: test/verification-registry.test.mjs |
| S90 | `$F` | `grep -c "label: 'lsp-probe'" $F` | exactly 1 — one language-server probe agent per run, spawned after the banner and before phase 1 | req #41 *(profile)* | The probe multiplying into a per-ticket cost. Folded into the resolve agent it would run once per ticket and yield N verdicts of which the run logs one, which is both wasted spend and a verdict nobody can attribute; the label is pinned as run-scoped precisely so a count of 1 distinguishes the two shapes. A count above 1 is the failure, and it is the shape a generation reaches for naturally, because every other early agent in this script is per-ticket. | test: test/verification-registry.test.mjs |
| S91 | `$F` | `S=$REPO/$(profile skills.codeNavigation); H=$(sed -nE "s/^const PROBE_SECTION = '(.*)';$/\1/p" $F); test -n "$H" && grep -qF "## $H" $S && echo PINNED` | prints `PINNED` — the script declares the probe-section constant **and** the skill still contains that exact heading | req #41 *(profile)* | A cross-file reference by name, with nothing on either side to say the other exists. Two failures, one row: the script paraphrasing the probe instead of pointing at it (a second source of truth only a rebuild can correct, and a paraphrase reliably drops the cross-check — leaving "did it answer", which is precisely what the trap passes), and the skill's heading being renamed by someone who has no reason to know a generator quotes it. Deliberately written to **derive** the string rather than pin it, so this registry holds no copy of the heading: `test -n` is the positive control, because an absent constant yields an empty `$H` and `grep -qF ""` matches every file — a row that would otherwise report clean over a script with no reference in it at all. Profile-dependent for the skill path, not for the heading. **AFK-88:** the skill NAME is now a profile slot (`navSkill`) and may be `null`, meaning the project has none — this row applies to a profile that declares one, and a profile that does not declares it by name rather than sending its agents to a reference that resolves nowhere. | test: test/code-navigation.test.mjs |
| S92 | `$F` | `grep -c "Language servers ·" $F` | ≥1 — the per-language verdict reaches the narrator beside the run banner | req #41 *(profile)* | A run that used no language server being indistinguishable, afterwards, from one that used a broken one. The verdict is the only artefact that answers "what did this run actually have", and unlike the gate's numbers nothing downstream consumes it — so an unlogged verdict is not merely unreported, it is unrecoverable. | test: test/code-navigation.test.mjs |
| S94 | `$F` | `grep -c "PROBE_SECTION" $F` | ≥4 — the declaration plus **every** prompt that points at the probe section. **Plus the spread: at least 3 distinct top-level declarations read it.** A count of mentions cannot tell 3 interpolations spread across 3 prompts from 3 inside one; the spread can, and it is executed. Which prompts they are is not mechanically distinguishable — the prompts are assembled through intermediate constants — so no row claims to name them. | req #41 | A constant that is declared and interpolated once, which leaves the other two prompts either silent about the probe or carrying a hand-written paraphrase of it. S91 proves the reference is *correct*; this proves it is *wired*, the same distinction S83 makes for the fence and S89 for the blocked write. Counting the constant rather than the heading text is what makes the pair sound: a paraphrase raises no count here, so a generation cannot satisfy this row by spelling the string again. | test: test/verification-registry.test.mjs |
| S93 | `$F` | `grep -nEi -e "language server" -e "lsp" $F \| grep -Ei -e "throw" -e "abort" -e "blocked" -e "green: false"` | no output — no failing path anywhere references a language server | req #41 | A run dying because an optimisation did. This is the half of req #41 a generation drops silently: the positive half is visible as prompt text and its absence is obvious on a read, whereas a probe wired into a preflight throw or an `abort()` path looks like diligence and only shows itself on the first host without a server installed. Written as a shell pipe between two commands, per the pattern-form convention, and deliberately case-insensitive — `LSP`, `Lsp` and `lsp` all occur in generated prose. | test: test/code-navigation.test.mjs |

## Self-check registry

The harness also checks itself. Every P- and S-row asserts over the generated
script; an M-row asserts over **this registry file**. `$R` is
`.claude/skills/build-afkbuild/reference/verification-checks.md`. Run the M-tier
with the structural tier — it is the same free grep, and a registry that has
drifted makes every result below it worth less. An M-row has no generation
requirement behind it — it defends nothing in `AfkBuild.js` — so its **Defends**
column names the registry convention it enforces instead.

| # | Subject | Command | Expect | Defends | Retires | State |
|---|---------|---------|--------|---------|---------|-------|
| M1 | `$R` | `ESC=$(printf '\134\134\134\174'); grep -nE -e "[^ ]${ESC}" -e "${ESC}[^ ]" $R` | no output — every escaped pipe in this file is a shell pipe, spelled with a space on each side | the pattern-form convention below | An escaped pipe used as a regex alternation: `grep -E` reads the escape as a *literal* pipe, the pattern matches nothing, and the row reports clean against the exact violation it names. Four rows sat in that state (S2, S17, S21, S24) and a fifth (S3) carried a dead alternation beside a working shell pipe — all five reported "no output — clean" for as long as they existed. The row builds its own pattern with `printf` (octal `\134\174` is backslash then pipe) so it contains no escaped pipe anywhere and cannot flag itself. Brace `${ESC}`: unbraced, zsh reads `$ESC[^ ]` as an array subscript and the grep dies on a math-expression error. | test: test/registry-completeness.test.mjs |

## Porting and the harness (what an all-green pass does and does not prove)

The registry doubles as a checklist for porting AfkBuild to another repository —
regenerate against the new profile, run the pass, and the failures are the work
list. **Only half of it works that way, and the other half fails silently in the
direction that reads as success.**

- A row expecting **at least N matches** (S8, S11, S14, S15, S31, S41, S47, …)
  goes **red** when the thing it pins is gone. That is exactly the behaviour a
  porter wants: the row names a construct the new profile has not supplied yet,
  and the failure is the to-do item.
- A row expecting **no output** (S1, S2, S3, S7, S17, S21, S24, S35, S43, S44,
  S46, S50) goes **vacuously green** when the construct it bans no longer exists
  anywhere in the ecosystem. S43 bans a kill-by-port spelling; a project with no
  containers was never going to emit one. S17 bans a retired worktree-prep
  trigger that only ever existed here. S1 bans a retired branch form from this
  project's history. Each of those rows reports "clean" while watching nothing.

**So an all-green pass in a new repository supports a narrower claim than it
appears to.** It says: every construct the harness can count is present, and every
banned construct is absent. It does **not** say the bans are doing any work — a
ban whose subject cannot occur is indistinguishable, in the output, from a ban
that caught something. The porter reading the pass sees N rows green and infers N
rows of coverage; the true number is the counting rows plus however many bans
remain applicable, which the output does not distinguish.

This is the same failure the registry has hit five times from the inside (see
*Registering a new check*): a row that reads as coverage and is not. Porting is
simply the version of it that arrives all at once, across a dozen rows, in a
repository where nobody yet knows which is which.

**What to do about it, since a grep cannot tell you:**

1. **Each profile's *Verification bindings* table names its own rows.** A row a
   profile cannot bind is **struck** in that table, explicitly, rather than left to
   pass on nothing. Striking is the record that a reader needs; a silently green
   row is not.
2. **Report struck rows in the pass**, by number, with the reason. "43 of 71 rows
   carried across; 28 struck (12 counting, 16 bans)" is a statement a reader can
   act on. "71/71 green" over a struck registry is not.
3. **A ban worth keeping in a new repository needs its own negative control.**
   The precondition below applies to a ported row exactly as to a new one: write
   the violation, see the row go red, then see it go green. A ban that has never
   been observed to fail *in the new repository* has demonstrated nothing there,
   whatever it demonstrated here.
4. **A ban whose subject cannot occur is retired, not carried.** Keeping it costs
   a green row that means nothing and implies a hazard the project does not have.
   The *Retires* column is the test: if the named failure cannot happen anymore,
   the check is the thing to change.

## Registering a new check

One row, in the tier that can reach the behaviour. Prefer a probe; fall back to
structural; use the M-tier when the subject is this registry rather than the
script.

**Seven cells, and four of them are checked mechanically.** State the row's
subject (`$F` or `$R`) in its own cell; give it a runnable form — a shell command
naming that subject, or, for a probe, the args a reader lifts into the
invocation; write **Expect** in one of the four recognised forms (`no output …`,
`≥N …`, `exactly N …`, or a statement that the count is not pinned); and give it
a State. Then update the **Inventory** counts. `npm test` reports each of these
by name if you miss one — none of them is a review convention.

**A prose claim gets no row; the code fact under it does.** Some requirements are
statements *about* the workflow rather than text in it — "worktree isolation covers
files only", "a gate re-runs a known non-defect red once before believing it". A
grep cannot reach those: worded loosely it always passes, worded tightly it fires
on a harmless reword, and either way it reports on phrasing rather than conduct. So
carry the claim as prose in the spec, find the **code fact** it rests on, and check
that. COMP-444 is the worked example — its four guarantees are prose, and the one
row it registered (S45) counts `isolation:` options, which is the guarantee about
the working directory expressed as something the script either does or does not do.
A row that could only ever have passed is worse than no row: it reads as coverage.

**No row can verify a judgement; pin the machinery around it instead.** Some
requirements land as an agent's opinion — whether the tests sit at the named
seams, whether a finding is real. A grep cannot reach the opinion, and a row
written as though it could is the reading-as-coverage failure in its purest form.
What a row *can* reach is everything surrounding the judgement: that the prompt
asks the question (S56), that the schema carries the answer and something reads
it (S58), that the report surfaces it and names the set it covers (S59), that the
answer reaches the right consumer (S60), and — the load-bearing one — that the
run **cannot claim a judgement it did not make** (S55, S57). Req #32 is the
worked example: the check itself is a reviewer's opinion, and the six rows behind
it assert only that the opinion is asked for, recorded, routed, and never
fabricated for a ticket the check skipped.

**Operating documentation gets no row either — the rule is the entry.** The
runbook and the general-lessons file (COMP-464) are prose about how to run and
check a run. A grep can confirm a file exists or that a heading is spelled a
certain way; it cannot confirm the sentences are *true*, which is the only
property that matters and the only one that decays. Such a row would pass from the
day it was written until long after the document went stale, reading as coverage
of exactly the drift it cannot see. The honest entry is the standing rule: **when
a run teaches something these documents assert, correct the document in the same
change** — and, for the retired rules specifically, keep one copy, because two
copies of an operating rule drift and the drifting one is invisible. The same
periodic human re-read that catches upstream skill drift catches this.

**A check can reach what AfkBuild says about itself, never what a file outside
this repository says.** The mattpocock skills are a marketplace plugin that
updates in place; their content has already moved under prompts that described it
(COMP-460). So a row may assert that the generated prompt states a rule itself
(S47, S49, S50) or does not delegate one (S46, S48) — those are facts about `$F`.
No row may be written as though it detects the *next* upstream change: the change
lands with no commit here, so the grep would sit green through it and the row
would read as coverage of exactly the gap it cannot cover. Detecting that drift is
a periodic human re-read of the four `SKILL.md` files against the spec, recorded
as the standing rule in the spec's *AFK setup*, not a row here.

**Precondition: negative-control it, or do not register it.** A check is
registered only after it has been *observed to fail* against a deliberate
violation. Write a scratch file containing the exact thing the row names, run the
row's command against it verbatim — copied from this file, not retyped — and see
it go red. Only then run it against the real target and see it go green. Red
before green is what distinguishes a check from a comment: a check that has only
ever been seen passing has demonstrated nothing, because a check that *cannot*
fail also passes.

This is not hypothetical diligence. Three registered checks have shipped wrong in
a way that reads as passing:

1. A total count over an alternation, where a count of 0 proves neither branch
   matched rather than the one the row named (COMP-441).
2. `grep 'mergeGate('`, which missed the arrow-function declaration
   `const mergeGate = (standing, next) =>`, leaving the helper unchecked
   (COMP-438).
3. Five rows whose alternation reached `grep -E` as a literal pipe and matched
   nothing at all (COMP-459).
4. A field defined in a schema, described carefully, requested in a prompt — and
   read by nothing (COMP-460, `seamsInferred` / `seamFindings`). This is now a
   recurring shape here: COMP-438's gate gathered evidence the verdict then
   ignored, and this ticket exists because review classifies refactoring findings
   it never applies. Asking an agent to fill a field you drop is worse than not
   asking, because the prompt makes a promise the workflow does not keep and the
   agent has no way to know. **When a change adds a schema field, register the
   row against its consumer, not its declaration** — and negative-control by
   deleting the consumer, not by inventing a violation.
5. A row pinning a claim its author never traced (COMP-460). S50 was first
   written as `grep -c "refactoring happens in the workflow's Review phase"`,
   ≥1 — negative-controlled correctly, red before green, and **asserting
   something false about the workflow**: review files a refactoring finding
   `niceToHave`, only `mustFix` reaches rework, and `niceToHave` ends in
   `followUps` unapplied. The check worked perfectly and would have held a wrong
   instruction in the prompt for as long as it existed. Negative-controlling a
   row proves the grep can fail; it says nothing about whether the sentence is
   true. **Before pinning a claim about the workflow's own behaviour, trace it in
   the code** — the classification, the filter, and the consumer — the way you
   would verify a bug report.

6. A **report field** derived from the precondition instead of from the answer
   (COMP-461, caught in review before it landed — by a reader, not by a row).
   `seamPlacementCheckedTickets` first read `live.filter(t => seamsAgreedFor(t.key))`:
   agreed seams are what makes a ticket *eligible* for the check, so on a
   `no-review` run — where every verdict correctly falls through to
   `notChecked` — the report would still have named those tickets as covered.
   The verdict and the coverage line, one field apart, would have contradicted
   each other. Every other part of that requirement closes its escape hatch in
   code; this one closed it with prompt text, in the ticket written to stop
   exactly that. **When a field reports what a run examined, derive it from the
   answers received, never from who was eligible to answer** — and register the
   row against the derivation, which is what S61 now pins.

The original twelve rows were reported as negative-controlled when the harness was
built (COMP-437). S2 is one of the twelve and was in state 3 from the first
commit, so that report was made without the evidence. Do the run; record it.

Fill every column:

- **Args / Command** — exact and runnable, no paraphrase.
- **Expect** — the precise substring or count, so pass/fail is not a judgment call.
- **Defends** — the numbered spec generation requirement. A check with no
  requirement behind it has nothing to defend; add the requirement to
  `afkbuild-spec.md` first. An M-row is the one exception: it defends a registry
  convention, because the spec governs the script, not this file.
- **Retires** — the failure mode, concretely. This is what lets a future
  maintainer tell a real violation from a harmless refactor: if the named failure
  cannot happen anymore, the check is the thing to change.

A new probe needs its throw declared in the spec's *Preflight* section and pinned
in generation req #18, or the next regeneration is free to reword the message out
from under it.

### Pattern form: one `-e` per branch, never an alternation

**Write every alternative as its own `-e` pattern. A pattern in this registry
contains no pipe character.** S35 and S2 are the exemplars:

```
grep -nE -e 'config user\.' -e '\-\-author' -e 'AUTHOR_NAME' -e 'AUTHOR_EMAIL' $F
```

The reason is the markdown table. A pipe inside a table cell must be escaped to
survive the row, and the escape is then **ambiguous**: read from the rendered
table it is an alternation, read from the raw file it reaches `grep -E` as a
literal pipe and matches nothing — silently, reporting clean. The escape is only
unambiguous as a **shell pipe between two commands** (`… $F \| grep -v …`, as S1,
S3 and S5 use it), because de-escaping yields a pipe either way. Repeated `-e`
patterns are an alternation with no pipe anywhere, so the ambiguity never arises.
M1 enforces this over the file.

**One signal per row still applies, and it decides how many rows you need.** A
*count* over several `-e` patterns is unsound — a total of 3 does not say which
branch contributed, and a total of 0 says only that no branch matched, not that
the branch you care about did not. S32 exists as a separate row from S31 for
exactly this reason. A *no-output* expectation is sound over any number of
branches: nothing printed proves every branch absent, individually. So keep a
no-output row as one row across all its patterns (S2, S17, S21, S24, S35 are each
one row), and split a counting row per branch.

**Gotcha when running the structural tier:** the repo's `block-dangerous-git` hook
matches on `git` followed by `push` anywhere in a Bash command, so a grep pattern
naming both trips it. Keep those patterns in separate calls and omit the word
`git` from the pattern itself — S3 above is already written this way.
