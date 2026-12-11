---
sessionId: session-260921-103043-3pta
---

# Requirements

### Overview & Goals
When an onboarding request is approved by an administrator, the applicant is admitted as an active `Participant` ([ADR-00031](../../arc42/09-decisions/00031-onboarding-approval-promotes-to-participant.md)). Currently, while the primary and derived legal entity identifiers are automatically transitioned to `Verified` on approval ([TDR-0060](docs/ai/adrs/TDR-0060-auto-verify-primary-and-derived-identifiers-on-approval.md)), the applicant's signed Terms and Conditions (`terms-and-conditions-signed` attribute) remains in `Pending` validation status unless the administrator manually invoked the compliance verification endpoint prior to clicking "Approve".

The goal of this change is to automatically transition a `Pending` Terms and Conditions signature to `Verified` during `OnboardingTransitions.approve` before admission runs, recording the transition in the audit log and ensuring that the admitted `Participant` holds a verified Terms and Conditions record.

### Scope
- **In Scope**:
  - Automatically transition `request.termsAndConditionsSigned()` from `AttributeWithEvidence.Status.Pending` to `AttributeWithEvidence.Status.Verified` inside `OnboardingTransitions.approve` prior to `ParticipantAdmission.admit`.
  - Record the transition in the audit log under entity type `"TermsAndConditionsSigned"` with action `Action.Modified` and a `validationStatus` change payload (`Pending -> Verified`).
  - Preserve explicitly `Rejected` Terms and Conditions signatures without overriding them.
  - Support requests where `termsAndConditionsSigned` is absent (no-op).
  - Formalize this policy in builder-facing Technical Decision Record `TDR-0061` and update project documentation.
- **Out of Scope**:
  - Modifying the status of the underlying `Evidence` row (`EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE`) — consistent with manual verification, evidence approval remains distinct from attribute validation.
  - Modifying check evaluations (e.g. `TermsSignedCheck` evaluates presence of signature, not validation status).
  - Changes to the frontend UI components (`RequestDetailsView.vue` already computes display based on `validationStatus`).

### User Stories
- **As an Association Administrator**, when I approve an onboarding request whose Terms and Conditions have been accepted by the applicant, I want the system to automatically verify the Terms and Conditions attribute so that I do not need to manually perform a redundant verification click in the review interface.
- **As an Auditor / Compliance Officer**, I want every automated transition of the Terms and Conditions validation status to be recorded in the audit trail with the approving administrator as the performer so that provenance is clear.
- **As an Administrator**, if I have explicitly rejected the Terms and Conditions during review, I want my rejection preserved upon approval rather than silently overwritten.

### Functional Requirements
1. **Auto-Verification on Approval**:
   - During execution of `OnboardingTransitions.approve`, before calling `ParticipantAdmission.admit`, inspect `request.termsAndConditionsSigned()`.
   - If `termsAndConditionsSigned != null` and its `validationStatus == AttributeWithEvidence.Status.Pending`:
     - Update `validationStatus` to `AttributeWithEvidence.Status.Verified`.
     - Update `updatedBy` to `actor.sub()`.
2. **Audit Logging**:
   - For any transition from `Pending` to `Verified`, record an audit record via `AuditRecorder.record`:
     - `entityType`: `"TermsAndConditionsSigned"`
     - `entityKey`: `signed.id.toString()`
     - `action`: `Action.Modified`
     - `performedBy`: `actor.sub().toString()`
     - `payload`: `new EvidenceService.StatusChange("validationStatus", "Pending", "Verified")`
3. **Preservation of Explicit Decisions**:
   - If `termsAndConditionsSigned.validationStatus == AttributeWithEvidence.Status.Rejected`, do NOT transition it to `Verified` and do NOT emit an audit record.
   - If `termsAndConditionsSigned.validationStatus == AttributeWithEvidence.Status.Verified`, do NOT emit duplicate audit records or mutate the attribute.
