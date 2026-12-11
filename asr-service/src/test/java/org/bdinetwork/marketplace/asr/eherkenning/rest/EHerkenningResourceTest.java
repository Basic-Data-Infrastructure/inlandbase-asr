package org.bdinetwork.marketplace.asr.eherkenning.rest;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.audit.AuditFixtures;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.EHerkenningTokenKey;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.equalTo;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

@QuarkusTest
class EHerkenningResourceTest {

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    EvidenceRepository evidences;

    @Inject
    OnboardingFixtures fixtures;

    private static final String PATH = "/v1/onboarding-requests/%s/eherkenning";
    private static final String REQUESTOR_UUID = "4f506172-8394-4eaf-8ab1-3c4d5e6f7081";
    /// Hyphenated and longer than 30 characters, yet not a UUID: the shape a name-length guess would mistake for one.
    private static final String HYPHENATED_PRINCIPAL = "requestor-signed-in-under-a-long-name";

    private Evidence latestEvidenceFor(UUID requestId) {
        var requestIdentifiers = fixtures.requiredIdentifiersOf(requestId);
        return QuarkusTransaction.requiringNew()
                .call(() -> evidences.find(
                        EvidenceRepository.attestedByAnyIdentifier(1)
                                + " order by createdAt desc",
                        requestIdentifiers).firstResult());
    }

