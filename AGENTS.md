# AGENTS.md

## Project Context
- **Name**: Association Register (ASR)
- **Framework**: Basic Data Infrastructure (BDI)
- **Tech Stack**: See [`bdi-core/docs/arc42/09-decisions/00002-define-a-preferred-stack.md`](bdi-core/docs/arc42/09-decisions/00002-define-a-preferred-stack.md) — **Quarkus (Java 25 LTS), PostgreSQL, Keycloak**. The ASR portals are Vue 3 + TypeScript SPAs served by a Quarkus + Quinoa BFF, in two deployables: `asr-participant-portal` and `asr-admin-portal`, with shared code in `bdi-core/portal-shared/` ([ADR-00028](bdi-core/docs/arc42/09-decisions/00028-asr-portal-frontend-stack.md), [ADR-00033](bdi-core/docs/arc42/09-decisions/00033-split-admin-and-participant-portals-and-realms.md)).
- **Coding Standards**: See [bdi-coding-standards.md](bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md)
- **Domain**: Federated identity and onboarding for transport/logistics organizations.

## Guidelines & Best Practices
- **Glossary & naming**: the authority for naming and concepts is [`bdi-core/docs/arc42/12-glossary/bdi-and-ctn-glossary.md`](bdi-core/docs/arc42/12-glossary/bdi-and-ctn-glossary.md) (see [ADR-00004](bdi-core/docs/arc42/09-decisions/00004-naming-follows-glossary.md)). For day-to-day AI work, use the condensed [`bdi-core/docs/arc42/12-glossary/GLOSSARY.md`](bdi-core/docs/arc42/12-glossary/GLOSSARY.md); consult the arc42 sources on conflict or doubt.
- **ADRs**: Record architecturally significant decisions in the accountable owner's `09-decisions/` tree using the shared [`ADR-TEMPLATE.md`](bdi-core/docs/arc42/09-decisions/ADR-TEMPLATE.md). The repository-wide index is [`docs/arc42/09-decisions/README.md`](docs/arc42/09-decisions/README.md).
- **TDRs**: Store technical decisions in the owner's `09-decisions/tdr/` tree using the shared [`TDR-TEMPLATE.md`](bdi-core/docs/arc42/09-decisions/tdr/TDR-TEMPLATE.md). New TDRs use `TDR-CORE-NNNN`, `TDR-MARKETPLACE-NNNN`, or `TDR-INLANDBASE-NNNN`; the global index is [`docs/ai/adrs/README.md`](docs/ai/adrs/README.md).
- **Language**: English first for code and documentation.
- **PR stacks**: a stack whose hops catch up via merges must keep it that way — never GitHub's "Rebase stack" button, never a squash-merge of a stack member; both destroy recorded conflict resolutions or force a cascading rebase on every hop above. See [`bdi-core/docs/agents/pr-stacks.md`](bdi-core/docs/agents/pr-stacks.md).
- **AI Specifics**:
  - Be concise.
  - Explain *why* (intent) in commit messages.
  - **Every commit subject carries its Jira ticket**: `<type>(COMP-<n>[; extra]): <description>`, the sole ticket linkage (`.githooks/commit-msg` enforces the shape). The user supplies the `COMP-<n>`: **ask for it; never invent one.** A trivial chore that belongs under no current ticket gets a tiny Jira `Taak` tagged `chore` (via `acli-comp`), and its id.
  - **The branch name carries the same `COMP-<n>`**, e.g. `chore/COMP-99-bump-deps`; it is the default source for the subject scope.
  - Prefer anti-patterns (what to avoid) over general "good code" advice.
  - Commit messages name no AI author: no `Co-Authored-By` trailer, no "Generated with" footer.

## Agent skills

Running `/AfkBuild` unattended, and checking the result afterwards: [`bdi-core/docs/agents/afkbuild-runbook.md`](bdi-core/docs/agents/afkbuild-runbook.md). Read it before launching a run — it carries the pre-launch prerequisites, the post-run checklist, this repo's non-defect red signatures, and the operating rules that were retired.

