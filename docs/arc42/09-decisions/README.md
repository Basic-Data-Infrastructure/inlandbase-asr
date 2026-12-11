---
status: Published
lastUpdate: 2026-12-08
---

# 9. Architecture Decisions (ADRs)

This repository-wide index links the Architecture Decision Records owned by BDI Core, BDI Marketplace, and Inlandbase. Canonical records live in their owner's `docs/arc42/09-decisions/` tree.

## Two decision tiers

Decisions are split into two tiers by audience:

- **ADR — Architecture Decision Record** (*owner trees*): board-level, large-scale choices an architecture board would own (stack, structure, identity, federation). Five-digit repository-wide sequential ids (`00001`, …).
- **TDR — Technical Decision Record** ([`docs/ai/adrs/`](../../ai/adrs/README.md)): builder-facing technical choices. Each owner has one four-digit sequence across its documentation; all identifiers use `TDR-CORE-NNNN`, `TDR-MARKETPLACE-NNNN`, or `TDR-INLANDBASE-NNNN`.

A decision belongs in the ADR tier when it is large-scale and board-relevant; otherwise it is a TDR. Each tier has its own numbering sequence; cross-references between tiers are by id.

## Existing ADRs

The Status column mirrors each record's front-matter `status`; the record is leading if the two ever differ.

