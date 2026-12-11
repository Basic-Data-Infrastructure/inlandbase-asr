package org.bdinetwork.asr.attribute;

import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins ADR-00032 §3's support read: an attestation counts as its evidence's status, so it is supported by Approved
/// evidence, awaiting judgement on Pending evidence, and unsupported on Rejected or Expired evidence.
class AttestationSupportTest {

    @ParameterizedTest(name = "{0}")
    @EnumSource(Evidence.Status.class)
    @DisplayName("each evidence status maps to one support value")
    void attestationSupport_followsItsEvidenceStatus(Evidence.Status status) {
        var identifier = identifier();
        var evidence = evidence(status);
        identifier.addEvidence(evidence, Set.of(AttestationType.PRESENT, AttestationType.ACTIVE));

        assertThat(identifier.attestationSupport()).hasSize(2).allSatisfy(
                (attestation, support) -> assertThat(support).isEqualTo(expectedSupport(status)));
    }

    @Test
    @DisplayName("the mapping covers exactly the four evidence statuses")
    void evidenceStatus_hasTheFourValuesTheMappingCovers() {
        assertThat(Evidence.Status.values()).hasSize(4);
    }

    @Test
    @DisplayName("each attestation takes the support of its own evidence")
    void attestationSupport_isPerAttestationEvidence() {
        var identifier = identifier();
        var approved = evidence(Evidence.Status.Approved);
        var rejected = evidence(Evidence.Status.Rejected);
        identifier.addEvidence(approved, Set.of(AttestationType.PRESENT));
        identifier.addEvidence(rejected, Set.of(AttestationType.ACTIVE));

        var byType = identifier.attestationSupport().entrySet().stream()
                .collect(Collectors.toMap(entry -> entry.getKey().attestationType, Map.Entry::getValue));

        assertThat(byType).containsExactlyInAnyOrderEntriesOf(Map.of(AttestationType.PRESENT,
                AttestationSupport.Supported, AttestationType.ACTIVE, AttestationSupport.Unsupported));
    }

    /// The expected value, written as an exhaustive switch with no default so a fifth status fails to compile here.
    private static AttestationSupport expectedSupport(Evidence.Status status) {
        return switch (status) {
        case Approved -> AttestationSupport.Supported;
        case Pending -> AttestationSupport.AwaitingJudgement;
        case Rejected, Expired -> AttestationSupport.Unsupported;
        };
    }

    private static LegalEntityIdentifier identifier() {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "68750110");
        return identifier;
    }

    private static Evidence evidence(Evidence.Status status) {
        var evidence = new Evidence();
        evidence.type = EvidenceTypes.REGISTER_EXTRACT;
        evidence.source = Evidence.Source.Automatic;
        evidence.validationStatus = status;
        return evidence;
    }
}
