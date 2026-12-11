package org.bdinetwork.asr.onboarding;

import java.util.Objects;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttestationTypeResolver;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// The administrator's verdict on the Terms and Conditions signature goes through the generic evidence route, and
/// `terms.signature-accepted` follows that verdict: awaiting judgement while the signature evidence is Pending,
/// satisfied once it is approved, missing once it is rejected.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class TermsSignatureEvidenceVerdictIT {

    private static final String PATH = "/v1/onboarding-requests/{requestId}";
    private static final String SIGNATURE_ACCEPTED = "terms.signature-accepted";
    private static final SchemeUri SCHEME_DE = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    AttestationTypeResolver attestationTypes;

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void signatureAccepted_pendingSignature_awaitsJudgement() {
        var requestId = seedNlPendingSignature();

        assertThat(outcomeOnTheWire(requestId)).isEqualTo("AWAITING_JUDGEMENT");
    }

    @Test
    void signatureAccepted_afterTheEvidenceIsApproved_isSatisfied() {
        var requestId = seedNlPendingSignature();

        verdict(requestId, "approve");

        assertThat(outcomeOnTheWire(requestId)).isEqualTo("SATISFIED");
    }

    @Test
    void signatureAccepted_afterTheEvidenceIsRejected_isMissing() {
        var requestId = seedNlPendingSignature();

        verdict(requestId, "reject");

        assertThat(outcomeOnTheWire(requestId)).isEqualTo("MISSING");
    }

    /// Germany admits no override of `terms.signature-accepted`, so only the evidence verdict clears it.
    @Test
    void approve_dePendingSignature_refusesNamingSignatureAccepted() {
        var requestId = seedDePendingSignature();

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOfSatisfying(ApprovalBlockedException.class, e -> assertThat(e.violations())
                        .extracting(ViolationError::field).contains(SIGNATURE_ACCEPTED));

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void approve_deSignatureApprovedThroughTheEvidenceRoute_admitsWithoutOverride() {
        var requestId = seedDePendingSignature();

        verdict(requestId, "approve");
        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.Approved);
    }

    /// The seeds attest the signature `accepted` by hand, so they prove the verdict path only while every Intake
    /// Country's signing path attests exactly that.
    @ParameterizedTest
    @ValueSource(strings = { "NL", "BE", "DE" })
    void signingPath_attestsTheSignatureAsTheSeedsDo(String intakeCountry) {
        var signed = new OnboardingDecisionAttribute();
        signed.type = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;

        assertThat(
                attestationTypes.attestationTypes(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE, intakeCountry, signed))
                .isEqualTo(Set.of(AttestationType.ACCEPTED));
    }

    /// An otherwise-approvable NL request in review whose signature, attested `accepted`, awaits the admin's verdict.
    private UUID seedNlPendingSignature() {
        return fixtures.aRequest().legalName("Signature Verdict Probe B.V.")
                .address("Kade 5", "1011 AB", "Amsterdam", "NL").withSignatureAt(Evidence.Status.Pending)
                .in(Status.NeedsReview).id;
    }

    private UUID seedDePendingSignature() {
        return fixtures.aRequest().country("DE")
                .identifier(SCHEME_DE, "DE-" + UUID.randomUUID(), AttributeWithEvidence.Status.Verified)
                .withSignatureAt(Evidence.Status.Pending).in(Status.NeedsReview).id;
    }

    private void verdict(UUID requestId, String verdict) {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/evidence/{evidenceId}/" + verdict, requestId, signatureId(requestId)).then()
                .statusCode(204);
    }

    private UUID signatureId(UUID requestId) {
        return fixtures.withRequest(requestId,
                request -> Objects.requireNonNull(request.termsAndConditionsSigned()).getEvidences().getFirst().id);
    }

    private String outcomeOnTheWire(UUID requestId) {
        var body = given().when().get(PATH + "/evaluation", requestId).then().statusCode(200).extract().body()
                .jsonPath();
        var ids = body.getList("checks.checkId", String.class);
        int index = ids.indexOf(SIGNATURE_ACCEPTED);
        assertThat(index).as("the evaluation declares %s", SIGNATURE_ACCEPTED).isNotNegative();
        return body.getList("checks.outcome", String.class).get(index);
    }
}
