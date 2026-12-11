package org.bdinetwork.asr.onboarding.internal.persistence;

import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.governance.TermsAndConditionsService;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.TestTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Persists an [OnboardingDecisionAttribute] with signature evidence, the same shape a signed Terms and Conditions
/// takes since COMP-712 retired the standalone `terms_and_conditions_signed` table.
@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class OnboardingDecisionAttributeRepositoryTest {

    @Inject
    OnboardingDecisionAttributeRepository repository;

    @Inject
    OnboardingRequestRepository requestRepository;

    @Inject
    TermsAndConditionsService termsAndConditionsService;

    @Inject
    OnboardingFixtures fixtures;

    @BeforeEach
    void setUp() {
        fixtures.deleteAllOnboardingData();
        repository.getEntityManager().clear();
    }

    @Test
    @TestTransaction
    void persist_worksWithSignatureEvidence() {
        var tc = termsAndConditionsService.findCurrentForLocale("en").get();
        var signerId = UUID.randomUUID();

        var signed = new OnboardingDecisionAttribute();
        signed.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;
        signed.setValidationStatus(AttributeWithEvidence.Status.Verified);

        var signature = termsAndConditionsService.sign(tc, new Actor(signerId));

        var evidence = new Evidence();
        evidence.type = EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE;
        evidence.validationStatus = Evidence.Status.Approved;
        evidence.source = Evidence.Source.Automatic;
        evidence.termsAndConditionsSignature = signature;
        signed.addEvidence(evidence, Set.of(AttestationType.ACCEPTED));

        repository.persistAndFlush(signed);

        var saved = repository.findById(signed.id);
        assertThat(saved).isNotNull();
        assertThat(saved.getValidationStatus()).isEqualTo(AttributeWithEvidence.Status.Verified);
        assertThat(saved.getEvidences()).hasSize(1);

        var savedEvidence = saved.getEvidences().get(0);
        assertThat(savedEvidence.type).isEqualTo(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE);
        assertThat(savedEvidence.termsAndConditionsSignature).isNotNull();
        assertThat(savedEvidence.termsAndConditionsSignature.termsAndConditions.version).isEqualTo("2.0.0");
        assertThat(savedEvidence.termsAndConditionsSignature.signerUserId).isEqualTo(signerId);
        assertThat(saved.createdAt).isNotNull();
    }

    /// A judgement row shares `resolution IS NULL` with a decision-answer row, so it must be excluded on its own
    /// `judgement` flag rather than by `type` — a check id such as `register.manual-judgement` is not a value
    /// `findAnswer`/`answersByDecisionId` know to reject any other way.
    @Test
    @TestTransaction
    void judgementRow_isInvisibleToFindAnswerAndAnswersByDecisionId() {
        var owningRequest = new OnboardingRequest();
        owningRequest.markCreated();
        requestRepository.persistAndFlush(owningRequest);

        var judgement = new OnboardingDecisionAttribute();
        judgement.type = "register.manual-judgement";
        judgement.judgement = true;
        owningRequest.addDecisionAttribute(judgement);
        repository.persistAndFlush(judgement);

        assertThat(repository.findAnswer(owningRequest.id, "register.manual-judgement")).isEmpty();
        assertThat(repository.answersByDecisionId(owningRequest.id)).doesNotContainKey("register.manual-judgement");
        assertThat(repository.findJudgement(owningRequest.id, "register.manual-judgement")).contains(judgement);
    }
}
