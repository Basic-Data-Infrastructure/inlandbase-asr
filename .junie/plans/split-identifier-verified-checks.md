---
sessionId: session-260917-140942-14nn
---

# Requirements

### Overview & Goals
Currently, onboarding request verification evaluates legal entity identifiers using a single aggregate check: `identifier.verified` (`IdentifierVerifiedCheck`). This check aggregates all identifiers present on a request into one monolithic verdict: if any identifier is `Pending`, the entire check is `PENDING`; if any is `Rejected`, it is `FAILED`; and it only becomes `SATISFIED` when every identifier is `Verified`.

In the admin review portal (`DecisionPanel.vue`), this single check sits under the acceptance decision card **"Company registration is valid"** (`valid-registered-company`). Answering "Yes" on that card fires parallel verify calls to all pending identifiers and permanently locks the row.

This creates several key problems:
1. **Lack of Transparency**: The admin cannot see which specific identifier is verified, pending, or rejected (e.g., KvK number vs. derived EUID vs. VAT number).
2. **Derived Identifier Blocker**: When background enrichment discovers derived identifiers (e.g. EUID, VAT, LEI), an unverified derived identifier inadvertently blocks approval in the Netherlands and Germany because the monolithic check requires *all* identifiers to be verified.
3. **Coarse Severity Model**: Country evaluators cannot assign different severities to different identifier types (e.g., in NL, verifying the primary KvK registration should block approval, while verifying derived VAT or LEI should be advisory).

The goal of this initiative is to split `identifier.verified` into transparent, **static per-scheme verification checks** (`identifier.kvk.verified`, `identifier.euid.verified`, `identifier.vat.verified`, `identifier.lei.verified`, etc.), expose them directly below **"Company registration is valid"**, and allow country evaluators to assign tailored severities per scheme.

### Scope

#### In Scope
- **Scheme-Specific Checks (`asr-service`)**: Implement separate `OnboardingCheck` beans for each legal entity identifier scheme (`KvK`, `KBO`, `EUID`, `VAT`, `LEI`).
- **Country Evaluator Configuration**: Update `CtnNlOnboardingEvaluator`, `CtnBeOnboardingEvaluator`, and `CtnDeOnboardingEvaluator` to compose scheme-specific checks under `valid-registered-company` with explicit severities (`BLOCKS` for primary registration, `ADVISORY` for derived/auxiliary identifiers).
- **Admin Decision Panel UI (`asr-frontend`)**: Display individual check outcome rows with clear labels (e.g. "KvK number is verified", "VAT number is verified", "EUID is verified") under "Company registration is valid" in `DecisionPanel.vue`.
- **Per-Identifier Actions**: Expose explicit Verify / Reject controls per identifier in `RequestDetailsView.vue` and decouple identifier verification from the acceptance decision answer.
- **TDR-0056**: Author a Technical Decision Record in `docs/ai/adrs/` documenting the per-scheme check decomposition, evaluator composition rules, and UI decoupling.

#### Out of Scope
- Modifying the underlying database schema for `legal_entity_identifier` or `onboarding_decision_attribute` (existing tables and REST endpoints already support per-identifier verification).
- Changing applicant intake wizard forms (applicants continue to submit intake identifiers as they do today).
- Automated register verification algorithms (the checks inspect `LegalEntityIdentifier.validationStatus` as populated by register enrichers or admin actions).

### User Stories
- **As an ASR Administrator**, I want to see individual verification statuses for KvK, VAT, and EUID numbers directly under "Company registration is valid", so that I immediately know which identifiers are confirmed and which need attention.
- **As an ASR Administrator in NL**, I want an unverified secondary identifier (such as an enriched LEI or EUID) not to block request approval when the primary KvK registration is already verified, so that I do not have to write unnecessary override justifications.
- **As an ASR Administrator**, I want to verify or reject individual identifiers independently, so that a problem with a derived VAT number does not prevent me from confirming the primary company registration.

### Functional Requirements

#### 1. "Company Registration is Valid" Decision Card Layout
- The "Company registration is valid" (`valid-registered-company`) card in `DecisionPanel.vue` continues to serve as the top-level admin acceptance decision.
- Directly below the decision title and status pill, the panel renders the list of backing checks (`checksOf(decision)`).
- Instead of a single generic "Registration number is verified" line, the panel renders dedicated lines for each composed scheme present or required:
  - `KvK number is verified` (`identifier.kvk.verified`)
  - `VAT number is verified` (`identifier.vat.verified`)
  - `EUID is verified` (`identifier.euid.verified`)
  - `LEI is verified` (`identifier.lei.verified`)
  - `KBO/BCE number is verified` (`identifier.kbo.verified`)
