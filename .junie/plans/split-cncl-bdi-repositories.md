---
sessionId: 60bcfde3-5a6a-4497-bed6-ebbc97b787b0
---

# Requirements

### Overview & Goals
The monolithic `CNCL-BDI` repository contains foundational BDI standards, the Association Register (`asr-service`, `asr-admin-portal`, `asr-participant-portal`), Keycloak themes, deployment scripts, test automation, and shared frontend libraries (`portal-shared`). 

To maximize team velocity, streamline CI execution, and clarify architectural boundaries across independent workstreams, the codebase will be split into four dedicated repositories in full alignment with **[TDR-0100](docs/ai/adrs/TDR-0100-ontvlechting-package-mapping-and-module-boundaries.md)** (Decoupling / Ontvlechting Package Mapping, Artifact Boundaries, and Multi-Repo Composition):
1. `https://github.com/Basic-Data-Infrastructure/bdi-core` (Layer 1: Public / Eclipse Core foundations & runtime)
2. `https://github.com/Basic-Data-Infrastructure/bdi-marketplace` (Layer 2: Generic register, IdP, and communication plugins)
3. `https://github.com/Basic-Data-Infrastructure/inlandbase-asr` (Layer 3: Association Register application & deployment)
4. `https://github.com/Basic-Data-Infrastructure/bdi-demonstrator` (Layer 3: Reference demonstration instance)

### In Scope
- Formalizing the repository extraction, history preservation, and execution hierarchy in **TDR-0100**.
- Preserving scoped Git commit history and `COMP-<n>` Jira ticket linkages for each repository using `git-filter-repo`.
- Defining a **strict order of execution** to eliminate copy-paste drift, circular dependencies, and duplicate maintenance overhead.
- Flattening, cleaning up, and partitioning Architecture Decision Records (ADRs) and Technical Decision Records (TDRs) between `bdi-core` (anchor) and target domain repositories.
- Packaging shared frontend code (`portal-shared`) and shared BFF/auth utilities as distributable artifacts originating from `bdi-core` as specified in TDR-0100.
- Sanitizing historical bloat and scanning for legacy secrets.
- Setting up doc-reference link integrity and deprecating `CNCL-BDI`.

### Out of Scope
- Rewriting core business logic or refactoring service APIs during migration.
- Re-licensing or altering external identity provider integrations (eHerkenning, KvK, CBE).

### User Stories
- **As a Developer or AI Agent**, I want scoped `git blame` and commit histories preserved in each new repository so that I can immediately trace code intent and Jira `COMP-<n>` context without manual monorepo archaeology.
- **As an Architect**, I want `bdi-core` to act as the single source of truth for global architectural standards, tokens, and glossary terms so that downstream repositories remain aligned and do not diverge.
- **As a Portal Engineer**, I want `portal-shared` published as a versioned package from `bdi-core` so that both portals and future demonstrator/marketplace UIs consume a consistent, battle-tested design system and API contract.

### Migration Invariants (Non-Functional Requirements)
- **Zero Loss of Accountability**: All code lines must preserve author attribution and Jira issue IDs (`COMP-<n>`).
- **Build Isolation**: Each target repository must build standalone (`./mvnw verify` / `npm run test`) without filesystem path dependencies on sibling repositories.
- **No Circular Drift**: Upstream contracts and shared components (`bdi-core`) must be versioned and published prior to consuming them in downstream repositories.

# Technical Design

### Architectural Authority: TDR-0100
This technical design implements and operationalizes **[TDR-0100](docs/ai/adrs/TDR-0100-ontvlechting-package-mapping-and-module-boundaries.md)** (*Decoupling Package Mapping, Artifact Boundaries, and Multi-Repo Composition*). TDR-0100 governs the 4-layer topology, module boundaries, package namespaces (`org.bdinetwork.asr.*` vs. association-specific namespaces), artifact publishing contracts, and Liquibase schema decomposition.

