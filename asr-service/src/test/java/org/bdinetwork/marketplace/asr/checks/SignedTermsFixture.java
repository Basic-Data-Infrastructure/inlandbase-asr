package org.bdinetwork.marketplace.asr.checks;

import java.time.Instant;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.attribute.AttestationSupport;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.onboarding.AttestationRead;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.jspecify.annotations.Nullable;

/// An in-memory request carrying a `terms-and-conditions-accepted` attribute, with Terms and Conditions signatures
/// attested [AttestationType#ACCEPTED] the way the signing path records them. Shared by the two signature checks' tests,
/// which read the same attestations.
final class SignedTermsFixture {

    final OnboardingRequest request = new OnboardingRequest();
    final OnboardingDecisionAttribute signed = new OnboardingDecisionAttribute();

    SignedTermsFixture() {
        signed.id = UUID.randomUUID();
        signed.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
        request.addDecisionAttribute(signed);
    }

    /// Adds a live signature at `status`, returning the attestation read a check is expected to declare for it.
    AttestationRead sign(Evidence.Status status) {
        return sign(status, Instant.now(), null, false);
    }

    /// Adds a signature at `status` that is live only when neither `supersededAt` nor `deleted` is set.
    AttestationRead sign(Evidence.Status status, Instant createdAt, @Nullable Instant supersededAt, boolean deleted) {
        var evidence = new Evidence();
        evidence.id = UUID.randomUUID();
        evidence.type = EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE;
        evidence.validationStatus = status;
        evidence.source = Evidence.Source.ByParticipant;
        evidence.createdAt = createdAt;
        evidence.supersededAt = supersededAt;
        evidence.deleted = deleted;
        signed.addEvidence(evidence, Set.of(AttestationType.ACCEPTED));
        var attestation = signed.getAttestations().getLast();
        attestation.id = UUID.randomUUID();
        return new AttestationRead(attestation.id, evidence.id, EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE,
                AttestationType.ACCEPTED, AttestationSupport.of(status));
    }
}
