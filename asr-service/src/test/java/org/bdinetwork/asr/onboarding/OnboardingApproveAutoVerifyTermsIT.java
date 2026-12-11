package org.bdinetwork.asr.onboarding;

import java.lang.reflect.Method;
import java.util.Arrays;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// Upon approval the signed terms, as the `terms-and-conditions-accepted` decision, are promoted like every declared
/// decision under CTN's promotion policy (TDR-CORE-0071): a still-Pending row ends Verified and is audited as a decision
/// answer, an already Verified one is left as it stands, and a Rejected one refuses the approve.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingApproveAutoVerifyTermsIT {

    private static final SchemeUri SCHEME_BE = new SchemeUri("urn:iso6523:0208");
    private static final String TERMS_ACCEPTED = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void approve_movesThePendingTermsDecisionToVerified_andAuditsItAsADecisionAnswer() {
        var request = seedBe();
        var signed = requireSignedTerms(request.id);
        assertThat(signed.validationStatus).isEqualTo(Status.Pending);
        var signedId = signed.id;

        transitions.approve(request.id, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        var reloadedSigned = requireSignedTerms(request.id);
        assertThat(reloadedSigned.id).isEqualTo(signedId);
        assertThat(reloadedSigned.validationStatus).isEqualTo(Status.Verified);
        assertThat(reloadedSigned.updatedBy).isEqualTo(admin.sub());

        var participant = fixtures.allParticipants().getFirst();
        assertThat(fixtures.participantSignedTermsSnapshot(participant.id).validationStatus())
                .isEqualTo(Status.Verified);

        assertThat(termsDecisionAnswers(request.id)).singleElement().satisfies(audit -> {
            assertThat(audit.action()).isEqualTo(Action.Modified);
            assertThat(audit.performedBy()).isEqualTo(admin.sub().toString());
            var payload = Objects.requireNonNull(audit.payload());
            assertThat(payload.path("from").asText()).isEqualTo("Pending");
            assertThat(payload.path("to").asText()).isEqualTo("Verified");
        });
        assertThat(fixtures.auditRecordsFor("TermsAndConditionsSigned", signedId.toString())).isEmpty();
    }

    @Test
    void approve_overARejectedTermsDecision_isRefused_andAdmitsNoParticipant() {
        var request = seedBe();
        fixtures.setTermsAndConditionsValidationStatus(request.id, Status.Rejected);

        assertThatThrownBy(() -> transitions.approve(request.id, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOfSatisfying(ApprovalBlockedException.class, refused -> assertThat(refused.violations())
                        .extracting(ViolationError::field).containsExactly(TERMS_ACCEPTED));

        assertThat(requireSignedTerms(request.id).validationStatus).isEqualTo(Status.Rejected);
        assertThat(fixtures.reload(request.id).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(fixtures.allParticipants()).isEmpty();
        assertThat(termsDecisionAnswers(request.id)).isEmpty();
    }

    @Test
    void approve_leavesAVerifiedTermsDecisionUntouched_withoutASecondAudit() {
        var request = seedBe();
        fixtures.setTermsAndConditionsValidationStatus(request.id, Status.Verified);

        transitions.approve(request.id, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(requireSignedTerms(request.id).validationStatus).isEqualTo(Status.Verified);
        assertThat(termsDecisionAnswers(request.id)).isEmpty();
    }

    @Test
    void approve_verifiesThePendingIdentifierAndTheTermsDecisionInOneTransaction() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        transitions.approve(request.id, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reloadIdentifier(identifierId).validationStatus).isEqualTo(Status.Verified);
        assertThat(requireSignedTerms(request.id).validationStatus).isEqualTo(Status.Verified);

        var participant = fixtures.allParticipants().getFirst();
        List<LegalEntityIdentifier> participantIdentifiers = fixtures.withParticipant(participant.id,
                p -> List.copyOf(p.identifiersViaJoin()));
        assertThat(participantIdentifiers).singleElement()
                .satisfies(id -> assertThat(id.validationStatus).isEqualTo(Status.Verified));
        assertThat(fixtures.participantSignedTermsSnapshot(participant.id).validationStatus())
                .isEqualTo(Status.Verified);
        assertThat(fixtures.auditRecordsFor("LegalEntityIdentifier", identifierId.toString())).singleElement()
                .satisfies(audit -> assertThat(audit.action()).isEqualTo(Action.Modified));
        assertThat(termsDecisionAnswers(request.id)).hasSize(1);
    }

    /// The approve fill is the only promotion of the terms decision, so no dedicated terms auto-verify is left
    /// beside it.
    @Test
    void approve_hasNoDedicatedTermsAutoVerify() throws ClassNotFoundException {
        var transitionsImpl = Class.forName("org.bdinetwork.asr.onboarding.internal.OnboardingTransitionsImpl");

        assertThat(Arrays.stream(transitionsImpl.getDeclaredMethods()).map(Method::getName))
                .doesNotContain("autoVerifyTermsAndConditions");
    }

    /// A BE request in review whose identifier is verified and whose signed terms still await the admin's answer.
    private OnboardingRequest seedBe() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        return fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Verified)
                .in(OnboardingRequest.Status.NeedsReview);
    }

    private OnboardingDecisionAttribute requireSignedTerms(UUID requestId) {
        return fixtures.withRequest(requestId, r -> Objects.requireNonNull(r.termsAndConditionsSigned()));
    }

    /// The request's audited answers to the terms decision.
    private List<OnboardingFixtures.AuditEntry> termsDecisionAnswers(UUID requestId) {
        return fixtures.auditRecordsFor(AttributeTransitions.DECISION_AUDIT_ENTITY_TYPE, requestId.toString()).stream()
                .filter(audit -> TERMS_ACCEPTED
                        .equals(Objects.requireNonNull(audit.payload()).path("decisionId").asText()))
                .toList();
    }
}