### Current Implementation & Coupling Analysis
Currently, `CNCL-BDI` enforces strict coupling via filesystem-relative references:
- **Frontend Overlay**: `asr-admin-portal` and `asr-participant-portal` resolve `@/` imports against `bdi-core/portal-shared/src/` via Vite and `tsconfig.app.json` path overlays.
- **BFF Java Sharing**: Java BFF classes (`org.bdinetwork.portal.bff`) are mirrored across portal modules and guarded by `SharedBffSourcesTest`.
- **Keycloak Themes**: `keycloak-theme` imports CSS design tokens directly from `bdi-core/portal-shared/src/theme/tokens.css`.
- **Architectural Documentation**: `docs/arc42/09-decisions/` (38 ADRs) and `docs/ai/adrs/` (82+ TDRs) mix root BDI standards (stack, token composition, ADR conventions) with hyper-specific ASR workflows (KvK checks, onboarding wizard step progression, eHerkenning seams).

---

### Strict Order of Execution (Dependency Hierarchy)

To eliminate engineering rework, early registry friction, and circular dependencies, the migration follows a strict topological execution sequence with an intermediate local-build phase:

```mermaid
graph TD
    A[Phase 0: In-Place Monorepo Refactoring & Liquibase Baseline] --> B[Phase 1: Local Artifact Assembly & Validation]
    B --> C[Phase 2: CI/CD Publishing Infrastructure]
    B --> D[Phase 3: Repository Extraction & Assembly]
    C --> D
    D --> E[Phase 4: Cross-Repo Traceability & Monorepo Deprecation]
```

1. **Phase 0: In-Place Monorepo Refactoring & Liquibase Baseline (CNCL-BDI)**
   - In-place Maven submodule partitioning & Jandex indexing (`bdi-core-spi`, `bdi-core-runtime`, `bdi-marketplace-*`, `ctn-asr`).
   - Liquibase baseline flattening: consolidate historical changesets `002`–`025` into `001-core-base-schema.yaml` and isolate plugin tables (`marketplace-eherkenning.yaml`, `marketplace-document.yaml`).
   - Implement startup fail-fast validation for multi-instance SPI discriminators (e.g. ISO country codes) and Arc `@Alternative` overrides.
   - Extract reusable Java BFF logic into `bdi-portal-bff` and isolate base Keycloakify theme templates.
   - Scan history with `gitleaks` and tag baseline (`archive/pre-split-baseline`).

2. **Phase 1: Local Artifact Assembly & Validation (Intermediate Phase)**
   - Build and install backend library JARs (`bdi-core-spi`, `bdi-core-runtime`, `bdi-marketplace-*`, `bdi-portal-bff`) directly into the local Maven cache (`~/.m2/repository`) using `./mvnw install`.
   - Package shared frontend packages (`@basic-data-infrastructure/core-ui`, `@basic-data-infrastructure/admin-portal`, `@basic-data-infrastructure/participant-portal`) into local tarballs via `npm pack`.
   - Wire downstream application modules to consume local Maven snapshot/local versions and local NPM tarballs (`file:...`).
   - Run end-to-end integration validation locally (Tier 1 unit tests, Tier 2 portal Vitest suites, Tier 3 Playwright runs) to prove CDI bean discovery, Liquibase changelog aggregation, and UI styling before touching external package registries.

3. **Phase 2: Remote Publishing Infrastructure & CI/CD Standardization (COMP-2431)**
   - Set up GitHub Actions workflows for automated Maven JAR and Helm chart publishing to GitHub Packages.
   - Configure public npmjs (`registry.npmjs.org`) publication workflows for `@basic-data-infrastructure/*` packages with SBOM generation ([TDR-0097](docs/ai/adrs/TDR-0097-generate-sbom-for-all-components.md)).
   - Finalize token authentication, release versioning semantics, and doc-reference link checks.

4. **Phase 3: Repository Extraction & Autonomous Assembly**
   - Extract `bdi-core` repository using `git-filter-repo` (preserving commit histories and `COMP-<n>` linkages).
   - Extract `bdi-marketplace` monorepo containing generic register adapters.
   - Extract `infrastructure` platform repository (OpenTofu/Bicep Azure AKS).
   - Convert `ctn-asr` (`inlandbase-asr`) into an autonomous assembly consumer with the Tier-3 Playwright suite.
   - Assemble vanilla reference application in `bdi-demonstrator`.

