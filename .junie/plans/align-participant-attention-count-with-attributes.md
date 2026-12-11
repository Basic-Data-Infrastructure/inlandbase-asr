---
sessionId: session-260921-131155-1rue
---

# Root Cause Analysis

### Problem Statement
When an onboarding request is approved and the participant logs into the ASR self-service portal, the summary strip displays a warning tile:
```text
2 items need your attention
Oldest verification: 21 Sept 2026
Identifiers →
```
Yet upon clicking **Identifiers →**, all identifiers (and Terms & Conditions) show a green **Verified** status chip.

### Root Cause Analysis
1. **Approval Auto-Verification (TDR-0060 & TDR-0061)**:
   - When an onboarding request is approved, `OnboardingTransitionsImpl.autoVerifyPrimaryAndDerivedIdentifiers` sets `identifier.validationStatus = AttributeWithEvidence.Status.Verified` for primary and machine-derived identifiers.
   - `autoVerifyTermsAndConditions` sets `termsAndConditionsSigned.validationStatus = AttributeWithEvidence.Status.Verified`.
   - Crucially, TDR-0060 and TDR-0061 explicitly decided **against** mutating underlying `Evidence` entities (such as `TermsAndConditionsSignature` or uploaded documents) to `Approved`. Evidence rows represent immutable provenance records of submissions and checks. Consequently, the `TermsAndConditionsSignature` evidence row (and any uploaded document evidence) remains with `validationStatus = Evidence.Status.Pending`.

2. **COMP-954 Tab Restructuring**:
   - Originally (COMP-383, COMP-397), the profile included a standalone **Verification** tab displaying an evidence table. The attention tile counted raw evidence rows that were not `Approved` (`attentionCount(evidenceRows)`).
   - In COMP-954 (2026-08-31 design drop), the **Verification** tab was removed and replaced by a read-only **Documents** tab. The attention tile's link was redirected to the **Identifiers** tab.
   - However, the attention count calculation in `ParticipantProfileView.vue` and `profileRows.ts` was **never updated**:
     ```ts
     const evidence = computed(() => (profile.value ? evidenceRows(t, te, profile.value) : []))
     const attention = computed(() => attentionCount(evidence.value))
     ```
     `attentionCount` still counts `evidenceRows.filter(row => row.status !== 'Approved')`.

3. **The Disconnect**:
   - The tile reports `2 items need your attention` because 2 raw `Evidence` rows (e.g. `TermsAndConditionsSignature` and another unvetted/pending evidence row) are not `Approved`.
   - The tile directs the user to **Identifiers →**.
   - On the **Identifiers** tab, only `identifier.validationStatus` and `terms.validationStatus` are rendered, and both are `Verified`.
   - The participant is warned about items they cannot see, cannot fix, and which are already verified according to the register's business rules.

# Requirements

### Overview & Goals
Align the participant profile attention tile calculation with the current profile tab model (COMP-954) so that:
1. The attention count reflects the actual attributes needing attention on the **Identifiers** tab (`Pending` or `Rejected` identifiers and terms).
2. When an onboarding request is approved and all primary/derived identifiers and terms are `Verified`, the attention count is `0`, displaying the green "All current" confirmation.
3. If any identifier or term requires attention, the count accurately reflects the number of non-verified items visible on the **Identifiers** tab.

### Scope
- **In Scope**:
  - Author a builder-tier Technical Decision Record (`TDR-0062`) documenting the alignment.
  - Update `attentionCount` in `asr-frontend/src/main/webui/src/views/participant/profileRows.ts`.
  - Update `ParticipantProfileView.vue` to calculate attention from attribute validation statuses.
  - Update unit and component tests in `profileRows.spec.ts` and `ParticipantProfileView.spec.ts`.
- **Out of Scope**:
  - Mutating backend `Evidence` entities during approval (explicitly prohibited by TDR-0060 and TDR-0061).
  - Modifying the Documents tab or document viewing/downloading logic.
  - Admin portal `ParticipantDetailView.vue` (which does not use an attention tile).