4. **Handling Missing Terms**:
   - If `request.termsAndConditionsSigned() == null`, do nothing and proceed with approval.
5. **Participant Admission Propagation**:
   - When `ParticipantAdmission.admit` copies attributes via `giveAttributesTo`, the `participant.termsAndConditionsSigned` must reflect the newly `Verified` status.

### Non-Functional Requirements
- **Consistency**: Follows the identical transition semantics and audit conventions established by manual compliance verification in `OnboardingRequestServiceImpl.transitionTermsAndConditionsSigned` and identifier auto-verification in `TDR-0060`.
- **Atomicity**: The transition and audit logging occur within the existing approval transaction (`@Transactional`), ensuring consistency on rollback.
- **Performance**: Introduces no new network calls or heavy queries; operates directly on the already loaded `OnboardingRequest` aggregate.

# Technical Design

### Current Implementation
- `OnboardingRequest.termsAndConditionsSigned()` resolves the active `OnboardingDecisionAttribute` with `type = "terms-and-conditions-signed"`.
- When an applicant accepts terms during intake, `OnboardingTransitionsImpl.handleTermsAndConditions` creates this row with default `validationStatus = AttributeWithEvidence.Status.Pending` and attaches an `Evidence` row of type `TermsAndConditionsSignature` with `Evidence.Status.Pending`.
- Today, `OnboardingTransitionsImpl.approve` fills unanswered decisions and calls `autoVerifyPrimaryAndDerivedIdentifiers(request, actor)` (per TDR-0060), but does not inspect or mutate `termsAndConditionsSigned`.
- Manual verification via `POST /requests/{requestId}/compliance/verify` delegates to `OnboardingRequestServiceImpl.transitionTermsAndConditionsSigned`, which transitions `signed.validationStatus` from `Pending` to `Verified` and records an audit log under entity type `"TermsAndConditionsSigned"`.

### Key Decisions
1. **Decision Record Tier: TDR-0061 (Technical Decision Record)**
   - *Chosen approach*: Document in `docs/ai/adrs/TDR-0061-auto-verify-terms-and-conditions-on-approval.md`.
   - *Rationale*: Governs builder-level attribute state transition semantics within `OnboardingTransitions`, directly mirroring sister decision `TDR-0060`. Board-level ratification is not required.
2. **Preserve Explicit Rejected Status**
   - *Chosen approach*: Only transition when `validationStatus == AttributeWithEvidence.Status.Pending`. If `Rejected`, preserve it.
   - *Rationale*: Confirmed during grilling interview. Upholds administrative authority by refusing to override explicit negative findings.
3. **Attribute Validation Status Only**
   - *Chosen approach*: Transition `OnboardingDecisionAttribute.validationStatus` to `Verified` without altering the status of underlying `Evidence` rows.
   - *Rationale*: Confirmed during grilling interview. Aligns with `transitionTermsAndConditionsSigned` and `autoVerifyPrimaryAndDerivedIdentifiers`, preserving the architectural boundary between attribute trust and evidence verification.
4. **Graceful Handling of Absent Terms**
   - *Chosen approach*: If `termsAndConditionsSigned == null`, proceed with approval as a no-op.
   - *Rationale*: Confirmed during grilling interview. Avoids failing approvals when terms requirements were bypassed or overridden.

### Proposed Changes
1. **`OnboardingTransitionsImpl.java`**:
   - Extract/extend verification logic in `approve` to include `autoVerifyTermsAndConditions(request, actor)`.
   - Check if `request.termsAndConditionsSigned()` is present and has `validationStatus == Status.Pending`.
   - Transition to `Status.Verified`, set `updatedBy = actor.sub()`, and log an audit record via `auditRecorder.record("TermsAndConditionsSigned", signed.id.toString(), Action.Modified, actor.sub().toString(), ...)`.
2. **`docs/ai/adrs/TDR-0061-auto-verify-terms-and-conditions-on-approval.md`**:
   - Author full specification of TDR-0061 following Michael Nygard template.