    private UUID seedOwned(String kvkNumber, String principalName) {
        return seedOwned(kvkNumber, UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8)));
    }

    private UUID seedOwned(String kvkNumber, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Owned Co B.V.";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.markCreated();

        var identifier = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), kvkNumber);
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void startStepUp_happyPath_returns200() {
        var requestId = seedOwned("12345678", "requestor");
        given().when().post(PATH.formatted(requestId) + "/start").then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void startStepUp_asRegularUser_returns403_forbidden() {
        given().when().post(PATH.formatted(UUID.randomUUID()) + "/start").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUp_happyPath_returns200() {
        var requestId = seedOwned("12345678", "requestor");
        var applicantUserId = UUID.nameUUIDFromBytes("requestor".getBytes(StandardCharsets.UTF_8));

        given().contentType("application/json").body(
                "{\"kvkNumber\":\"12345678\",\"loa\":\"loa3\",\"actingSubjectPseudonym\":\"ps\",\"represents\":true}")
                .when().post(PATH.formatted(requestId) + "/complete").then().statusCode(200);

        var evidence = latestEvidenceFor(requestId);
        assertThat(evidence.validationStatus).isEqualTo(Evidence.Status.Approved);
        assertThat(evidence.createdBy).as("evidence is attributed to the request's applicant")
                .isEqualTo(applicantUserId);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUp_mismatch_attributesEvidenceToApplicant() {
        var requestId = seedOwned("12345678", "requestor");
        var applicantUserId = UUID.nameUUIDFromBytes("requestor".getBytes(StandardCharsets.UTF_8));

        given().contentType("application/json").body(
                "{\"kvkNumber\":\"99999999\",\"loa\":\"loa3\",\"actingSubjectPseudonym\":\"ps\",\"represents\":true}")
                .when().post(PATH.formatted(requestId) + "/complete").then().statusCode(200);

        var evidence = latestEvidenceFor(requestId);
        assertThat(evidence.validationStatus).isEqualTo(Evidence.Status.Rejected);
        assertThat(evidence.createdBy).as("mismatch evidence is also attributed to the request's applicant")
                .isEqualTo(applicantUserId);
    }

    /// eHerkenning below assurance level 3 (substantial) is a refused input, recorded as no evidence at all.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUp_loaBelowSubstantial_returns400AndRecordsNoEvidence() {
        var requestId = seedOwned("12345678", "requestor");

        given().contentType("application/json").body(
                "{\"kvkNumber\":\"12345678\",\"loa\":\"loa2\",\"actingSubjectPseudonym\":\"ps\",\"represents\":true}")
                .when().post(PATH.formatted(requestId) + "/complete").then().statusCode(400)
                .body("status", equalTo(400))
                .body("title", equalTo("eHerkenning assurance level too low"))
                .body("type", equalTo("urn:asr:problem:insufficient-assurance"));

        assertThat(latestEvidenceFor(requestId)).as("a refused step-up records no evidence").isNull();
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUp_mismatchBelowSubstantial_returns400AndRecordsNoEvidence() {
        var requestId = seedOwned("12345678", "requestor");

        given().contentType("application/json").body(
                "{\"kvkNumber\":\"99999999\",\"loa\":\"loa2\",\"actingSubjectPseudonym\":\"ps\",\"represents\":true}")
                .when().post(PATH.formatted(requestId) + "/complete").then().statusCode(400)
                .body("status", equalTo(400))
                .body("title", equalTo("eHerkenning assurance level too low"))
                .body("type", equalTo("urn:asr:problem:insufficient-assurance"));

        assertThat(latestEvidenceFor(requestId)).as("a refused step-up records no evidence").isNull();
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUpWithToken_loaBelowSubstantial_returns400() {
        var requestId = seedOwned("12345678", "requestor");
        var token = EHerkenningTokenKey.freshToken("12345678", "loa2", "ps", true);

        given().contentType("application/json").body("{\"token\":\"" + token + "\"}").when()
                .post(PATH.formatted(requestId) + "/token").then().statusCode(400)
                .body("status", equalTo(400))
                .body("title", equalTo("eHerkenning assurance level too low"))
                .body("type", equalTo("urn:asr:problem:insufficient-assurance"));

        assertThat(latestEvidenceFor(requestId)).as("a refused step-up records no evidence").isNull();
    }

    private void assertMissingKvkRefused(UUID requestId, String token) {
        var evidenceBefore = evidences.count();
        var auditBefore = AuditFixtures.countAll();

        given().contentType("application/json").body("{\"token\":\"" + token + "\"}").when()
                .post(PATH.formatted(requestId) + "/token").then().statusCode(400)
                .body("status", equalTo(400))
                .body("type", equalTo("urn:asr:problem:missing-kvk-number"));

        assertThat(evidences.count()).as("a refused step-up persists no evidence").isEqualTo(evidenceBefore);
        assertThat(AuditFixtures.countAll()).as("a refused step-up writes no audit record").isEqualTo(auditBefore);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUpWithToken_noKvkClaim_returns400MissingKvkNumber() {
        var requestId = seedOwned("12345678", "requestor");
        assertMissingKvkRefused(requestId, EHerkenningTokenKey.freshTokenWithoutKvk("loa3", "ps", true));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUpWithToken_blankKvkClaim_returns400MissingKvkNumber() {
        var requestId = seedOwned("12345678", "requestor");
        assertMissingKvkRefused(requestId, EHerkenningTokenKey.freshToken(" ", "loa3", "ps", true));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUpWithToken_noKvkAndLoaBelowSubstantial_returnsMissingKvkNotInsufficientAssurance() {
        var requestId = seedOwned("12345678", "requestor");
        assertMissingKvkRefused(requestId, EHerkenningTokenKey.freshTokenWithoutKvk("loa2", "ps", true));
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void completeStepUp_unhappyPath_returns403() {
        given().contentType("application/json").body("{}").when().post(PATH.formatted(UUID.randomUUID()) + "/complete")
                .then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "requestor", roles = Roles.REQUESTOR)
    void completeStepUpWithToken_happyPath_returns200() {
        var requestId = seedOwned("12345678", "requestor");
        var token = EHerkenningTokenKey.freshToken("12345678", "loa3", "ps", true);
        given().contentType("application/json").body("{\"token\":\"" + token + "\"}").when()
                .post(PATH.formatted(requestId) + "/token").then().statusCode(200);
    }

    @Test
    @TestSecurity(user = "unauthorized", roles = "other")
    void completeStepUpWithToken_unhappyPath_returns403() {
        given().contentType("application/json").body("{}").when().post(PATH.formatted(UUID.randomUUID()) + "/token")
                .then().statusCode(403);
    }

    /// The caller is derived through `RequestorActor`: a UUID principal acts as that UUID, so it owns a request stamped
    /// with it.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = REQUESTOR_UUID, roles = Roles.REQUESTOR)
    void startStepUp_uuidPrincipal_actsAsThatUuid() {
        var requestId = seedOwned("12345678", UUID.fromString(REQUESTOR_UUID));

        given().when().post(PATH.formatted(requestId) + "/start").then().statusCode(200);
    }

    /// A principal that is not a UUID acts as the UUID hashed from its name, even one that looks like a UUID by length
    /// and hyphens.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = HYPHENATED_PRINCIPAL, roles = Roles.REQUESTOR)
    void startStepUp_nonUuidPrincipal_actsAsNameBasedUuid() {
        var requestId = seedOwned("12345678",
                UUID.nameUUIDFromBytes(HYPHENATED_PRINCIPAL.getBytes(StandardCharsets.UTF_8)));

        given().when().post(PATH.formatted(requestId) + "/start").then().statusCode(200);
    }
}