Running SEVERAL tickets unattended in one session — where each run's review findings feed the next run: [`afkbuild-night-loop`](.claude/skills/afkbuild-night-loop/SKILL.md). A night is a loop, not a list.

The mattpocock/skills collection is an installed plugin: invoke it as `/mattpocock-skills:<name>`. **Before changing any skill, check where it comes from**: an installed plugin and a vendored copy (`atlassian-cli`, `AfkBuild.js` and the eight AfkBuild skills) are changed in their source repository and re-synced, never edited here; override their behaviour from a project skill, this file or `bdi-core/docs/agents/`. Which is which, what each AfkBuild skill is for, and how the skills chain: [`skill-workflow.md`](bdi-core/docs/agents/skill-workflow.md).

### Doc targets (grill-with-docs / domain-modeling)

Repo-specific doc targets for the doc-producing skills (owner-specific arc42 layout, `bdi-core/docs/arc42/12-glossary/GLOSSARY.md`, and the two-tier ADR/TDR conventions) live in the project skill [`.claude/skills/configure-grill-with-docs/SKILL.md`](.claude/skills/configure-grill-with-docs/SKILL.md) — loaded automatically when `grill-with-docs` or the `domain-modeling` it delegates to runs. Non-Claude-Code agents: read that file before generating docs.

### Domain docs

This is a layered repository with owner-specific documentation homes: [`bdi-core/docs/arc42/`](bdi-core/docs/arc42/README.md), [`bdi-marketplace/docs/arc42/`](bdi-marketplace/docs/arc42/README.md), and [`inlandbase/docs/arc42/`](inlandbase/docs/arc42/README.md). The root [`docs/arc42/README.md`](docs/arc42/README.md) is the repository-wide navigation index. See [`bdi-core/docs/agents/domain.md`](bdi-core/docs/agents/domain.md).

Infrastructure documentation and decisions are Inlandbase-owned: its glossary and TDRs live in [`inlandbase/docs/arc42/`](inlandbase/docs/arc42/README.md). Both [`infrastructure/`](infrastructure/CLAUDE.md) and [`infrastructure-ilb/`](infrastructure-ilb/CLAUDE.md) follow that shared owner home; neither subtree maintains a separate decision series.

### Issue tracker

Work is tracked in **Jira**, project COMP (`topsectorlogistiek.atlassian.net`), via **`acli-comp`** — never bare `acli`, which is not pinned to this site and fails with a misleading "Issue does not exist or you do not have permission to see it". See [`bdi-core/docs/agents/issue-tracker.md`](bdi-core/docs/agents/issue-tracker.md) for what this project does with the tracker, and the [`atlassian-cli`](.claude/skills/atlassian-cli/SKILL.md) skill for how `acli` itself misleads you.

**No `acli-comp` on this machine?** Create it rather than falling back to bare `acli`: [`issue-tracker.md`](bdi-core/docs/agents/issue-tracker.md) has the one setup command.

Agents create **only** `Taak` (Task) and `Subtask` items; **Epics, Stories, Bugs, and Functies are read-only** except for six narrow writes: attaching a `Taak`/`Subtask` under them (`--parent`), linking one to them (`workitem link create`), the add-only Fix Version write of `release.sh deploy --version`, the status roll-up of the `jira-status-rollup` skill, the explicitly invoked `/apply-refinement` skill's approved rewrite of the selected Story's description plus its original-description backup comment, and the explicitly invoked `/prepare-refinement` skill's refinement comments and 'Story point estimate' field on the selected Story. No other fields, comments, or work items are in scope for either refinement skill. The first two writes touch no human-owned field, the third touches only Fix Version (besides creating the release's Jira version, never releasing a planned one), and the fourth is limited to a status-roll-up comment and moving a Story to `Ready for Testing QA` — never further. See [`bdi-core/docs/agents/issue-tracker.md`](bdi-core/docs/agents/issue-tracker.md) (Read-only section). GitHub Issues are **frozen**: humans handle the open ones; create no new ones.