### User Stories
- **As an onboarded participant**, when my onboarding request is approved and all my identifiers and agreements are verified, I want my profile summary strip to confirm that all my information is current, so that I am not alarmed by spurious warnings.
- **As an onboarded participant**, if an identifier is rejected or pending renewal (e.g. an expired LEI), I want the attention tile to indicate the exact number of attributes requiring action and link me directly to where they are displayed.

# Technical Design

### Current Implementation
- `asr-frontend/src/main/webui/src/views/participant/profileRows.ts`:
  ```ts
  export function attentionCount(rows: EvidenceRow[]): number {
    return rows.filter((row) => row.status !== 'Approved').length
  }
  ```
- `asr-frontend/src/main/webui/src/views/participant/ParticipantProfileView.vue`:
  ```vue
  const evidence = computed(() => (profile.value ? evidenceRows(t, te, profile.value) : []))
  const attention = computed(() => attentionCount(evidence.value))
  ```

### Key Decisions
1. **Derive Attention from Attributes, Not Raw Evidence**:
   - *Decision*: Change `attentionCount` to evaluate `ParticipantProfile.identifiers` and `termsAndConditions`. An item requires attention if its `validationStatus !== 'Verified'` (i.e. `Pending` or `Rejected`).
   - *Rationale*: Since COMP-954 removed the Verification tab, the Identifiers tab is the only user-facing surface showing validation status chips. The tile's arrow button links to `Identifiers →`. Counting attribute validation statuses eliminates the false alarm and ensures 1:1 parity between what the tile reports and what the user sees upon clicking the link.
2. **Preserve `oldestEvidenceDate`**:
   - *Decision*: Keep `oldestEvidenceDate` tracking the stalest evidence timestamp (`updatedAt`/`createdAt`) across the profile.
   - *Rationale*: The date answers "How fresh/stale is the verification on record?", which is independently useful and truthfully derived from recorded evidence timestamps.
3. **Record TDR-0062**:
   - *Decision*: Create `docs/ai/adrs/TDR-0062-participant-profile-attention-count-derived-from-attribute-status.md` following project ADR/TDR guidelines before implementing.

### Proposed Changes
1. **`profileRows.ts`**:
   ```ts
   /**
    * How many attributes on the profile require participant or administrator attention.
    * An attribute needs attention if its validationStatus is not Verified (i.e. Pending or Rejected).
    */
   export function attentionCount(profile: ParticipantProfile): number {
     const unverifiedIdentifiers = (profile.identifiers ?? []).filter(
       (id) => id.validationStatus !== 'Verified',
     ).length
     const unverifiedTerms =
       profile.termsAndConditions && profile.termsAndConditions.validationStatus !== 'Verified' ? 1 : 0
     return unverifiedIdentifiers + unverifiedTerms
   }
   ```
2. **`ParticipantProfileView.vue`**:
   - Compute `attention = computed(() => (profile.value ? attentionCount(profile.value) : 0))`.
   - Retain `oldestDate = computed(() => oldestEvidenceDate(evidence.value))`.

### Affected Files
- `docs/ai/adrs/TDR-0062-participant-profile-attention-count-derived-from-attribute-status.md` (new)
- `docs/ai/adrs/README.md` (updated index)
- `asr-frontend/src/main/webui/src/views/participant/profileRows.ts`
- `asr-frontend/src/main/webui/src/views/participant/ParticipantProfileView.vue`
- `asr-frontend/src/main/webui/src/views/participant/__tests__/profileRows.spec.ts`
- `asr-frontend/src/main/webui/src/views/participant/__tests__/ParticipantProfileView.spec.ts`

# Testing

### Validation Approach
Verify behavior through Vitest unit and component tests in `asr-frontend/src/main/webui`:
- Run existing and updated tests via `npx vitest run`.