- Each line displays its specific outcome icon (Green checkmark for `SATISFIED`, Amber hourglass for `PENDING`, Red cross for `FAILED`, Gray dash for `NOT_APPLICABLE`).

#### 2. Check Outcome Evaluation Semantics
For each scheme check `identifier.<scheme>.verified`:
- If no identifier of that scheme exists on the `OnboardingRequest`:
  - Returns `CheckOutcome.NOT_APPLICABLE`.
- If an identifier of that scheme exists:
  - If `validationStatus == Status.Verified` -> `CheckOutcome.SATISFIED`
  - If `validationStatus == Status.Pending` -> `CheckOutcome.PENDING`
  - If `validationStatus == Status.Rejected` -> `CheckOutcome.FAILED`
- If multiple identifiers of the same scheme exist (e.g. multiple VAT entries):
  - Returns `FAILED` if any is `Rejected`, `PENDING` if any is `Pending`, and `SATISFIED` only if all entries of that scheme are `Verified`.

#### 3. Country-Specific Severity & Approval Gating
- **Netherlands (`NL`)**:
  - `identifier.kvk.verified`: `submitObs = ADVISORY`, `acceptObs = BLOCKS` (waivable under NL override ceiling).
  - `identifier.vat.verified`, `identifier.euid.verified`, `identifier.lei.verified`: `submitObs = ADVISORY`, `acceptObs = ADVISORY`.
- **Belgium (`BE`)**:
  - `identifier.kbo.verified`: `submitObs = ADVISORY`, `acceptObs = ADVISORY`.
  - `identifier.vat.verified`, `identifier.euid.verified`: `submitObs = ADVISORY`, `acceptObs = ADVISORY`.
- **Germany (`DE`)**:
  - `identifier.euid.verified`: `submitObs = ADVISORY`, `acceptObs = BLOCKS` (non-waivable under DE default ceiling).

#### 4. Decoupling Decision Answers from Identifier Writes
- Admin verification of an identifier asserts a legal fact (`Pending -> Verified`), which is a permanent one-way transition handled by `POST /v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify`.
- Answering the acceptance decision `valid-registered-company` (Yes/No) records the admin's working judgement, which is revisable per TDR-0018.
- The UI exposes direct verify/reject actions on the identifier cards in `RequestDetailsView.vue`. Answering `Yes` on `valid-registered-company` no longer permanently locks the decision card if the admin revises their judgement.

# Technical Design

### Current Implementation
In `asr-service`, `IdentifierVerifiedCheck` is a single `@Singleton` bean returning `checkId = "identifier.verified"`. It reads all identifiers in `request.identifiers` and rolls up their `validationStatus`:
```java
// Existing aggregate implementation
var statuses = request.identifiers.stream().map(identifier -> identifier.validationStatus).toList();
if (statuses.contains(Status.Rejected)) return CheckOutcome.FAILED;
if (statuses.contains(Status.Pending)) return CheckOutcome.PENDING;
return CheckOutcome.SATISFIED;
```

In `CtnNlOnboardingEvaluator`, this single check is added to `companyAttributeRequirements` under `VALID_REGISTERED_COMPANY`:
```java
new OnboardingRequirement(identifierVerified, Severity.ADVISORY, Severity.BLOCKS)
```

In `asr-frontend`:
- `reviewDecision.ts` looks for the one decision carrying `identifier.verified` via `checksOf(decision).some(check => check.checkId === 'identifier.verified')` and marks it as `isIdentifierDecision`.
- `DecisionPanel.vue` renders `checksOf(decision)` under each decision row.
- Clicking `Yes` on `valid-registered-company` executes `writeIdentifierVerdict`, which invokes `POST /v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify` for **all pending identifiers** simultaneously and sets `identifierLocked = true`, permanently locking the row's buttons.