3. **`docs/ai/adrs/README.md` and `docs/ai/GLOSSARY.md`**:
   - Register TDR-0061 in index and update glossary/lifecycle descriptions.

### Data Models / Contracts
No database schema or DTO changes are required. The state transition operates on existing fields:
```java
// OnboardingDecisionAttribute
validationStatus: Pending -> Verified
updatedBy: actor.sub()

// Audit Record
entityType: "TermsAndConditionsSigned"
entityKey: signed.id.toString()
action: Action.Modified
performedBy: actor.sub().toString()
payload: { "field": "validationStatus", "from": "Pending", "to": "Verified" }
```

### Components
- `OnboardingTransitionsImpl` (module `asr-service`): Orchestrates approval and performs auto-verification of identifiers and terms before delegating to admission.
- `ParticipantAdmissionImpl` (module `asr-service`): Transfers attributes from request to participant via `giveAttributesTo`; receives already verified T&C.
- `AuditRecorder` (module `asr-service`): Writes structured audit records to `audit_record` table.

### File Structure
- Added:
  - `docs/ai/adrs/TDR-0061-auto-verify-terms-and-conditions-on-approval.md`
  - `asr-service/src/test/java/org/bdinetwork/asr/onboarding/OnboardingApproveAutoVerifyTermsIT.java`
- Modified:
  - `docs/ai/adrs/README.md`
  - `docs/ai/GLOSSARY.md`
  - `asr-service/src/main/java/org/bdinetwork/asr/onboarding/internal/OnboardingTransitionsImpl.java`

### Architecture Diagram
```mermaid
graph TD
    Admin[Admin Actor] -->|approve| Transitions[OnboardingTransitionsImpl.approve]
    Transitions -->|1. verify pending| Identifiers[autoVerifyPrimaryAndDerivedIdentifiers]
    Transitions -->|2. verify pending| Terms[autoVerifyTermsAndConditions]
    Terms -->|record audit| Audit[AuditRecorder]
    Transitions -->|3. admit participant| Admission[ParticipantAdmissionImpl.admit]
    Admission -->|transfer verified attributes| Participant[Participant Entity]
    Admission -->|grant org| Keycloak[Keycloak Organizations]
```

### Risks & Mitigations
- *Risk*: Concurrent modification or racing approvals.
  - *Mitigation*: The entire `OnboardingTransitionsImpl.approve` method is `@Transactional` and operates on a pessimistic/version-checked `OnboardingRequest` root aggregate.
- *Risk*: Inconsistent audit log format.
  - *Mitigation*: Reuses `new EvidenceService.StatusChange("validationStatus", "Pending", "Verified")` and entity type `"TermsAndConditionsSigned"`, matching `OnboardingRequestServiceImpl.transitionTermsAndConditionsSigned`.

# Testing

### Validation Approach
Automated validation via Quarkus integration tests (`@QuarkusTest` tagged `@Tag("requires-database")`) invoking `OnboardingTransitions.approve` and asserting state transitions on persisted entities and audit records via `OnboardingFixtures`.

### Key Scenarios
1. **Auto-Verify Pending T&C on Approval**:
   - Create request with signed T&C (`Status.Pending`).
   - Call `transitions.approve(...)`.
   - Verify `request.termsAndConditionsSigned().validationStatus == Status.Verified`.
   - Verify `participant.termsAndConditionsSigned.validationStatus == Status.Verified`.
   - Verify audit record exists with entity type `"TermsAndConditionsSigned"`, action `Modified`, performer `admin.sub()`, and payload `from: "Pending", to: "Verified"`.
2. **Preserve Explicit Rejected Status**:
   - Create request with signed T&C explicitly transitioned to `Status.Rejected`.
   - Call `transitions.approve(...)`.
   - Verify `request.termsAndConditionsSigned().validationStatus == Status.Rejected`.
   - Verify NO auto-verification audit record was written for `"TermsAndConditionsSigned"`.