### Key Scenarios
1. **Fully Verified Profile (Standard Post-Approval State)**:
   - Profile with KvK (Verified), EUID (Verified), Terms & Conditions (Verified), even with `Pending` underlying evidence rows (e.g. `TermsAndConditionsSignature`).
   - Expected: `attention === 0`, tile displays `allCurrent` ("Everything the register holds is current" / "Alles wat het register heeft vastgelegd is actueel"), style is `bg-status-approved-soft`.
2. **Profile with Rejected or Pending Identifier**:
   - Profile with KvK (Verified), LEI (Rejected), Terms & Conditions (Verified) (as in `PARTICIPANT_PROFILE_FIXTURE`).
   - Expected: `attention === 1`, tile displays "1 item needs your attention" (`attentionOne`), style is `bg-status-review-soft`.
3. **Profile with Unverified Terms & Conditions**:
   - Profile with KvK (Verified) and Terms & Conditions (Pending).
   - Expected: `attention === 1`.
4. **Link Navigation**:
   - Clicking `Identifiers →` switches `activeTab` to `identifiers` where the unverified status chip is clearly visible.

# Delivery Steps

### ✓ Step 1: Record Technical Decision (TDR-0062)
A proposed TDR in `docs/ai/adrs/` records the architectural alignment between the COMP-954 tab restructuring and the participant profile attention tile calculation.

- Check the highest allocated TDR number in `docs/ai/adrs/` (determining `TDR-0062`).
- Author `docs/ai/adrs/TDR-0062-participant-profile-attention-count-derived-from-attribute-status.md` based on `TDR-TEMPLATE.md`.
- Document the problem (COMP-954 dropped the Verification tab, decoupling user-visible attributes from raw evidence rows; TDR-0060/TDR-0061 intentionally preserve evidence provenance without mutating evidence rows to Approved).
- Record the chosen option: deriving `attentionCount` from `ParticipantProfile.identifiers` and `termsAndConditions` validation status (`validationStatus !== 'Verified'`).
- Update `docs/ai/adrs/README.md` index with the new record.

### ✓ Step 2: Align attention count logic in profileRows.ts and ParticipantProfileView.vue
The participant profile computes attention items from non-verified identifiers and terms, displaying 'All current' when an approved participant's attributes are verified.

- Update `attentionCount` in `asr-frontend/src/main/webui/src/views/participant/profileRows.ts` to accept `ParticipantProfile` (or an attributes slice) and count identifiers with `validationStatus !== 'Verified'`, plus `termsAndConditions` when present and `validationStatus !== 'Verified'`.
- Update `ParticipantProfileView.vue` to bind `attention` to the new attribute-driven `attentionCount(profile.value)`.
- Ensure `oldestEvidenceDate` continues to provide the stalest evidence timestamp for display in the tile subline.
- Verify template styling and i18n bindings: `attention === 0` renders `bg-status-approved-soft` and `allCurrent`, while `attention > 0` renders `bg-status-review-soft` and links to `identifiers`.

### ✓ Step 3: Update unit and component tests in asr-frontend
Vitest suites for profile row mapping and the participant profile component pass and explicitly assert attribute-driven attention count behavior.

- Update `asr-frontend/src/main/webui/src/views/participant/__tests__/profileRows.spec.ts` to verify `attentionCount` against profiles with all-verified attributes (returns 0), rejected identifiers (returns 1), and pending terms.
- Update `asr-frontend/src/main/webui/src/views/participant/__tests__/ParticipantProfileView.spec.ts` to reflect that `PARTICIPANT_PROFILE_FIXTURE` (which has 1 rejected LEI identifier and 1 verified KvK) shows 1 item needing attention instead of counting the 2 underlying evidence items.
- Add test coverage asserting that an approved participant with all identifiers and terms verified shows "Everything the register holds is current" (`allCurrent`) without warnings.
- Run frontend test suite (`npx vitest run`) to confirm zero regressions.