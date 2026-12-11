---
name: code-navigation
description: >-
  Resolve symbols with the installed language servers (jdtls for Java,
  typescript-language-server for Vue/TS) instead of grepping. Use before a
  rename, before changing a seam or SPI, when locating a symbol's callers or
  implementations, or when about to read a whole file to find one declaration —
  and to verify a server actually resolved the project before trusting its
  answer, because jdtls fails silently with a confident undercount. Also
  documents the known false-diagnostic signatures, including reports about files
  under `.claude/worktrees/` belonging to other sessions.
---

# code-navigation — prefer the language servers, but verify they resolved the project

Two language servers are installed on this machine and reachable through the
harness `LSP` tool. Used well they beat grep on accuracy and on context budget.
Used naively they hand you a **confident wrong answer** — jdtls returns an
undercount rather than an error when it has not imported the Maven project, and
the tell is invisible to an agent. Read *Verify it resolved the project* before
acting on any Java answer.

Everything here is advisory. **No server is ever a hard dependency**: if one is
missing or unhealthy, fall back to grep and file reads and carry on. Nothing in
this repository fails because a language server was unavailable.

## What is installed, and what the tool can do

| | Server | Version | Notes |
|---|---|---|---|
| Java | `jdtls` (nix `jdt-language-server`) | 1.58.0 | driven by the official `jdtls-lsp` Claude Code plugin |
| TypeScript / Vue | `typescript-language-server` | 5.3.0, with `typescript` 5.9.3 | |

Both are on `PATH` and the harness picks them up with **no `settings.json`
entry** — there is no `"lsp"` key anywhere, and none is needed.

The `LSP` tool exposes exactly these operations: `goToDefinition`,
`findReferences`, `hover`, `documentSymbol`, `workspaceSymbol`,
`goToImplementation`, `prepareCallHierarchy`, `incomingCalls`, `outgoingCalls`.
Every call takes `filePath` plus a 1-based `line` and `character`;
`workspaceSymbol` additionally needs a non-empty `query` (an empty one returns
nothing).

**There is no diagnostics operation.** That single gap is why the health probe
below exists: the server reports its own broken state as a diagnostic, and a
diagnostic is precisely what an agent cannot read.

> Do not shell out to `jdtls` to check anything — it has no `--version` that
> returns. `jdtls --version` starts a language server and blocks until killed.
> Probe through the `LSP` tool, never through Bash.

## When LSP beats grep

- **Before a rename** — `findReferences` on the declaration. Grep over an
  identifier catches comments, unrelated same-named symbols in other packages,
  and misses nothing only by catching far too much.
- **Before changing a seam, SPI or interface** — `goToImplementation` gives the
  real implementors; `incomingCalls` gives who depends on the method you are
  about to re-shape.
- **Instead of reading a whole file to find one declaration** — `documentSymbol`
  returns the outline for a fraction of the tokens. On a 600-line service class
  this is the single biggest context saving available.
- **Locating a type by name** — `workspaceSymbol` with the class name, rather
  than guessing at a path.
- **Reading a signature or Javadoc** — `hover`, instead of opening the file.

## When grep still wins

- Strings, config keys, `application.properties`, Liquibase changelogs, YAML,
  Markdown — no server indexes those.
- **Anything crossing the Java/TypeScript boundary.** A Quarkus endpoint
  consumed by an `asr-participant-portal` client is two servers with no shared index;
  neither one will follow the wire. Grep the path literal.
- Anything under `.claude/`, `docs/`, or the generated `AfkBuild.js` — text, not
  a project. That includes the sibling checkouts under `.claude/worktrees/`; a
  diagnostic about one of those is noise, not a finding (see below).
- Establishing a **count** you intend to rely on. See the next section: a grep
  count is the ground truth a language-server answer is checked against, not the
  other way round.

## Verify it resolved the project

> **Pinned heading — referenced by the AfkBuild spec. Do not rename it alone.**
> The exact text of this heading is the value of the AfkBuild profile slot
> `skills.codeNavigationProbe`
> (`.claude/skills/build-afkbuild/reference/profiles/cncl-bdi.md`), from which
> generation requirement #41 puts it into the generated workflow as the constant
> `PROBE_SECTION`, so the probe, implement and review prompts point here instead
> of paraphrasing what follows. Registry row **S91** reads that constant back out
> of `AfkBuild.js` and asserts this file still contains it — so a rename shows up
> as a failed check, but only at the next `/build-afkbuild`, which may be months
> later. **Rename this heading and the profile slot in the same commit.**