### Key Decisions
1. **Static Scheme-Based Checks**: Rather than dynamic runtime check IDs (e.g. `identifier.<uuid>.verified`), define explicit `@Singleton` checks per scheme (e.g. `identifier.kvk.verified`, `identifier.vat.verified`, `identifier.euid.verified`). This maintains SPI stability, enables per-country static composition, supports standard i18n translation keys, and works cleanly with `EvaluationDelta` diffing.
2. **Explicit Country Evaluator Composition**: Country evaluators explicitly inject and compose only the scheme checks relevant to their jurisdiction and register policies. NL requires KvK verification at `Severity.BLOCKS` and derived VAT/EUID/LEI verification at `Severity.ADVISORY`.
3. **Decoupled Verification Actions**: Direct identifier verification is initiated via per-identifier controls in `RequestDetailsView.vue`, or through convenience action triggers. Answering "Yes" / "No" on `valid-registered-company` acts as a revisable acceptance decision under TDR-0018, eliminating row locking issues.
4. **Documentation Tier**: Document this change as a builder-tier **Technical Decision Record** (`TDR-0056`) in `docs/ai/adrs/` following `TDR-TEMPLATE.md`, as decided during the grilling session.

### Architecture Diagram

```mermaid
graph TD
  subgraph Client [Admin Review Portal]
    RDV[RequestDetailsView] -->|Individual Verify/Reject| IdActions[POST /identifiers/{id}/verify]
    DP[DecisionPanel: Company Registration] -->|Revisable Yes/No| DecAction[POST /decisions/valid-registered-company/verify]
    DP -->|Renders Checks| CheckList[Check Results List]
  end

  subgraph Service [asr-service Evaluator Engine]
    Evaluator[CtnNlOnboardingEvaluator] -->|Composes| ReqGroup[AttributeRequirement: valid-registered-company]
    ReqGroup --> ReqKvK[Requirement: identifier.kvk.verified - BLOCKS]
    ReqGroup --> ReqEUID[Requirement: identifier.euid.verified - ADVISORY]
    ReqGroup --> ReqVAT[Requirement: identifier.vat.verified - ADVISORY]
    ReqGroup --> ReqLEI[Requirement: identifier.lei.verified - ADVISORY]

    ReqKvK --> CheckKvK[IdentifierKvkVerifiedCheck]
    ReqEUID --> CheckEUID[IdentifierEuidVerifiedCheck]
    ReqVAT --> CheckVAT[IdentifierVatVerifiedCheck]
    ReqLEI --> CheckLEI[IdentifierLeiVerifiedCheck]
  end

  subgraph Model [Onboarding Domain Model]
    CheckKvK --> IdKvK[LegalEntityIdentifier: KvK]
    CheckEUID --> IdEUID[LegalEntityIdentifier: EUID]
    CheckVAT --> IdVAT[LegalEntityIdentifier: VAT]
    CheckLEI --> IdLEI[LegalEntityIdentifier: LEI]
  end

  IdActions -->|Updates validationStatus| Model
  Model -->|Produces CheckOutcome| CheckList
```

### Proposed Changes

#### 1. Backend: SPI & Scheme Checks (`asr-service`)
Create scheme-specific checks in `org.bdinetwork.marketplace.asr.checks`:
- `IdentifierKvkVerifiedCheck`: scheme `urn:iso6523:0106` (`identifier.kvk.verified`)
- `IdentifierKboVerifiedCheck`: scheme `urn:iso6523:0208` (`identifier.kbo.verified`)
- `IdentifierEuidVerifiedCheck`: scheme `urn:bdi:legal-id:euid` (`identifier.euid.verified`)
- `IdentifierVatVerifiedCheck`: scheme `urn:bdi:legal-id:vat` (`identifier.vat.verified`)
- `IdentifierLeiVerifiedCheck`: scheme `urn:iso6523:0199` (`identifier.lei.verified`)

Each check queries `request.identifiers` for entries matching its configured scheme:
```java
@Singleton
public class IdentifierKvkVerifiedCheck implements OnboardingCheck {
    private static final SchemeUri KVK_SCHEME = new SchemeUri("urn:iso6523:0106");

    @Override
    public String checkId() {
        return "identifier.kvk.verified";
    }

    @Override
    public CheckOutcome evaluate(OnboardingRequest request) {
        var matching = request.identifiers.stream()
                .filter(i -> KVK_SCHEME.equals(i.identifierUri.scheme()))
                .toList();
        if (matching.isEmpty()) {
            return CheckOutcome.NOT_APPLICABLE;
        }
        var statuses = matching.stream().map(i -> i.validationStatus).toList();
        if (statuses.contains(Status.Rejected)) return CheckOutcome.FAILED;
        if (statuses.contains(Status.Pending)) return CheckOutcome.PENDING;
        return CheckOutcome.SATISFIED;
    }

    @Override
    public String defaultMessage() {
        return "KvK number is verified";
    }
}
```