**Agent-written tickets follow one layout and are refined in place, never in a comment.** A TL;DR and a part for people come first, then the build contract (one Acceptance criteria list, one Seams section), the agent brief and a refinement log. AfkBuild builds from the description's criteria and seams only. This overrides the installed `triage` skill's "post an agent brief comment". See [`bdi-core/docs/agents/issue-tracker.md`](bdi-core/docs/agents/issue-tracker.md#every-agent-written-ticket-has-one-layout).

### Doc links

Every internal document reference — a `docs/...` path, an `ADR-000NN` or `TDR-OWNER-NNNN` citation — must resolve to a file
that exists; `DocReferenceLinkTest` fails the build when one does not. How to read a red, and how to accept a
reference that is deliberately not in this repository: [`bdi-core/docs/agents/doc-link-check.md`](bdi-core/docs/agents/doc-link-check.md)
(decision: [TDR-CORE-0046](bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0046-build-enforced-internal-doc-link-check.md)).

### Triage labels

Canonical five-role triage vocabulary (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`) applied as **Jira labels** on `Taak`/`Subtask` items, plus the AfkBuild operational label `help-wanted`. See [`bdi-core/docs/agents/triage-labels.md`](bdi-core/docs/agents/triage-labels.md).

- `ready-for-agent` on a leaf `Taak`/`Subtask` also implies status **Ready for dev** — the AFK signal.
- **Triage never touches Epics/Stories/Bugs** (read-only) and never runs over the frozen GitHub Issues.

## Frontend styling

Styling the portals (Vue templates, Tailwind classes, design tokens): follow the [`portal-styling`](.claude/skills/portal-styling/SKILL.md) skill ([TDR-CORE-0082](bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0082-portal-design-tokens-one-source-on-tailwinds-scale.md)).

## Test tiers

Before writing a test, pick its tier by **surface** — see [`bdi-core/docs/agents/test-tiers.md`](bdi-core/docs/agents/test-tiers.md) (authority: [ADR-00023](bdi-core/docs/arc42/09-decisions/00023-test-strategy.md), full standard in [coding standards §7.0](bdi-core/docs/arc42/08-crosscutting/bdi-coding-standards.md)).

Handing built work to the test engineer — the test Subtask, the `Blocks` links, and the `Test ready PO` status: [`bdi-core/docs/agents/test-handoff.md`](bdi-core/docs/agents/test-handoff.md).

**Frontend behaviour goes in tier 2 (vitest on a stubbed backend), never tier 4.** A new `*BrowserE2EIT` must name something only the real stack can prove (a real token, a real IdP redirect, a real row persisted and read back); the admission rule and the four classes kept under it are in `test-tiers.md`.

**Tier 3 (`test-automation/`) is ours to fix and extend, under rules** ([TDR-CORE-0073](bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0073-agents-fix-and-extend-test-automation-on-a-merged-test-branch.md), milestone 1.0, reviewed at 1.1). Fix the drift your change causes and extend existing tests; never delete, skip, `.fixme` or weaken a test, and never loosen a timeout or retry (the pre-commit hook catches an added `.skip`/`.fixme`/`.only` and a raised timeout; the rest is review's). A brand-new test starts from the test engineer's sketch. Every such change goes on `test/COMP-<n>-<slug>` (same ticket as your branch) and is merged back with `--no-ff` and a `Test-Branch:` trailer, without waiting for review, so she can find it later.

## Build & Test Commands
Standard Quarkus + Maven workflow (see [deployment procedures](inlandbase/docs/arc42/07-deployment/asr-deployment-procedures.md) for details):
The repository-root `./mvnw` pins Maven; the `mvnw` in each module delegates to it. Run the commands below from `asr-service/`; at the root, `./mvnw verify` builds every module and `-Drevision=x.y.z` versions them all.
- Run locally: `./mvnw quarkus:dev`
- Test: `./mvnw test`
- Build OCI images (Jib, loaded into the local daemon): `./mvnw -Pimages package -DskipTests`

**Releasing** to dev, tst, preview or acc, or deciding whether a release is needed: [`RELEASE.md`](RELEASE.md).