**"Responded" is not "resolved the project."** Measured on this repository
2026-08-13, on branch `integration/COMP-419-base`: `findReferences` on
`spi/Criterion` returned **2 references in 1 file**, where 9 files under
`asr-service/src/main/java` mention the type. No error, no warning — just a
number that looked like an answer. The Maven project had never been imported, so
every query was being served from a bare syntax tree.

The only tell the server emits is a diagnostic (`Criterion.java is a non-project
file, only syntax errors are reported`, alongside wholesale `The import jakarta
cannot be resolved`). The `LSP` tool has no diagnostics operation, so **an agent
structurally cannot see it**. Cross-checking is not belt-and-braces here; it is
the sole detection method available.

### The probe

*(Part of the pinned section above — AfkBuild's `lsp-probe` agent is pointed at
these four steps rather than given a copy of them. Editing the steps is free and
expected; renaming the parent heading is what breaks the reference.)*

Once per session — or once per AfkBuild run, not once per agent:

1. Pick a type that is **declared in the module you are about to change** and
   referenced from at least a few other files.
2. `LSP findReferences` at its declaration; count the distinct files.
3. `grep -rl '<Identifier>' <module>/src/main/<lang>` ; count the files.
4. Compare **orders of magnitude**, not exact numbers — grep legitimately
   over-counts (comments, unrelated same-named symbols) so LSP being somewhat
   lower is normal and healthy. LSP landing *far* below grep, or at 1 file when
   grep finds many, means unresolved.

**Verdict handling:**

- Healthy → prefer LSP for that language for the rest of the session.
- Unresolved → treat that server as **absent**. Do not retry it per call; fall
  back to grep-and-read and say so in any report you write.
- Crashed → **repairable, and not the same as absent.** `LSP server
  plugin:jdtls-lsp:jdtls crashed with exit code 13` does not mean jdtls is
  missing or unhealthy — the server is fine and one workspace's saved Eclipse
  state is corrupt. Match it against a log line, not a remembered signature: in
  `~/Library/Caches/jdtls/jdtls-<sha1 of basename(cwd)>/.metadata/.log`,
  `SaveManager.restore` raises `ObjectNotFoundException: Tree element
  '/jdt.ls-java-project/…' not found`, so `org.eclipse.core.resources` never
  starts, so `org.eclipse.jdt.core` never starts, and Equinox aborts as 13. Find
  the directory with
  `echo -n "$(basename "$PWD")" | shasum | cut -c1-40`.
  REPAIR BEFORE YOU RE-PROBE, exactly as AFK-10 has you delete a truncated jar
  before re-running: `rm -rf` that ONE data directory, then probe again. It is
  per-workspace — the other cached workspaces on the host stay healthy, so
  delete only the one whose hash matches. Re-probing without deleting it fails
  identically every time: on this checkout it went unrepaired across at least
  four runs between 2026-08-19 and 2026-09-03 and was still failing 2026-09-18,
  every one of them correctly reporting `absent` and none of them saying it was
  the same one-command fix each time. Reporting `absent` is honest but it is not
  the whole finding — say the workspace was corrupt and whether you cleared it.

**Separate verdicts per language, always.** In the same session that jdtls was
answering from a syntax tree, `typescript-language-server` resolved
`documentSymbol` on `asr-participant-portal/.../lib/requestMarkers.ts` correctly on the
first call. One healthy server vouches for nothing about the other. Probe the
languages a change actually touches, and record two verdicts.

**When to re-probe** rather than trust a stale verdict: after a `mvn clean` has
run concurrently (repeated `clean` wipes the `target/` directories the cached
classpath points at), and after a period of heavy CPU load. Both were live when
the failure above was measured and neither was confirmed as the cause — so
re-probe rather than reason about which it was.

## Stay at the repository root

The jdtls data directory is keyed on **`sha1(basename(cwd))`** — the *current
directory*, not the project root. Two consequences, both costly:

- An agent that `cd`s into `asr-service` builds a **second** ~220 MB index
  instead of reusing the one it already has. Keep the working directory at the
  repository root.
- Rooting at a single module blinds you to the other one: rooted at
  `asr-participant-portal`, `OnboardingRequest` returns **0 hits**, because it lives in
  `asr-service`. The aggregator pom is what makes one root cover both modules.

Per-module scoping saves 6.8 s versus 8.1 s and 220 MB versus 225 MB — nothing
worth the blindness, because the cost is dominated by shared `~/.m2` jar
indexes either way.

## What it costs

- **1.9 s** warm to `ServiceReady`; 6–8 s cold; 24.5 s the very first time ever.
- **448 MB** peak RSS, and a **220–233 MB data directory per worktree**.
- `ServiceReady` is **not** "fully indexed" — background jar indexing continues
  after it, so a query issued immediately can still be thin.