#### 2. Evaluator Composition (`CtnNlOnboardingEvaluator`, etc.)
Replace `identifierVerified` with the scheme-specific checks in each evaluator:
```java
// CtnNlOnboardingEvaluator.java
var companyAttributeRequirements = List.of(
        new OnboardingRequirement(identifierPresent, Severity.BLOCKS, Severity.BLOCKS_TECHNICAL),
        new OnboardingRequirement(addressLine1Present, Severity.BLOCKS, Severity.BLOCKS),
        new OnboardingRequirement(identifierAvailable, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL),
        new OnboardingRequirement(aliasScheme, Severity.ADVISORY, Severity.BLOCKS_TECHNICAL),
        new OnboardingRequirement(kvkVerified, Severity.ADVISORY, Severity.BLOCKS),
        new OnboardingRequirement(euidPresent, Severity.ADVISORY, Severity.ADVISORY),
        new OnboardingRequirement(euidVerified, Severity.ADVISORY, Severity.ADVISORY),
        new OnboardingRequirement(leiPresent, Severity.ADVISORY, Severity.ADVISORY),
        new OnboardingRequirement(leiVerified, Severity.ADVISORY, Severity.ADVISORY),
        new OnboardingRequirement(rsinPresent, Severity.ADVISORY, Severity.ADVISORY),
        new OnboardingRequirement(registerVatValid, Severity.ADVISORY, Severity.ADVISORY),
        new OnboardingRequirement(vatVerified, Severity.ADVISORY, Severity.ADVISORY),
        ...);
```

#### 3. Frontend: Review Rules & Decision Panel (`asr-frontend`)
- In `reviewDecision.ts`:
  - Update `isIdentifierDecision` detection to identify decisions containing scheme verification checks (`checkId.startsWith('identifier.') && checkId.endsWith('.verified')`).
  - Update `waivableBlockers` so only checks with `acceptObs == BLOCKS` (e.g. `identifier.kvk.verified` in NL) require an approval waiver if not satisfied.
- In `DecisionPanel.vue`:
  - `checksOf(decision)` automatically renders each scheme check as a distinct row below "Company registration is valid", displaying its specific outcome icon and message.
  - Decouple `setAnswer`: Answering Yes/No on `valid-registered-company` sends `POST /decisions/{id}/verify` or `reject` per TDR-0018, while identifier verification can be triggered individually per identifier or via a dedicated "Verify all identifiers" utility.
- In `RequestDetailsView.vue`:
  - Display verify and reject buttons on each identifier row in the identifiers card, calling `POST /v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify` and `reject`.

#### 4. i18n Translation Keys
Add keys in `messages.json` / `en.json` / `nl.json`:
- `onboarding.evaluation.identifier.kvk.verified`: "KvK number is verified" / "KvK-nummer is geverifieerd"
- `onboarding.evaluation.identifier.kbo.verified`: "KBO/BCE number is verified" / "KBO-nummer is geverifieerd"
- `onboarding.evaluation.identifier.euid.verified`: "EUID is verified" / "EUID is geverifieerd"
- `onboarding.evaluation.identifier.vat.verified`: "VAT number is verified" / "Btw-identificatienummer is geverifieerd"
- `onboarding.evaluation.identifier.lei.verified`: "LEI is verified" / "LEI is geverifieerd"

### Proposed TDR-0056 Specification
- **File**: `docs/ai/adrs/TDR-0056-per-scheme-identifier-verification-checks.md`
- **Status**: `Proposed`
- **Deciders**: Hartmut Benz, Arjan Lobbezoo
- **Content**: Documents the decision to retire monolithic `identifier.verified` in favor of per-scheme checks, decoupling admin acceptance answers from legal identifier writes, and establishing per-scheme severity assignments.