| Ref | Title | Status |
|---|---|---|
| [00001](../../../bdi-core/docs/arc42/09-decisions/00001-record-architecture-decisions.md) | Record decisions by accountable layer owner | Proposed |
| [00002](../../../bdi-core/docs/arc42/09-decisions/00002-define-a-preferred-stack.md) | Define a preferred stack (living record — its stack table is extended in place) | Approved |
| [00003](../../../bdi-core/docs/arc42/09-decisions/00003-separate-users-and-participants.md) | Separate login identities (users) from participant organisations | Proposed |
| [00004](../../../bdi-core/docs/arc42/09-decisions/00004-naming-follows-glossary.md) | Single consolidated glossary for BDI and CTN — naming follows the glossary | Proposed |
| `00005` | Use `AGENTS.md` for shared AI guidelines — demoted to [TDR-CORE-0106](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0106-use-agents-md-for-ai-guidelines.md); prior approval history retained | — (no ADR) |
| [00006](../../../bdi-core/docs/arc42/09-decisions/00006-token-claim-composition.md) | Token claim composition for participant context | Proposed |
| `00007` | Identity-side mutations via ASR proxy — demoted to [TDR-CORE-0107](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0107-identity-mutation-proxy.md) | — (no ADR) |
| `00008` | External IdP federation strategy — demoted to [TDR-CORE-0108](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0108-external-idp-federation-strategy.md); prior approval history retained | — (no ADR) |
| [00009](../../../bdi-core/docs/arc42/09-decisions/00009-layered-source-code-structure.md) | Layered source code structure (historical; absorbed into 00001) | Superseded by 00001 |
| `00010` | Evolving from package-based plugins to Quarkus Extensions — demoted to [TDR-CORE-0109](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0109-evolving-to-quarkus-extensions.md) | — (no ADR) |
| [00011](../../../bdi-core/docs/arc42/09-decisions/00011-uri-based-legal-entity-identifier-scheme.md) | URI-based legal entity identifier scheme | Proposed |
| [00012](../../../bdi-core/docs/arc42/09-decisions/00012-onboarding-request-lifecycle-transition-seam.md) | OnboardingRequest lifecycle transition seam | Proposed |
| `00013` | Applicant Keycloak account provisioned at intake — demoted to [TDR-CORE-0110](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0110-applicant-keycloak-account-provisioned-at-intake.md); generated-username clause superseded in part by 00039, set-password mail by TDR-CORE-0076 | — (no ADR) |
| [00014](../../../bdi-core/docs/arc42/09-decisions/00014-claim-verification-provider-seam-and-eherkenning.md) | Claim Verification Provider seam and eHerkenning control-proof | Proposed |
| [00015](../../../bdi-core/docs/arc42/09-decisions/00015-e2e-playwright-chromium-failsafe.md) | End-to-end browser test tooling — Playwright + Chromium, Failsafe-bound | Proposed |
| [00016](../../../bdi-core/docs/arc42/09-decisions/00016-language-support-and-documentation-policy.md) | Language support and documentation policy | Proposed |
| [00017](../../../bdi-core/docs/arc42/09-decisions/000017-test-automation-using-playwright-with-typescript.md) | Test automation using Playwright with TypeScript (strategic portal UI framework) | Proposed |
| [00018](../../../bdi-core/docs/arc42/09-decisions/00018-build-enforced-java-formatting-via-spotless.md) | Build-enforced Java formatting via Spotless + an Eclipse JDT profile | Proposed |
| [00019](../../../inlandbase/docs/arc42/09-decisions/00019-bulk-import-distinct-source-with-orthogonal-validity.md) | Bulk import is a distinct onboarding Source with orthogonal Validity and admin-owned repair | Superseded by 00025 |
| [00020](../../../bdi-core/docs/arc42/09-decisions/00020-test-data-handling-strategy.md) | Test data handling strategy | Proposed |
| [00021](../../../bdi-core/docs/arc42/09-decisions/00021-document-store-objectstorageprovider-seam.md) | Documents as a decoupled service behind an ObjectStorageProvider seam, Postgres-first | Proposed |
| [00022](../../../bdi-core/docs/arc42/09-decisions/00022-module-seam-pattern.md) | Module seam pattern — in-process seam vs internal, with a REST-boundary zone (audit pilot) | Proposed |
| [00023](../../../bdi-core/docs/arc42/09-decisions/00023-test-strategy.md) | BDI Core test strategy — four tiers and test ownership; ASR cadence and Inlandbase environments are implementation examples | Proposed |
| [00024](../../../bdi-core/docs/arc42/09-decisions/00024-onboarding-evaluator-seam.md) | Onboarding Evaluator seam — per-country structured Evaluation of an OBR; absorbs the enrichment-completeness gate | Proposed |
| [00025](../../../bdi-core/docs/arc42/09-decisions/00025-bulk-import-all-or-nothing-intake-grade-gate.md) | Bulk import is all-or-nothing at the intake-grade gate — single-transaction persist, in-transaction account saga, post-commit mail (supersedes 00019) | Proposed |
| [00026](../../../bdi-core/docs/arc42/09-decisions/00026-onboarding-enricher-seam.md) | Onboarding Enricher seam — a separate country-resolved enrichment SPI orchestrated off lifecycle triggers; the evaluator stays pure (amended by 00030: trigger families replace the cost tier) | Proposed |
| [00027](../../../bdi-core/docs/arc42/09-decisions/00027-frontend-auth-bff-via-quarkus-oidc.md) | Frontend authentication via BFF (Quarkus OIDC web-app flow), no browser-held tokens — amended by COMP-249 with the applicant session (dual-role single client, anonymous intake proxy, eHerkenning step-up tenant); Amendment 1 narrowed by 00033; Amendment 4 (COMP-2291) makes the participant session cookie `SameSite=Lax` | Proposed |
| [00028](../../../bdi-core/docs/arc42/09-decisions/00028-asr-portal-frontend-stack.md) | ASR portal frontend stack — Quarkus + Quinoa BFF serving a Vue 3 SPA; its "one frontend app" bullet is superseded in part by 00033 | Proposed |
| [00029](../../../bdi-core/docs/arc42/09-decisions/00029-enrichment-fact-open-recorder-seam.md) | Enrichment Fact — open fact kinds, recorder seam, guarded evidence writer (COMP-250) | Superseded by ADR-00030 |
| [00030](../../../bdi-core/docs/arc42/09-decisions/00030-assembled-enricher-guard-recorder-in-result.md) | Assembled Enricher & Guard pattern, step-owned `write()` write-back (enricher = pure composition of steps), synchronous fixpoint loop — supersedes 00029, amends 00026 (COMP-274; reshaped by COMP-291, COMP-308 and COMP-1239) | Proposed |
| [00031](../../../bdi-core/docs/arc42/09-decisions/00031-onboarding-approval-promotes-to-participant.md) | Onboarding approval promotes the applicant to a Participant — closes the double-admission hole | Proposed |
| [00032](../../../bdi-core/docs/arc42/09-decisions/00032-attributes-evidence-attestations.md) | Attributes, Evidence and Attestations — accepted predecessor; proposed successor 00041 clarifies association-owned policy | Superseded by 00041 |
| [00033](../../../bdi-core/docs/arc42/09-decisions/00033-split-admin-and-participant-portals-and-realms.md) | Split the Admin Portal and Participant Portal into separate deployables and separate Keycloak realms (COMP-951; supersedes 00028's "one frontend app" bullet, narrows 00027 Amendment 1) | Proposed |
| `00034` | *Retired.* Held "Mandate 'id' as primary key name and type" (COMP-336) from 2026-07-27 to 2026-07-28, then reclassified to [TDR-CORE-0034](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0034-mandate-id-as-primary-key-name-and-type.md) | — (no record) |
| [00035](../../../bdi-core/docs/arc42/09-decisions/00035-onboarding-lifecycle-vocabulary-drift-check.md) | Onboarding lifecycle vocabulary drift — derive-and-fail over generate or version | Accepted |
| `00036` | *Retired.* The frontend responsive layout policy (COMP-821) was demoted under COMP-856 to [TDR-CORE-0048](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0048-frontend-responsive-layout-policy.md) | — (no record) |
| [00037](../../../inlandbase/docs/arc42/09-decisions/00037-realign-risk-register-and-technical-debt-with-asr-bounded-context.md) | Re-align risk register and technical debt with ASR bounded context | Proposed |
| `00038` | *Not on `main`.* Claimed on the unmerged `feat/COMP-1285-*` branches for the Visibility Dashboard's Ossie semantic layer, and already moved to the TDR tier further along that branch chain — do not pick it for a new decision | — (no record) |
| [00039](../../../inlandbase/docs/arc42/09-decisions/00039-ctn-realms-use-email-as-username.md) | CTN realms use email as username; the provisioner generates a username only for realms that keep separate usernames | Proposed |
| `00040` | *Claimed on unmerged branch* `origin/doc/COMP-2364` for SemVer-linked quality reports and release gating; no record is present in this checkout | — (claimed) |
| [00041](../../../bdi-core/docs/arc42/09-decisions/00041-shared-onboarding-evidence-model-with-association-owned-policy.md) | Shared onboarding evidence model with association-owned policy (proposed successor to 00032) | Proposed |

### Numbering notes

- **Reclassifications to the TDR tier.** On 2026-07-28 (COMP-336 review) the records then numbered `00031`–`00034` were moved to the TDR tier as TDR-CORE-0031 … TDR-CORE-0034 — see [`docs/ai/adrs/`](../../ai/adrs/README.md). `00031`–`00033` were filled again afterwards by the unrelated ADRs listed above; `00034` was not.
- **`00034` is retired, not unallocated.** An earlier version of this index said no record with this number existed on any ref. One did: "Mandate 'id' as primary key name and type" was filed under it on 2026-07-27 and reclassified the next day to [`TDR-CORE-0034`](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0034-mandate-id-as-primary-key-name-and-type.md). Under the rule that a number vacated by a move to the TDR tier is never reused, `00034` stays empty.
- **`00036` is retired, not filled.** The frontend responsive layout policy authored under this number (COMP-821) came out of a wayfinding session with the developer rather than a PO decision, and was authored directly at `Accepted` without ever being `Proposed`, so the builders own it and it belongs in the TDR tier. It was demoted under **COMP-856** to [`TDR-CORE-0048`](../../../bdi-core/docs/arc42/09-decisions/tdr/TDR-CORE-0048-frontend-responsive-layout-policy.md) at status `Proposed`. There is one record, in a new place — not a supersede — and `00036` is never reused. `00012` remains a live ADR; `00013` was demoted under COMP-333 to `TDR-CORE-0110`.
- **`00038` has no record on `main`.** The Apache Ossie semantic layer for the Visibility Dashboard (COMP-1285) was filed under it on the unmerged `feat/COMP-1285-*` branches and, later in that same branch chain, moved to the TDR tier. Treat the number as claimed until those branches merge or are abandoned.
- **`00040` is claimed on an unmerged remote branch.** `origin/doc/COMP-2364` contains the SemVer-linked quality reports and release gating ADR; the row above reserves the number until that branch merges or is abandoned.
- **`00017`'s file name carries an extra leading zero** (`000017-…`) and the record is cited as both `ADR-00017` and `ADR-000017`. The file is not renamed: inbound links and the build's citation check depend on the name as it is.
- **History of earlier renumberings.** `00015` was at one point used twice (the Test Data Handling Strategy, now `00020`, and the Playwright e2e tooling ADR, which kept `00015`). The Onboarding Evaluator and bulk-import ADRs were renumbered from `00023`/`00024` to `00024`/`00025` to make room for `00023` (CTN Test Strategy). All of these are merged; no gap or pending renumbering remains below `00034`.

## Templates

- [`../../../bdi-core/docs/arc42/09-decisions/ADR-TEMPLATE.md`](../../../bdi-core/docs/arc42/09-decisions/ADR-TEMPLATE.md) — MADR-style template for new architecture decisions.
- There is currently no requirements (REQ) template in this directory: `REQ-TEMPLATE.md` and the four `REQ-*` documents were removed on 2026-07-28 together with the reclassification above. ADRs 00019, 00021 and 00025 still name their driving REQ; those documents are recoverable from git history only.

## Conventions

- Numbering is sequential (`00001`, `00002`, …). Pick the next free number, derived across all branches rather than this checkout alone; a retired number (see the numbering notes above) is never reused.
- Status moves through `Proposed` → `Accepted` → `Reviewed` → `Approved` (or `Rejected`); a superseded ADR keeps its file but its status changes to `Superseded by 0000N`.
- Every ADR has Context, Decision and Consequences sections (see the template).
- A citation of a number with no file, and two files claiming one number, fail the build: `DocReferenceLinkTest` checks every `ADR-000NN` citation in the repository against this directory. See [`bdi-core/docs/agents/doc-link-check.md`](../../../bdi-core/docs/agents/doc-link-check.md).