5. **Phase 4: Cross-Repository Validation, Traceability & Monorepo Deprecation**
   - Verify `git blame` and Jira ticket continuity across all extracted repositories.
   - Execute `DocReferenceLinkTest` in all target repositories.
   - Place `CNCL-BDI` in read-only / archived state with a tombstone `README.md`.

---

### ADR & TDR Flattening and Partitioning Strategy

#### 1. Partitioning Matrix
- **`bdi-core` (Canonical Anchor)**:
  - Global stack standards: `00001`, `00002` (Preferred Stack), `00004` (Glossary Naming), `00005` (AI Guidelines), `00006` (Token Claim Composition), `00008` (IdP Federation), `00009` (Layered Architecture), `00010` (Quarkus Extensions), `00011` (Legal Entity Identifier URI scheme), `00018` (Spotless Formatting), `00022` (Module Seam Pattern), `00023` (Test Strategy), `00027` (Frontend Auth BFF), `00028` (Portal Frontend Stack).
  - Canonical `docs/ai/GLOSSARY.md` and `ctn-glossary.md`.
- **`inlandbase-asr` (ASR Bounded Context)**:
  - Domain onboarding & lifecycle: `00003` (Users vs Participants), `00012` (Onboarding Lifecycle Seams), `00013` (Applicant Provisioning), `00014` (eHerkenning Seam), `00019`/`00025` (Bulk Import), `00024`/`00026`/`00029`/`00030` (Onboarding Evaluator & Enricher Seams), `00031` (Promotion to Participant), `00032` (Evidence & Attestations), `00033` (Split Admin/Participant Portals), `00039` (Realms Email as Username).
  - All ASR feature TDRs (`TDR-0001` through `TDR-0082` covering KvK, CBE, ProblemDetails, etc.).
- **`bdi-demonstrator` & `bdi-marketplace`**:
  - Inherit `bdi-core` ADRs by reference; maintain local ADR registers for application-specific workflows.

#### 2. Flattening & Consolidation
- **Consolidate Micro-TDR Clusters**: Merge fragmented historical incremental decisions (e.g. `TDR-0058`, `TDR-0059`, `TDR-0060`, `TDR-0064`, `TDR-0065` regarding KvK evidence handling) into unified, cohesive domain ADRs.
- **Mark Superseded Records**: Update historical ADR headers with explicit `Status: Superseded by ADR-000XX` tags to prevent cognitive overhead for developers and AI agents.

---

### History Extraction Mechanics (`git-filter-repo`)

For each target repository, execute dedicated filtering passes from a fresh mirror clone:

```bash
# Example extraction for inlandbase-asr:
git clone --mirror git@github.com:Basic-Data-Infrastructure/CNCL-BDI.git inlandbase-asr-migration
cd inlandbase-asr-migration
git filter-repo \
  --path asr-service \
  --path asr-admin-portal \
  --path asr-participant-portal \
  --path keycloak \
  --path charts \
  --path test-automation \
  --path docs/arc42 \
  --path docs/ai
```

This guarantees:
- Fast clone sizes (<20MB per repository).
- 100% preservation of commit hashes, timestamps, and `COMP-<n>` commit subjects for matching files.
- Complete exclusion of unrelated code and historical artifacts.

# Testing

### Validation Approach
Verification ensures zero broken builds, zero missing git context, and zero broken documentation links across the distributed repositories.

### Key Scenarios & Acceptance Criteria
1. **Commit History & Blame Traceability**:
   - `git log --grep="COMP-"` returns all relevant historical feature and bugfix commits in `inlandbase-asr` and `bdi-core`.
   - `git blame` on key files (e.g. `asr-service/src/.../OnboardingService.java`, `bdi-core/portal-shared/src/theme/tokens.css`) correctly attributes original committers and Jira issue keys.
