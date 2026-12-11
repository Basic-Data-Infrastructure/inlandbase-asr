package org.bdinetwork.asr.attribute;

import java.time.Instant;
import java.util.Set;

import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of [DerivedIdentifierPolicy]: the status a derivation inherits from its source, and whether
/// enrichment may overwrite an earlier derivation.
class DerivedIdentifierPolicyTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");

    // --- inherited trust: a derivation never claims more than its source has earned ---

    @Test
    void inheritedFromVerifiedSource_isVerified() {
        assertThat(DerivedIdentifierPolicy.inherited(IdentifierView.of(identifier(KVK, "68750110", Status.Verified))))
                .isEqualTo(Status.Verified);
    }

    @Test
    void inheritedFromUnverifiedSource_isPending() {
        assertThat(DerivedIdentifierPolicy.inherited(IdentifierView.of(identifier(KVK, "68750110", Status.Pending))))
                .isEqualTo(Status.Pending);
        assertThat(DerivedIdentifierPolicy.inherited(IdentifierView.of(identifier(KVK, "68750110", Status.Rejected))))
                .isEqualTo(Status.Pending);
    }

    /// A fact may name a source identifier the request no longer carries; the derivation then starts untrusted.
    @Test
    void inheritedFromAbsentSource_isPending() {
        assertThat(DerivedIdentifierPolicy.inherited(null)).isEqualTo(Status.Pending);
    }

    /// A replacement upload supersedes evidence without withdrawing it, so the machine derivation it attests still
    /// shows, and the derivation stays overwritable.
    @Test
    void derivationViewAttestedOnlyBySupersededEvidence_isOverwritable() {
        var derived = derivedIdentifier(RSIN, "333333333");
        derived.getEvidences().forEach(evidence -> evidence.supersededAt = Instant.parse("2026-11-20T10:00:00Z"));

        assertThat(DerivedIdentifierPolicy.isOverwritable(IdentifierView.of(derived))).isTrue();
    }

    // --- the overwrite lock: only an unverified machine derivation may be replaced ---

    @Test
    void unverifiedAutomaticDerivation_isOverwritable() {
        assertThat(DerivedIdentifierPolicy.isOverwritable(IdentifierView.of(derivedIdentifier(RSIN, "333333333"))))
                .isTrue();
    }

    @Test
    void verifiedIdentifier_isNeverOverwritable() {
        var verified = derivedIdentifier(RSIN, "333333333");
        verified.validationStatus = Status.Verified;

        assertThat(DerivedIdentifierPolicy.isOverwritable(IdentifierView.of(verified))).isFalse();
    }

    /// An intake value with no evidence, or only evidence an admin recorded, is not attested derived — the requestor
    /// typed it, so enrichment never overwrites it.
    @Test
    void intakeValueWithoutAutomaticEvidence_isNeverOverwritable() {
        assertThat(DerivedIdentifierPolicy
                .isOverwritable(IdentifierView.of(identifier(RSIN, "222222222", Status.Pending)))).isFalse();

        var manuallyEvidenced = identifier(RSIN, "222222222", Status.Pending);
        var evidence = new Evidence();
        evidence.source = Evidence.Source.ByAdmin;
        evidence.validationStatus = Evidence.Status.Approved;
        manuallyEvidenced.addEvidence(evidence, Set.of(AttestationType.PRESENT));
        assertThat(DerivedIdentifierPolicy.isOverwritable(IdentifierView.of(manuallyEvidenced))).isFalse();
    }

    /// A register extract, a VAT check or an eHerkenning login leaves Automatic evidence on the intake value it
    /// checked, attesting that the value is present, active or the applicant's own; none of those derives the value, so
    /// enrichment still never overwrites it.
    @ParameterizedTest
    @ValueSource(strings = { AttestationType.PRESENT, AttestationType.ACTIVE, AttestationType.IDENTITY })
    void intakeValueWithOnlyAutomaticCheckEvidence_isNeverOverwritable(String checkAttestationType) {
        var checked = identifier(RSIN, "222222222", Status.Pending);
        var evidence = new Evidence();
        evidence.source = Evidence.Source.Automatic;
        evidence.validationStatus = Evidence.Status.Approved;
        checked.addEvidence(evidence, Set.of(checkAttestationType));

        assertThat(DerivedIdentifierPolicy.isOverwritable(IdentifierView.of(checked))).isFalse();
    }

    /// Soft-deleted evidence no longer shows a machine derived the value, so a derivation it alone attests is locked
    /// like an intake value.
    @Test
    void derivationAttestedOnlyBySoftDeletedEvidence_isNeverOverwritable() {
        var derived = derivedIdentifier(RSIN, "333333333");
        derived.getEvidences().forEach(evidence -> evidence.deleted = true);

        assertThat(DerivedIdentifierPolicy.isOverwritable(IdentifierView.of(derived))).isFalse();
    }

    private static LegalEntityIdentifier identifier(SchemeUri scheme, String value, Status status) {
        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, value);
        identifier.validationStatus = status;
        return identifier;
    }

    private static LegalEntityIdentifier derivedIdentifier(SchemeUri scheme, String value) {
        var identifier = identifier(scheme, value, Status.Pending);
        var evidence = new Evidence();
        evidence.source = Evidence.Source.Automatic;
        evidence.validationStatus = Evidence.Status.Approved;
        identifier.addEvidence(evidence, Set.of(AttestationType.DERIVED));
        return identifier;
    }
}