3. **No-op when Already Verified**:
   - Create request with signed T&C already in `Status.Verified`.
   - Call `transitions.approve(...)`.
   - Verify status remains `Status.Verified` and no redundant audit record is written.
4. **No-op when Unsigned / Absent**:
   - Create request with no signed T&C attribute.
   - Call `transitions.approve(...)`.
   - Verify approval and participant admission succeed without errors.

### Edge Cases
- Request with multiple approval overrides: verify T&C transitions cleanly alongside override processing.
- Request with both unverified primary identifier and unverified T&C: both transition to `Verified` in the single approval transaction with separate, properly typed audit entries.

### Test Changes
- Create `asr-service/src/test/java/org/bdinetwork/asr/onboarding/OnboardingApproveAutoVerifyTermsIT.java` covering all 4 key scenarios.
- Run `DocReferenceLinkTest` to guarantee markdown documentation link integrity.
- Run architectural test suites (`ModuleBoundaryTest`, `TestConventionTest`).

# Delivery Steps

### ✓ Step 1: Document policy in Technical Decision Record TDR-0061 and AI Context
Technical Decision Record TDR-0061 is documented in docs/ai/adrs/, indexed in README.md, and reflected in docs/ai/GLOSSARY.md.

- Author `docs/ai/adrs/TDR-0061-auto-verify-terms-and-conditions-on-approval.md` defining the approval transition semantics for signed terms and conditions.
- Update `docs/ai/adrs/README.md` to index TDR-0061 in the technical decisions registry.
- Update `docs/ai/GLOSSARY.md` under `Admission / Promotion` and `Terms & Conditions` to reflect that approval auto-verifies pending signed terms.
- Execute `DocReferenceLinkTest` to verify all document cross-references and links resolve cleanly.

### ✓ Step 2: Implement auto-verification of Terms and Conditions in onboarding approval transition
OnboardingTransitionsImpl.approve automatically transitions pending Terms & Conditions signatures to Verified before admission and records the transition to the audit log.

- In `OnboardingTransitionsImpl.approve`, inspect `request.termsAndConditionsSigned()` prior to invoking `admission.admit(request, actor)`.
- If a signed terms attribute exists with `validationStatus == AttributeWithEvidence.Status.Pending`, transition `validationStatus` to `Verified` and stamp `updatedBy = actor.sub()`.
- Preserve explicit administrative `Rejected` statuses without mutation; treat absent terms (`termsAndConditionsSigned == null`) as a graceful no-op.
- Emit an audit entry via `auditRecorder.record` using entity type `"TermsAndConditionsSigned"`, entity key `signed.id.toString()`, action `Modified`, performer `actor.sub().toString()`, and status change payload (`Pending -> Verified`).
- Verify that `ParticipantAdmissionImpl.giveAttributesTo` propagates the newly verified attribute to `participant.termsAndConditionsSigned`.

### ✓ Step 3: Add integration tests verifying T&C auto-verification and audit logging
Automated test suite validates T&C auto-verification, audit trail generation, status preservation, and participant admission propagation.

- Author comprehensive integration tests in `asr-service/src/test/java/org/bdinetwork/asr/onboarding/OnboardingApproveAutoVerifyTermsIT.java` (or extend `OnboardingApprovePromotionTest`).
- Test that approving an onboarding request with `Pending` T&C transitions it to `Verified` on both the request and the resulting `Participant`.
- Test that an audit record is created under entity type `"TermsAndConditionsSigned"` with `Modified` action and `Pending -> Verified` payload.
- Test that explicitly `Rejected` T&C signatures remain `Rejected` upon approval without generating auto-verification audit records.
- Test that already `Verified` T&C signatures are untouched without duplicate audit entries.
- Test that approving a request without a signed T&C attribute proceeds smoothly as a no-op.
- Run the full test suite and verify architectural constraints via `ModuleBoundaryTest` and `TestConventionTest`.