Practical reading: probing is cheap enough to always do once, and too expensive
to do per agent. A fan-out across N worktrees pays the data directory N times.

## Do not commit the metadata

jdtls writes Eclipse metadata into the checkout — `.project`, `.classpath` and
`.settings/`, at the root and per module. On this machine they are ignored
globally (uncommented in `~/.gitignore_global`), but a fresh host is not
configured that way. **Check `git status` before committing** rather than
assuming; nothing of this belongs in the repository.

Pruning orphaned jdtls data directories is host maintenance, not agent work — it
belongs in the AfkBuild operating runbook under `docs/agents/`.

## Diagnostics about files under `.claude/worktrees/`

**Verdict: known noise, not a regression.** Observed 2026-09-12 from a session
working in `.claude/worktrees/docs+COMP-1040-attribute-module-decision`, with two
AfkBuild runs live on `integration/round-0` — `wf_8fe6be80-faf` (COMP-1055/1056)
and `wf_3af54f89-87f` (COMP-1057/1058).

**The marker to match on** — this string, verbatim, as the editor prints it:

```
<File>.java is a non-project file, only syntax errors are reported [16] (Java)
```

together with a path containing `.claude/worktrees/`. Roughly twenty files were
flagged this way across several bursts.

**The rule.** Any diagnostic on a file under `.claude/worktrees/` is about a
checkout that is **not the working tree**. During a concurrent run it is another
session's in-flight code; after one it is an unmerged branch. Either way it says
nothing about the tree you are working in. Do not chase it, and do not let it
into a report as a finding.

**Why the accompanying semantic errors look real.** They are not syntax errors,
which is what makes them convincing — but with no resolved classpath, unresolved
types degrade to `Object`, and classpath-less analysis of a perfectly valid file
then produces exactly these:

- `OnboardingFixturesTest.java:117` — `The operator + is undefined for the
  argument type(s) Object, int [536871072]`. The left operand's real type never
  resolved, so it reads as `Object`, and `Object + int` genuinely is undefined.
- `OnboardingRequestLegalEntityIdentifierJoinTest.java:94` — `The static method
  uniqueKvkNumber() from the type OnboardingFixtures should be accessed in a
  static way [603979893]`. An instance call on an unresolved receiver reads as
  static access.

Each error is the predictable output of analysing valid code without a
classpath. The `non-project file` marker is the tell: the server never imported
the file under a Maven project, so **nothing it reports beyond syntax carries
any weight**.

**Distinct from the two hazards above.** The silent undercount
(*Verify it resolved the project*) is the server answering **thinly** about your
files; the ecj false positives (*Not covered here, deliberately*) are it
answering **wrongly** about your files. Here it is answering about files that
are **not in your project at all**.

**Why this lives here and not in an AfkBuild profile slot.** Known non-defect
**reds** — build or test failures a run may treat as expected — belong to
`.claude/skills/build-afkbuild/reference/profiles/cncl-bdi.md`. This is a
language-server *diagnostic*, never a build red: it reaches an agent through the
harness rather than through the gate, and it is about the language server's view
of the tree, which is this skill's subject. The harness-side work is tracked
separately (AFK-322, AFK-323) and changes nothing here — the worktrees involved
belonged to runs that were still live, so pruning them cannot help. This entry
makes the signature recognisable, not absent.

## Not covered here, deliberately

- **Installing or configuring the servers** — see the README's *Working with AI
  agents* section. This skill assumes they are on `PATH`.
- **The AfkBuild preflight hook, its run-log line and the verification check** —
  those are generated orchestration and live in
  `.claude/skills/build-afkbuild/reference/afkbuild-spec.md` (COMP-556).
- **Build invocation, known non-defect reds, worktree preparation, test tiers** —
  these are AfkBuild **profile slots**. They are owned by
  `reference/profiles/cncl-bdi.md` and restating them here would split the source
  of truth and break the spec/profile seam.
- **ecj's own complaints.** jdtls surfaces two false-positive compile errors
  (`EnrichmentStepWriteConventionTest`, `QuarkusTestClassOrderingTest`, both
  `cannot convert from List<Class<capture#N-of ?>> to List<Class<?>>`; javac
  compiles them clean) and a permanent `pom.xml` marker from m2e running
  `spotless:check`. All three are diagnostics, so they never reach an agent
  through the `LSP` tool. Noted only so nobody investigates them twice. For the
  third false-diagnostic family — reports about files that are not in your
  project at all — see *Diagnostics about files under `.claude/worktrees/`*.
