package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.StreamSupport;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.audit.dto.AuditRecordResp;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.dto.ApproveOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.CheckOverrideReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// ADR-00024 (COMP-923): `terms.signed` states `submitObs = BLOCKS` and `acceptObs = BLOCKS` on the one requirement in
/// every country evaluator, so while the applicant-side submit gate stays unconditional (`OnboardingSubmitRefusalIT`),
/// an admin who reaches `NeedsReview` with an unsigned NL request — a state the submit gate itself never lets an
/// applicant reach, but which [OnboardingFixtures] can seed directly through its own fixture seam — may override the
/// approve-time re-check, since NL raises its override ceiling to `BLOCKS`.
///
/// Driven through the [OnboardingTransitions] seam, as [OnboardingApproveOverrideTest] does, since that is the only
/// production caller of the override-aware approve gate.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingApproveTermsOverrideIT {

    private static final String TERMS_SIGNED = "terms.signed";
    private static final String SIGNATURE_ACCEPTED = "terms.signature-accepted";
    private static final SchemeUri SCHEME_BE = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri SCHEME_DE = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    private final UUID applicant = UUID.randomUUID();

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void approve_unsignedTermsNoOverride_refusesNamingTermsSigned() {
        var requestId = seedUnsigned().id;

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOfSatisfying(ApprovalBlockedException.class,
                        e -> assertThat(e.violations()).extracting(ViolationError::field).contains(TERMS_SIGNED));

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    @Test
    void approve_unsignedTermsWithExplicitOverride_admitsTheParticipant() {
        var requestId = seedUnsigned().id;

        transitions.approve(requestId, admin,
                new ApproveOnboardingReq("Signature confirmed by other means",
                        List.of(new CheckOverrideReq(TERMS_SIGNED, "signature confirmed by phone"),
                                new CheckOverrideReq(SIGNATURE_ACCEPTED, "signature confirmed by phone"))));

        var approved = fixtures.reload(requestId);
        assertThat(approved.status()).isEqualTo(Status.Approved);
        assertThat(approved.participant).isNotNull();
    }

    /// The override lands on the `terms-and-conditions-accepted` decision — the group `terms.signed` is evidence for —
    /// which the approve audit names as overridden, with `terms.signed` among its failing checks.
    @Test
    void approve_unsignedTermsWithExplicitOverride_auditsTheTermsDecisionAsOverridden() {
        var requestId = seedUnsigned().id;

        transitions.approve(requestId, admin,
                new ApproveOnboardingReq("Signature confirmed by other means",
                        List.of(new CheckOverrideReq(TERMS_SIGNED, "signature confirmed by phone"),
                                new CheckOverrideReq(SIGNATURE_ACCEPTED, "signature confirmed by phone"))));

        var payload = Objects.requireNonNull(approvedAudit(requestId).payload());
        var signing = StreamSupport.stream(payload.path("overriddenDecisions").spliterator(), false)
                .filter(decision -> decision.path("decisionId").asText().equals("terms-and-conditions-accepted"))
                .findFirst()
                .orElseThrow(
                        () -> new AssertionError("No terms-and-conditions-accepted override audited in " + payload));
        assertThat(
                StreamSupport.stream(signing.path("notGoodCheckIds").spliterator(), false).map(check -> check.asText()))
                .contains(TERMS_SIGNED);
    }

    /// The audit trail names the override itself — the admin's reason and the overridden checkId.
    @Test
    void approve_unsignedTermsWithExplicitOverride_isAuditedNamingTermsSigned() {
        var requestId = seedUnsigned().id;

        transitions.approve(requestId, admin,
                new ApproveOnboardingReq("Signature confirmed by other means",
                        List.of(new CheckOverrideReq(TERMS_SIGNED, "signature confirmed by phone"),
                                new CheckOverrideReq(SIGNATURE_ACCEPTED, "signature confirmed by phone"))));

        var payload = Objects.requireNonNull(approvedAudit(requestId).payload());
        assertThat(payload.path("note").asText()).isEqualTo("Signature confirmed by other means");
        assertThat(payload.path("overrides")).hasSize(2);
        var override = payload.path("overrides").get(0);
        assertThat(override.path("checkId").asText()).isEqualTo(TERMS_SIGNED);
        assertThat(override.path("reason").asText()).isEqualTo("signature confirmed by phone");
    }

    /// ADR-00024's `CheckOverrideReq.reason` is `@NotBlank`, cascaded through `ApproveOnboardingReq.overrides`'s own
    /// `@Valid`; this drives the real `POST .../approve` endpoint, unlike the other cases here which call
    /// [OnboardingTransitions] directly, because bean validation runs at the REST boundary and never inside the
    /// [OnboardingTransitions] seam itself.
    @Test
    void approve_overrideWithBlankReason_rejectedWith400() {
        var requestId = seedUnsigned().id;

        given().contentType("application/json")
                .body("""
                        {"reason":"Signature confirmed by other means",\
                        "overrides":[{"checkId":"%s","reason":""}]}\
                        """.formatted(TERMS_SIGNED))
                .when().post("/v1/onboarding-requests/{requestId}/approve", requestId)
                .then().statusCode(400);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// TDR-CORE-0070: a signature still pending lets the request reach review, but `terms.signature-accepted` refuses
    /// the approve until the administrator accepts it.
    @Test
    void approve_nlPendingSignatureNoOverride_refusesNamingSignatureAccepted() {
        var requestId = seedPendingSignature().id;

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOfSatisfying(ApprovalBlockedException.class,
                        e -> assertThat(e.violations()).extracting(ViolationError::field)
                                .contains(SIGNATURE_ACCEPTED).doesNotContain(TERMS_SIGNED));

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// NL's `BLOCKS` ceiling admits an override of the pending signature, carrying the admin's reason.
    @Test
    void approve_nlPendingSignatureWithOverride_admitsTheParticipant() {
        var requestId = seedPendingSignature().id;

        transitions.approve(requestId, admin, overridingSignatureAccepted());

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.Approved);
    }

    @Test
    void approve_bePendingSignatureWithoutOverride_refuses() {
        var requestId = seedBePendingSignature();

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOfSatisfying(ApprovalBlockedException.class, e -> assertThat(e.violations())
                        .extracting(ViolationError::field).contains(SIGNATURE_ACCEPTED));

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// BE's `BLOCKS` ceiling admits an override of the pending signature, as NL's does.
    @Test
    void approve_bePendingSignatureWithOverride_admitsTheParticipant() {
        var requestId = seedBePendingSignature();

        transitions.approve(requestId, admin, overridingSignatureAccepted());

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.Approved);
    }

    /// Germany keeps the default `ADVISORY` ceiling, so no override clears a pending signature there.
    @Test
    void approve_dePendingSignatureWithOverride_stillRefuses() {
        var requestId = fixtures.aRequest().country("DE")
                .identifier(SCHEME_DE, "DE-" + UUID.randomUUID(), AttributeWithEvidence.Status.Verified)
                .withSignatureAt(Evidence.Status.Pending).in(Status.NeedsReview).id;

        assertThatThrownBy(() -> transitions.approve(requestId, admin, overridingSignatureAccepted()))
                .isInstanceOfSatisfying(ApprovalBlockedException.class, e -> assertThat(e.violations())
                        .extracting(ViolationError::field).contains(SIGNATURE_ACCEPTED));

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// Once the administrator accepts the signature through the evidence verdict, the approve needs no override.
    @Test
    void approve_afterAdminAcceptsThePendingSignature_admitsWithoutOverride() {
        var requestId = seedPendingSignature().id;
        var signatureId = fixtures.withRequest(requestId,
                request -> Objects.requireNonNull(request.termsAndConditionsSigned()).getEvidences().getFirst().id);

        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/approve", requestId,
                        signatureId)
                .then().statusCode(204);
        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.Approved);
    }

    private static ApproveOnboardingReq overridingSignatureAccepted() {
        return new ApproveOnboardingReq("Signature checked by hand",
                List.of(new CheckOverrideReq(SIGNATURE_ACCEPTED, "signatory confirmed by phone")));
    }

    /// An otherwise-approvable NL request in `NeedsReview` whose signature still awaits the administrator's verdict —
    /// the shape the real signing path leaves at submit.
    private OnboardingRequest seedPendingSignature() {
        return fixtures.aRequest().legalName("Signature Probe B.V.").ownedBy(applicant)
                .address("Kade 5", "1011 AB", "Amsterdam", "NL").withSignatureAt(Evidence.Status.Pending)
                .in(Status.NeedsReview);
    }

    private static AuditRecordResp approvedAudit(UUID requestId) {
        return given().when().get("/v1/audit-records").then().statusCode(200).extract().body().jsonPath()
                .getList(".", AuditRecordResp.class).stream().filter(r -> r.entityKey().equals(requestId.toString())
                        && r.payload() != null && r.payload().path("to").asText().equals(Status.Approved.name()))
                .findFirst().orElseThrow();
    }

    /// An otherwise-approvable NL request seeded directly into `NeedsReview` with no signed Terms and Conditions —
    /// unreachable through the real submit gate, which is exactly the point: this is the state a signature revoked
    /// between submit and approve would leave behind.
    private OnboardingRequest seedUnsigned() {
        return fixtures.aRequest().legalName("Terms Override Probe B.V.").ownedBy(applicant)
                .address("Kade 5", "1011 AB", "Amsterdam", "NL").withoutSignedTermsAndConditions()
                .in(Status.NeedsReview);
    }

    private UUID seedBePendingSignature() {
        return fixtures.aRequest().country("BE")
                .identifier(SCHEME_BE, "0" + OnboardingFixtures.uniqueKvkNumber(),
                        AttributeWithEvidence.Status.Verified)
                .withSignatureAt(Evidence.Status.Pending).in(Status.NeedsReview).id;
    }
}