### Risks & Mitigations
- **Risk**: A request carries an unusual or newly introduced identifier scheme not matched by existing checks.
  - *Mitigation*: The checks return `NOT_APPLICABLE` when a scheme is absent. If an intake country introduces a new scheme, creating a corresponding `OnboardingCheck` bean is a modular, one-file addition.
- **Risk**: Overriding approval in NL currently references `identifier.verified`.
  - *Mitigation*: `ApprovalModal` dynamically computes waivable blockers from `Evaluation.approvalBlockers()`, so it automatically surfaces `identifier.kvk.verified` without hardcoded check IDs.

# Testing

### Validation Approach
Verification follows the testing pyramid established in `ADR-00023` and `ctn-coding-standards.md`:
- **Tier 1 (Unit Tests)**: Quarkus CDI tests for new `OnboardingCheck` implementations and country evaluators. Pure TypeScript tests for `reviewDecision.ts`.
- **Tier 2 (Integration & Contract Tests)**: REST endpoint tests in `OnboardingEvaluationEndpointTest` and `AttributeLifecycleIT`. Vitest component tests in `DecisionPanel.spec.ts` using mock payloads.
- **Tier 3/4 (End-to-End)**: Verify through existing Cypress / Playwright flows that admin approval functions as expected for verified requests.

### Key Scenarios

#### 1. Per-Scheme Outcome Derivation
- Request has no VAT identifier -> `IdentifierVatVerifiedCheck` evaluates to `NOT_APPLICABLE`.
- Request has Pending KvK identifier -> `IdentifierKvkVerifiedCheck` evaluates to `PENDING`.
- Admin verifies KvK identifier via REST API -> `IdentifierKvkVerifiedCheck` re-evaluates to `SATISFIED`.
- Request has Rejected EUID identifier -> `IdentifierEuidVerifiedCheck` evaluates to `FAILED`.

#### 2. Evaluator Composition & Severity Gating (NL Intake)
- Request with verified KvK (`SATISFIED`) and pending VAT (`PENDING`):
  - `Evaluation.blocksApproval()` evaluates to `false` because `identifier.vat.verified` is `Severity.ADVISORY`.
  - Admin can approve without needing a waiver for VAT.
- Request with pending KvK (`PENDING`):
  - `Evaluation.blocksApproval()` evaluates to `true` because `identifier.kvk.verified` is `Severity.BLOCKS`.
  - In NL, admin can override by ticking the waiver checkbox for "KvK number is verified" with a mandatory note.

#### 3. Frontend Decision Panel Rendering
- Mount `DecisionPanel.vue` with an evaluation containing `identifier.kvk.verified` and `identifier.vat.verified`.
- Assert that both checks appear as individual rows under "Company registration is valid" with their respective labels and outcome icons.
- Verify that clicking Yes/No on "Company registration is valid" updates the decision state without permanently locking the row if individual identifier verification is handled separately.

### Edge Cases
- **Multiple Identifiers of the Same Scheme**: A request with two VAT numbers (one Verified, one Pending). The VAT check must remain `PENDING` until both are `Verified`. If one is `Rejected`, it must yield `FAILED`.
- **Enrichment Delta**: Verify that `EvaluationDelta.between()` correctly detects state transitions when an enricher or admin moves a specific scheme identifier from `Pending` to `Verified`.
- **No Identifiers**: If a request has no identifiers at all, `IdentifierPresentCheck` fails, and all scheme verification checks return `NOT_APPLICABLE`.

### Test Changes
- **Add**:
  - `asr-service/src/test/java/org/bdinetwork/marketplace/asr/checks/IdentifierSchemeVerifiedCheckTest.java`
- **Update**:
  - `CtnNlOnboardingEvaluatorTest.java`, `CtnBeOnboardingEvaluatorTest.java`, `CtnDeOnboardingEvaluatorTest.java`
  - `OnboardingEvaluationEndpointTest.java`
  - `asr-frontend/src/main/webui/src/lib/__tests__/reviewDecision.spec.ts`
  - `asr-frontend/src/main/webui/src/views/admin/__tests__/DecisionPanel.spec.ts`

# Delivery Steps

### ✓ Step 1: Implement per-scheme identifier verification checks in asr-service
The `asr-service` backend provides dedicated `OnboardingCheck` implementations for individual legal entity identifier schemes.

