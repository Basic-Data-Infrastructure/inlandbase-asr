package org.bdinetwork.asr.onboarding.internal;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.PromotionMode;
import org.bdinetwork.asr.onboarding.PromotionPolicy;
import org.bdinetwork.asr.onboarding.PromotionSelector;
import org.bdinetwork.asr.participant.IdentifierRanking;
import org.bdinetwork.asr.participant.OrganizationAliasSchemesStub;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins how a [PromotionPolicy]'s selectors resolve against one request, and which statuses each mode
/// refuses (TDR-CORE-0071).
class PromotionSetTest {

    private static final IdentifierRanking NL = IdentifierRanking.forCountry(OrganizationAliasSchemesStub.asShipped(),
            "NL");

    private static final Set<PromotionSelector> ALL = Set.of(PromotionSelector.ALL_DECISION_ATTRIBUTES,
            PromotionSelector.PRIMARY_IDENTIFIER, PromotionSelector.DERIVED_IDENTIFIERS);

    private static final DecisionAdvice COMPANY = new DecisionAdvice("valid-registered-company", null, List.of());

    private static final DecisionAdvice TERMS = new DecisionAdvice("terms-and-conditions-accepted", null, List.of());

    private final LegalEntityIdentifier kvk = identifier("urn:iso6523:0106:68750110", Status.Pending);

    private final LegalEntityIdentifier euid = derived(identifier("urn:bdi:legal-id:euid:NLNHR.68750110",
            Status.Pending));

    private final LegalEntityIdentifier secondaryLei = identifier("urn:iso6523:0199:969500Q2K430W8000000",
            Status.Pending);

    @Test
    @DisplayName("primary per ranking, derived per attestation, secondary left out")
    void identifiers_arePrimaryPerRankingAndDerivedPerAttestation_secondaryExcluded() {
        var set = PromotionSet.of(policy(PromotionMode.VERIFY_ON_PROMOTION, ALL), NL, List.of(secondaryLei, euid, kvk),
                List.of(), Map.of());

        assertThat(set.identifiers()).containsExactly(kvk, euid);
    }

    @Test
    @DisplayName("soft-deleted derivation evidence: not derived")
    void identifiers_leaveOutADerivationWhoseEvidenceIsSoftDeleted() {
        var orphan = identifier("urn:bdi:legal-id:euid:NLNHR.12345678", Status.Pending);
        var evidence = new Evidence();
        evidence.deleted = true;
        orphan.addEvidence(evidence, List.of(AttestationType.DERIVED));

        var set = PromotionSet.of(policy(PromotionMode.VERIFY_ON_PROMOTION, ALL), NL, List.of(kvk, orphan),
                List.of(), Map.of());

        assertThat(set.identifiers()).containsExactly(kvk);
    }

    @Test
    @DisplayName("each selector selects only its own attributes")
    void selectors_eachSelectOnlyTheirOwnAttributes() {
        var identifiers = List.of(kvk, euid);
        var declared = List.of(COMPANY, TERMS);

        var primaryOnly = PromotionSet.of(policy(PromotionMode.VERIFY_ON_PROMOTION,
                Set.of(PromotionSelector.PRIMARY_IDENTIFIER)), NL, identifiers, declared, Map.of());
        var derivedOnly = PromotionSet.of(policy(PromotionMode.VERIFY_ON_PROMOTION,
                Set.of(PromotionSelector.DERIVED_IDENTIFIERS)), NL, identifiers, declared, Map.of());
        var decisionsOnly = PromotionSet.of(policy(PromotionMode.VERIFY_ON_PROMOTION,
                Set.of(PromotionSelector.ALL_DECISION_ATTRIBUTES)), NL, identifiers, declared, Map.of());

        assertThat(primaryOnly.identifiers()).containsExactly(kvk);
        assertThat(primaryOnly.decisions()).isEmpty();
        assertThat(derivedOnly.identifiers()).containsExactly(euid);
        assertThat(decisionsOnly.identifiers()).isEmpty();
        assertThat(decisionsOnly.decisions()).containsExactly(COMPANY, TERMS);
    }