2. **Build and Test Verification**:
   - `bdi-core`: Successful build, lint, and packaging of `@bdi/portal-shared` and core Java modules.
   - `inlandbase-asr`: `./mvnw clean verify` completes with all unit, integration, and Playwright tier-3 browser tests passing.
3. **Internal Documentation Link Integrity**:
   - Execute `DocReferenceLinkTest` in all target repositories to validate that every internal `ADR-000NN`, `TDR-00NN`, and markdown reference resolves to an existing file in that repository or valid cross-repository URI.
4. **Security & Cleanliness**:
   - Run `gitleaks detect` on all four extracted repositories; zero leaked historical credentials or test tokens found.

# Delivery Steps

###   Step 1: In-Place Monorepo Refactoring & Liquibase Baseline in CNCL-BDI
Perform in-tree module partitioning, Jandex indexing, and schema baseline flattening prior to repository extraction.

- Partition `asr-service` into Maven submodules (`bdi-core-spi`, `bdi-core-runtime`, `bdi-marketplace-*`, `ctn-asr`) to validate CDI scanning and Jandex index boundaries locally.
- Consolidate Liquibase delta changesets `002`–`025` into a clean baseline `001-core-base-schema.yaml`, isolating marketplace tables into module changelogs.
- Implement startup fail-fast validation for multi-instance SPI discriminators and verify Arc `@Alternative` overrides.
- Extract common Java BFF utilities into `bdi-portal-bff` and isolate base Keycloakify theme templates.
- Audit ADRs/TDRs per TDR-0100 and tag baseline (`archive/pre-split-baseline`).

###   Step 2: Local Artifact Assembly & Local Integration Validation (Intermediate Phase)
Build and validate artifacts locally to prove runtime integration without remote registry friction.

- Build and install backend library JARs (`bdi-core-spi`, `bdi-core-runtime`, `bdi-marketplace-*`, `bdi-portal-bff`) into the local Maven cache (`~/.m2/repository`) using `./mvnw install`.
- Package shared frontend packages (`@basic-data-infrastructure/core-ui`, `@basic-data-infrastructure/admin-portal`, `@basic-data-infrastructure/participant-portal`) into local tarballs with `npm pack`.
- Wire downstream application modules to resolve local snapshot JARs and local NPM tarballs (`file:...`).
- Run Tier 1 unit tests, Tier 2 Vitest portal suites, and Tier 3 Playwright runs locally to confirm full end-to-end functionality.

###   Step 3: Remote Publishing Infrastructure & CI/CD Standardization
Establish CI/CD release workflows and package registry publishing completing COMP-2431.

- Create GitHub Actions workflows for automated Maven JAR and Helm chart publishing to GitHub Packages.
- Set up automated publishing for `@basic-data-infrastructure/*` packages to public npmjs (`registry.npmjs.org`) with embedded CycloneDX SBOMs ([TDR-0097](docs/ai/adrs/TDR-0097-generate-sbom-for-all-components.md)).
- Configure release tagging, provenance attestation, and doc-link integrity verification.

###   Step 4: Repository Extraction & Autonomous Assembly
Extract dedicated repositories with preserved commit history and wire published BDI artifacts.

- Use `git-filter-repo` to extract `bdi-core`, `bdi-marketplace`, and `infrastructure` repositories.
- Convert `ctn-asr` (`inlandbase-asr`) into an autonomous assembly consumer with the Tier-3 Playwright suite.
- Assemble vanilla reference application in `bdi-demonstrator`.

###   Step 5: Cross-Repository Verification, Traceability Validation & Monorepo Deprecation
Verify cross-repository integrity, git blame continuity, Jira ticket traceability, and retire the monorepo.

- Validate `git blame` and `COMP-<n>` Jira ticket commit message traceability across all four repositories.
- Verify `DocReferenceLinkTest` in all repositories to guarantee zero dangling architectural links.
- Place `CNCL-BDI` in read-only / archived state and add a migration tombstone `README.md` pointing developers and AI agents to the successor repositories.