- Create static scheme verification checks in `org.bdinetwork.marketplace.asr.checks`: `IdentifierKvkVerifiedCheck` (`identifier.kvk.verified`), `IdentifierKboVerifiedCheck` (`identifier.kbo.verified`), `IdentifierEuidVerifiedCheck` (`identifier.euid.verified`), `IdentifierVatVerifiedCheck` (`identifier.vat.verified`), and `IdentifierLeiVerifiedCheck` (`identifier.lei.verified`).
- Implement scheme matching logic in each check against `request.identifiers`: return `CheckOutcome.NOT_APPLICABLE` when the scheme is not present on the request, `FAILED` when that scheme's identifier is `Rejected`, `PENDING` when `Pending`, and `SATISFIED` when `Verified`.
- Add unit tests for each check in `asr-service/src/test/java/org/bdinetwork/marketplace/asr/checks/` verifying the four outcomes (`NOT_APPLICABLE`, `PENDING`, `SATISFIED`, `FAILED`).
- Deprecate or remove the monolithic `IdentifierVerifiedCheck` and update existing tests referencing `identifier.verified` to use the scheme-specific check IDs.

### ✓ Step 2: Compose scheme checks with country-specific severities in evaluators
Country evaluators explicitly compose scheme verification checks under `valid-registered-company` with tailored severities.

- Update `CtnNlOnboardingEvaluator` to inject and compose `IdentifierKvkVerifiedCheck` (`acceptObs = BLOCKS`), `IdentifierEuidVerifiedCheck` (`acceptObs = ADVISORY`), `IdentifierVatVerifiedCheck` (`acceptObs = ADVISORY`), and `IdentifierLeiVerifiedCheck` (`acceptObs = ADVISORY`) under `VALID_REGISTERED_COMPANY`.
- Update `CtnBeOnboardingEvaluator` to inject and compose `IdentifierKboVerifiedCheck` (`acceptObs = ADVISORY`), `IdentifierVatVerifiedCheck` (`acceptObs = ADVISORY`), and `IdentifierEuidVerifiedCheck` (`acceptObs = ADVISORY`).
- Update `CtnDeOnboardingEvaluator` to inject and compose `IdentifierEuidVerifiedCheck` (`acceptObs = BLOCKS_TECHNICAL` or `BLOCKS` non-overridable) under `VALID_REGISTERED_COMPANY`.
- Update evaluator unit tests in `CtnNlOnboardingEvaluatorTest`, `CtnBeOnboardingEvaluatorTest`, and `CtnDeOnboardingEvaluatorTest` to verify requirement composition, rollup calculation, and override ceilings.

### ✓ Step 3: Update frontend review logic, decision panel rendering, and identifier actions
The admin DecisionPanel renders individual scheme verification checks below 'Company registration is valid', and identifier verification workflows are aligned.

- Update `reviewDecision.ts` (`evaluateReview`) to recognize scheme verification checks (matching `identifier.*.verified`) instead of a single static `identifier.verified` ID.
- Ensure `DecisionPanel.vue` renders all composed scheme verification checks in `checksOf(decision)` under `valid-registered-company`, showing distinct outcome icons and localized labels for KvK, KBO, EUID, VAT, and LEI.
- Provide per-identifier verify/reject action controls on identifier items in `RequestDetailsView.vue` invoking existing endpoints `POST /v1/onboarding-requests/{requestId}/identifiers/{identifierId}/verify` and `reject`.
- Ensure `DecisionPanel.vue` Yes/No answer behaves as a revisable acceptance decision per TDR-0018 once identifier verification is decoupled, preventing unintended permanent row locking.
- Update frontend unit tests in `DecisionPanel.spec.ts` and `reviewDecision.spec.ts` to assert per-scheme check rendering, warnings, and waiver behavior.

### ✓ Step 4: Document technical decision record TDR-0056 and update architecture docs
Architecture records and reference documentation reflect the per-scheme check structure.

- Author `docs/ai/adrs/TDR-0056-per-scheme-identifier-verification-checks.md` using `TDR-TEMPLATE.md` at status `Proposed`, recording context, considered options, decision outcome, rationale, and consequences.
- Register `TDR-0056` in `docs/ai/adrs/README.md`.
- Verify cross-references in `docs/arc42/09-decisions/00024-onboarding-evaluator-seam.md`, `TDR-0016`, and `TDR-0018` to maintain doc-link integrity under `DocReferenceLinkTest`.