    @Test
    @DisplayName("verify on promotion: Rejected refuses, Pending does not")
    void verifyOnPromotion_refusesRejectedOnly() {
        var rejectedKvk = identifier("urn:iso6523:0106:11111111", Status.Rejected);

        var set = PromotionSet.of(policy(PromotionMode.VERIFY_ON_PROMOTION, ALL), NL, List.of(rejectedKvk, euid),
                List.of(COMPANY, TERMS), Map.of(COMPANY.decisionId(), Status.Rejected, TERMS.decisionId(),
                        Status.Pending));

        assertThat(set.refusals()).extracting(ViolationError::field)
                .containsExactly("urn:iso6523:0106:11111111", "valid-registered-company");
        assertThat(set.refusals()).extracting(ViolationError::message)
                .allSatisfy(message -> assertThat(message).contains("Rejected"));
    }

    @Test
    @DisplayName("verify on promotion: a Rejected secondary does not refuse")
    void verifyOnPromotion_ignoresARejectedAttributeOutsideTheSet() {
        var rejectedSecondary = identifier("urn:iso6523:0199:969500Q2K430W8000001", Status.Rejected);

        var set = PromotionSet.of(policy(PromotionMode.VERIFY_ON_PROMOTION, ALL), NL, List.of(kvk, rejectedSecondary),
                List.of(), Map.of());

        assertThat(set.refusals()).isEmpty();
    }

    @Test
    @DisplayName("require verified: Pending and Rejected refuse, Verified passes")
    void requireVerified_refusesPendingAndRejected() {
        var verifiedKvk = identifier("urn:iso6523:0106:22222222", Status.Verified);

        var set = PromotionSet.of(policy(PromotionMode.REQUIRE_VERIFIED, ALL), NL, List.of(verifiedKvk, euid),
                List.of(COMPANY, TERMS), Map.of(COMPANY.decisionId(), Status.Verified, TERMS.decisionId(),
                        Status.Rejected));

        assertThat(set.refusals()).extracting(ViolationError::field)
                .containsExactly("urn:bdi:legal-id:euid:NLNHR.68750110", "terms-and-conditions-accepted");
        assertThat(set.refusals().getFirst().message()).contains("Pending");
    }

    @Test
    @DisplayName("require verified: a declared decision without a row reads Pending")
    void requireVerified_readsADecisionWithoutARowAsPending() {
        var set = PromotionSet.of(
                policy(PromotionMode.REQUIRE_VERIFIED, Set.of(PromotionSelector.ALL_DECISION_ATTRIBUTES)),
                NL, List.of(), List.of(COMPANY), Map.of());

        assertThat(set.refusals()).extracting(ViolationError::field).containsExactly("valid-registered-company");
    }

    @Test
    @DisplayName("require verified: all Verified, no refusal")
    void requireVerified_admitsAllVerified() {
        var verifiedKvk = identifier("urn:iso6523:0106:33333333", Status.Verified);

        var set = PromotionSet.of(policy(PromotionMode.REQUIRE_VERIFIED, ALL), NL, List.of(verifiedKvk),
                List.of(COMPANY), Map.of(COMPANY.decisionId(), Status.Verified));

        assertThat(set.refusals()).isEmpty();
    }

    private static PromotionPolicy policy(PromotionMode mode, Set<PromotionSelector> selectors) {
        return new PromotionPolicy() {
            @Override
            public Set<PromotionSelector> selectors() {
                return selectors;
            }

            @Override
            public PromotionMode mode() {
                return mode;
            }
        };
    }

    private static LegalEntityIdentifier identifier(String uri, Status status) {
        var identifier = new LegalEntityIdentifier();
        identifier.id = UUID.randomUUID();
        identifier.identifierUri = IdentifierUri.of(uri);
        identifier.validationStatus = status;
        return identifier;
    }

    private static LegalEntityIdentifier derived(LegalEntityIdentifier identifier) {
        identifier.addEvidence(new Evidence(), List.of(AttestationType.DERIVED));
        return identifier;
    }
}
