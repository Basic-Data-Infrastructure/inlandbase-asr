# Plan: ADR-00022 module seams for onboarding + evidence module extraction

*Grilled and agreed 2026-07-06 (COMP-146). Branch: `feature/COMP-146-module-seams-impl`, one PR to `main`.*

## Baseline

Fresh implementation on current main (ADR-00022 + Amendment 1 committed, audit pilot zoned,
COMP-21 evidence/attribute-lifecycle framework merged). Old branch
`feature/COMP-146-onboarding-seam-NEW` is **design reference only** — harvest its
characterization tests and the #155 `ModuleBoundaryTest` strengthening; drop the #152
read-model and #154 UUID-severing machinery (Amendment 1's `entity/` published zone
replaces both). No cherry-picks.

## Decisions (Q&A record)

1. **Baseline**: redo on current main; old branch = reference only.
2. **Evidence module carve** (`org.bdinetwork.asr.evidence`):

   | Zone | Contents | From |
   |---|---|---|
   | root (seam) | `EvidenceService` interface (new), `EvidenceLifecycleAction` | `onboarding`, `model` |
   | `dto/` | `EvidenceResp`, `EvidenceDetailsResp`, `NewEvidence` (new) | `onboarding.dto`, new |
   | `entity/` | `Evidence` (published: LEI `@OneToMany`, marketplace satellites) | `model` |
   | `exceptions/` | `IllegalEvidenceTransitionException` | `model` |
   | `internal/` | `EvidenceServiceImpl`, `EvidenceLifecycle` | `onboarding`, `model` |
   | `internal/persistence/` | `EvidenceRepository` | `repository` |

   **Exclusions**: `transitionIdentifier` + `AttributeLifecycle`/`AttributeWithEvidence`/
   `IllegalAttributeTransitionException` stay out (attribute validation, not evidence
   management — moves to onboarding's service surface; `AttributeLifecycle` machinery stays
   in `model` parking until a participant/registry module claims LEI). The `spi` package
   stays put (deferred follow-up).
3. **OnboardingRequest publication**: `onboarding/entity/OnboardingRequest` (published,
   Amendment 1's worked example); `OnboardingRequestRepository` → `internal/persistence/`.
   Transitional debt accepted and noted: outbound refs from published entities to `model`
   parking types (`participant`, `identifiers`, `Evidence→LEI`) — re-judged when parking
   dissolves.
4. **Onboarding zoning map**:

   | Zone | Contents |
   |---|---|
   | root (seam) | `OnboardingRequestService` + `OnboardingTransitions` interfaces, `ApplicantAccountProvisioner`, `ProvisionedAccount`, `IsoCountryCode` + validator, `OnboardingLifecycleAction` (if externally named) |
   | `dto/` | current `dto/*` minus `EvidenceResp`/`EvidenceDetailsResp` (→ evidence) |
   | `exceptions/` | `ActiveParticipantExistsException`, `DuplicateOnboardingRequestException`, `EnrichmentIncompleteException`, `OnboardingNotEditableException`, `IllegalTransitionException` |
   | `entity/` | `OnboardingRequest` |
   | `rest/` | `OnboardingRequestResource`, `OnboardingStartResource` (evidence sub-routes stay here, calling evidence seam) |
   | `internal/` | service impls, `OnboardingLifecycle`, `PermissiveOnboardingEnrichmentPolicy`, `UnconfiguredApplicantAccountProvisioner`, `keycloak/` |
   | `internal/persistence/` | `OnboardingRequestRepository` |

   Interface/impl split per ADR (callers inject root interface). Control-evidence summary
   logic (`controlTypes`, `summaryOf`, `of()`, `evidenceDetailsFor`) moves to evidence seam;
   `OnboardingReqResp` embeds the evidence-module DTO (behavior edge onboarding→evidence).
5. **Behavior-cycle resolution**: evidence seam never calls onboarding behavior. Ownership/
   authorization (`findOwned` + identifier resolution) stays in onboarding; evidence seam
   takes resolved context (`listEvidence(LegalEntityIdentifier)`). **`Actor` promoted to
   `org.bdinetwork.asr.common`** (cross-cutting principal; kills the cycle structurally).
6. **Evidence seam write surface**: `Evidence record(LegalEntityIdentifier, NewEvidence)`
   returns the published entity. Marketplace (`DocumentEvidenceService`,
   `EHerkenningAttestationPersister`) stops injecting `EvidenceRepository`; satellites
   (`DocumentEvidence`, `EHerkenningEvidence` `@OneToOne`) stay marketplace-owned.
   Full seam: `record`, `changeStatus`, `transition`, `listEvidence`,
   `evidenceDetailsFor(UUID)`, `latestControlEvidence(List<UUID>)`. No reader/writer split
   (premature). Carried quirk: LEI→evidences `cascade ALL, orphanRemoval` (parking
   tolerance).
7. **Participant: dropped from scope** — only entities/repos + the `hasActiveParticipant`
   intake guard exist; no management functionality. Stays parked.
8. **Enforcement** (`ModuleBoundaryTest`): `SEAM_SUBPACKAGES += entity`;
   `accessClassesThat` → `dependOnClassesThat`; analyze scope widened to all production
   roots (`org.bdinetwork`, `nl.ctn`); `MODULES += {onboarding, evidence}`; two-graph
   cycle rule (data graph = deps into `M.entity..`, behavior graph = deps into
   root+`dto`+`exceptions`), fallback to single-graph if ArchUnit filtering turns gnarly.
9. **Missing FK**: changelog `023-fk-legal-entity-identifier-onboarding-request.yaml` —
   `fk_legal_entity_identifier_onboarding_request`, explicit `ON DELETE RESTRICT`. No data
   migration.
10. **Test strategy**: characterize before moving (harvest old-branch evidence-query tests
    selectively); tests move with code; cross-module tests via HTTP. Guards: new
    `requires-database` tests added to the failsafe pom `<include>` list; diff-audit any
    semantic renames, `auto_format=false`. Green gate per slice.
11. **Slices** (dependency order):
    1. Characterization tests (green on main)
    2. `Actor` → `common`
    3. FK changelog 023
    4. Evidence module extraction + marketplace rewiring + `transitionIdentifier` relocation
    5. Onboarding zoning + interface extraction
    6. `ModuleBoundaryTest` upgrades
    7. Docs close-out
12. **Docs**: GLOSSARY.md `[candidate]` entries **Evidence** and **Control evidence**;
    **TDR-CORE-0006** "Evidence is its own module; ownership resolution stays caller-side"
    (covers carve rationale, caller-resolves-ownership rule, `Actor` common home);
    ADR-00022 status-history line only; living-architecture seam-doc refresh.

## Open items deferred (explicitly out of scope)

- `spi` package relocation onto module seams
- participant/registry module (claims `Participant`, `LegalEntity`, LEI, `AttributeLifecycle`)
- remaining parking dissolution (`model`, `repository` residue), incl. re-judging outbound
  refs from published entities once parking types get module homes
- two-graph cycle rule upgrade if the fallback single-graph version lands instead
