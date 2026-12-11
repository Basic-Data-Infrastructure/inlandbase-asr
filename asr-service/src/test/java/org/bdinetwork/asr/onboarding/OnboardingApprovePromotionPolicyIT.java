package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasItem;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.ValidatableResponse;

/// Approving over the real REST surface under CTN's promotion policy verifies the primary identifier, every derived
/// identifier and every declared decision, and refuses with a 409 while one of them is Rejected (TDR-CORE-0071).
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingApprovePromotionPolicyIT {

    private static final String PATH = "/v1/onboarding-requests";

    private static final String COMPANY = "valid-registered-company";

    private static final SchemeUri SCHEME_KVK = new SchemeUri("urn:iso6523:0106");

    private static final SchemeUri SCHEME_KBO = new SchemeUri("urn:iso6523:0208");

    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private static final SchemeUri SCHEME_VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private static final SchemeUri SCHEME_LEI = new SchemeUri("urn:iso6523:0199");

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AttributeTransitions attributes;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    @DisplayName("NL approve: primary, derived, decisions Verified; secondary stays Pending")
    void approve_nl_verifiesPrimaryDerivedAndEveryDecision_leavesSecondaryPending() {
        var nl = seedNl();

        approve(nl.requestId()).statusCode(200);

        assertThat(statusOf(nl.kvk())).isEqualTo(Status.Verified);
        assertThat(statusOf(nl.euid())).as("the derived identifier").isEqualTo(Status.Verified);
        assertThat(statusOf(nl.secondaryLei())).isEqualTo(Status.Pending);
        var answers = attributes.decisionAnswers(nl.requestId());
        assertThat(answers.keySet()).containsExactlyInAnyOrderElementsOf(declaredDecisionIds(nl.requestId()));
        assertThat(answers).allSatisfy((decisionId, status) -> assertThat(status).isEqualTo(Status.Verified));
    }

    @Test
    @DisplayName("NL approve: promoted identifier audited Pending -> Verified, no audit for the secondary")
    void approve_nl_auditsEachPromotedIdentifierOnce() {
        var nl = seedNl();

        approve(nl.requestId()).statusCode(200);

        for (var promoted : new UUID[] { nl.kvk(), nl.euid() }) {
            var audits = fixtures.auditRecordsFor("LegalEntityIdentifier", promoted.toString());
            assertThat(audits).hasSize(1);
            assertThat(audits.getFirst().action()).isEqualTo(Action.Modified);
            var payload = Objects.requireNonNull(audits.getFirst().payload());
            assertThat(payload.path("field").asText()).isEqualTo("validationStatus");
            assertThat(payload.path("from").asText()).isEqualTo("Pending");
            assertThat(payload.path("to").asText()).isEqualTo("Verified");
        }
        assertThat(fixtures.auditRecordsFor("LegalEntityIdentifier", nl.secondaryLei().toString())).isEmpty();
    }

    @Test
    @DisplayName("NL approve: an already Verified primary gets no second audit")
    void approve_nl_leavesAnAlreadyVerifiedPrimaryUnaudited() {
        var request = fixtures.aRequest().identifier(SCHEME_KVK, OnboardingFixtures.uniqueKvkNumber(), Status.Verified)
                .in(OnboardingRequest.Status.NeedsReview);
        var kvk = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        approve(request.id).statusCode(200);

        assertThat(statusOf(kvk)).isEqualTo(Status.Verified);
        assertThat(fixtures.auditRecordsFor("LegalEntityIdentifier", kvk.toString())).isEmpty();
    }

    @Test
    @DisplayName("NL approve over a Rejected decision: 409 naming it, nothing moves")
    void approve_nl_overARejectedDecision_isRefusedNamingIt_andMovesNothing() {
        var nl = seedNl();
        answer(nl.requestId(), COMPANY, "reject");

        approve(nl.requestId()).statusCode(409).body("errors.field", hasItem(COMPANY))
                .body("detail", containsString(COMPANY));

        assertNothingMoved(nl);
        assertThat(attributes.decisionAnswers(nl.requestId())).containsEntry(COMPANY, Status.Rejected)
                .allSatisfy((decisionId, status) -> assertThat(status)
                        .isEqualTo(COMPANY.equals(decisionId) ? Status.Rejected : Status.Pending));
    }

    @Test
    @DisplayName("NL approve over a Rejected primary identifier: 409 naming it, nothing moves")
    void approve_nl_overARejectedPrimaryIdentifier_isRefusedNamingIt_andMovesNothing() {
        var nl = seedNl();
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + nl.requestId() + "/identifiers/" + nl.kvk() + "/reject").then()
                .statusCode(204);
        var kvkUri = fixtures.reloadIdentifier(nl.kvk()).identifierUri.uri();

        approve(nl.requestId()).statusCode(409).body("errors.field", hasItem(kvkUri))
                .body("detail", containsString(kvkUri));

        assertThat(statusOf(nl.kvk())).isEqualTo(Status.Rejected);
        assertThat(statusOf(nl.euid())).isEqualTo(Status.Pending);
        assertThat(fixtures.reload(nl.requestId()).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(fixtures.allParticipants()).isEmpty();
        assertThat(attributes.decisionAnswers(nl.requestId()).values())
                .allSatisfy(status -> assertThat(status).isEqualTo(Status.Pending));
    }

    @Test
    @DisplayName("NL: Rejected decision answered Yes, then approve succeeds")
    void approve_nl_succeeds_onceTheRejectedDecisionIsAnsweredYes() {
        var nl = seedNl();
        answer(nl.requestId(), COMPANY, "reject");
        approve(nl.requestId()).statusCode(409);

        answer(nl.requestId(), COMPANY, "verify");
        approve(nl.requestId()).statusCode(200);

        assertThat(fixtures.reload(nl.requestId()).status()).isEqualTo(OnboardingRequest.Status.Approved);
        assertThat(attributes.decisionAnswers(nl.requestId())).containsEntry(COMPANY, Status.Verified);
    }

    @Test
    @DisplayName("NL: a Rejected secondary identifier does not block approve")
    void approve_nl_overARejectedSecondaryIdentifier_succeeds() {
        var nl = seedNl();
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post(PATH + "/" + nl.requestId() + "/identifiers/" + nl.secondaryLei() + "/reject").then()
                .statusCode(204);

        approve(nl.requestId()).statusCode(200);

        assertThat(statusOf(nl.secondaryLei())).isEqualTo(Status.Rejected);
        assertThat(statusOf(nl.kvk())).isEqualTo(Status.Verified);
    }

    @Test
    @DisplayName("BE approve: KBO and derived VAT Verified")
    void approve_be_verifiesPrimaryAndDerived() {
        var be = seedBe(Status.Pending);

        approve(be.requestId()).statusCode(200);

        assertThat(statusOf(be.kbo())).isEqualTo(Status.Verified);
        assertThat(statusOf(be.vat())).isEqualTo(Status.Verified);
        assertThat(attributes.decisionAnswers(be.requestId()).values())
                .allSatisfy(status -> assertThat(status).isEqualTo(Status.Verified));
    }

    @Test
    @DisplayName("BE approve over a Rejected derived identifier: 409 naming it, nothing moves")
    void approve_be_overARejectedDerivedIdentifier_isRefusedNamingIt() {
        var be = seedBe(Status.Rejected);
        var vatUri = fixtures.reloadIdentifier(be.vat()).identifierUri.uri();

        approve(be.requestId()).statusCode(409).body("errors.field", hasItem(vatUri));

        assertThat(statusOf(be.kbo())).isEqualTo(Status.Pending);
        assertThat(fixtures.reload(be.requestId()).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(fixtures.allParticipants()).isEmpty();
    }

    /// A decision the evaluator declares but the request holds no row for, as one declared after submit, is opened and
    /// verified by approve rather than skipped.
    @Test
    void approve_nl_opensAndVerifiesADeclaredDecisionWithNoRow() {
        var nl = seedNl();
        fixtures.withRequestDo(nl.requestId(), request -> Objects.requireNonNull(request.decisionAttributes).stream()
                .filter(join -> join.onboardingDecisionAttribute.type.equals(COMPANY)).forEach(join -> {
                    join.onboardingDecisionAttribute.deleted = true;
                    join.live = false;
                    join.deleted = true;
                }));
        assertThat(attributes.decisionAnswers(nl.requestId())).doesNotContainKey(COMPANY);

        approve(nl.requestId()).statusCode(200);

        assertThat(attributes.decisionAnswers(nl.requestId())).containsEntry(COMPANY, Status.Verified);
    }

    private void assertNothingMoved(NlSeed nl) {
        assertThat(statusOf(nl.kvk())).isEqualTo(Status.Pending);
        assertThat(statusOf(nl.euid())).isEqualTo(Status.Pending);
        assertThat(statusOf(nl.secondaryLei())).isEqualTo(Status.Pending);
        assertThat(fixtures.reload(nl.requestId()).status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(fixtures.allParticipants()).isEmpty();
    }

    private NlSeed seedNl() {
        var kvkNumber = OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().identifier(SCHEME_KVK, kvkNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var kvk = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        var euid = fixtures.addIdentifier(request.id, SCHEME_EUID, "NLNHR." + kvkNumber, Status.Pending);
        fixtures.attachAutomaticEvidence(euid.id, "EuidDerivation", AttestationType.DERIVED);
        var lei = fixtures.addIdentifier(request.id, SCHEME_LEI, "969500" + kvkNumber + "000000", Status.Pending);
        return new NlSeed(request.id, kvk, euid.id, lei.id);
    }

    private BeSeed seedBe(Status vatStatus) {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_KBO, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var kbo = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        var vat = fixtures.addIdentifier(request.id, SCHEME_VAT, "BE" + kboNumber, vatStatus);
        fixtures.attachAutomaticEvidence(vat.id, "VatDerivation", AttestationType.DERIVED);
        return new BeSeed(request.id, kbo, vat.id);
    }

    private static ValidatableResponse approve(UUID requestId) {
        return given().contentType(ContentType.JSON).body(Map.of("reason", OnboardingFixtures.APPROVE_REASON)).when()
                .post(PATH + "/" + requestId + "/approve").then();
    }

    private static void answer(UUID requestId, String decisionId, String action) {
        given().contentType(ContentType.JSON).body(Map.of("reason", "Checked the register extract by hand")).when()
                .post(PATH + "/" + requestId + "/decisions/" + decisionId + "/" + action).then().statusCode(204);
    }

    /// The evaluator's own declared decision ids for `requestId`, read off the evaluation endpoint, so a change to the
    /// country's decision set does not need a matching change here.
    private static List<String> declaredDecisionIds(UUID requestId) {
        return given().when().get(PATH + "/" + requestId + "/evaluation").then().statusCode(200).extract().body()
                .jsonPath().getList("attributeRequirements.id", String.class);
    }

    private Status statusOf(UUID identifierId) {
        return fixtures.reloadIdentifier(identifierId).validationStatus;
    }

    private record NlSeed(UUID requestId, UUID kvk, UUID euid, UUID secondaryLei) {
    }

    private record BeSeed(UUID requestId, UUID kbo, UUID vat) {
    }
}
