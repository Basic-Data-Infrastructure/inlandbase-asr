package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidence;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidenceRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Contract test of the **token-accepting** eHerkenning step-up completion (`POST
/// /v1/onboarding-requests/{id}/eherkenning/complete-token`): the transient signed token is verified via the #43
/// verification path before any claim is read, and a verified match drives the #41 evidence persistence exactly like the
/// stubbed-claims path — proving the verifier is now wired into the runtime, not only unit-tested.
@QuarkusTest
class EHerkenningTokenStepUpTest {

    private static final String PATH = "/v1/onboarding-requests";
    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    EvidenceRepository evidences;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    EHerkenningEvidenceRepository ehEvidences;

    @Inject
    LegalEntityIdentifierRepository identifiers;

    private static Map<String, Object> tokenBody(String token) {
        return Map.of("token", token);
    }

    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "tok-owner-ok", roles = Roles.REQUESTOR)
    void completeToken_verifiedMatch_persistsOneAttestation_statusUnchanged() {
        var requestId = seed("81045678", Status.InProgress, syntheticSub("tok-owner-ok"));
        var before = evidences.count();
        var token = EHerkenningTokenKey.freshToken("81045678", "loa3", "as-pseudo-tok", true);

        given().contentType(ContentType.JSON).body(tokenBody(token)).when()
                .post("/v1/onboarding-requests/" + requestId + "/eherkenning/token").then().statusCode(200)
                .body("matched", org.hamcrest.Matchers.is(true));

        assertThat(evidences.count()).as("exactly one evidence persisted").isEqualTo(before + 1);

        var stored = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
        assertThat(stored.status()).as("token step-up does not move status").isEqualTo(Status.InProgress);

        var requestIdentifiers = fixtures.requiredIdentifiersOf(requestId);
        Evidence row = QuarkusTransaction.requiringNew()
                .call(() -> evidences.find(
                        EvidenceRepository.attestedByAnyIdentifier(1),
                        requestIdentifiers).firstResult());
        assertThat(row.type).isEqualTo(EHerkenningEvidenceTypes.EVIDENCE_TYPE);

        EHerkenningEvidence ehRow = QuarkusTransaction.requiringNew()
                .call(() -> ehEvidences.find("evidence", row).firstResult());
        assertThat(ehRow.assuranceLevel).isEqualTo("SUBSTANTIAL");
        assertThat(ehRow.actingSubjectPseudonym).isEqualTo("as-pseudo-tok");
        assertThat(ehRow.claims).contains("81045678");
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "tok-owner-mis", roles = Roles.REQUESTOR)
    void completeToken_provenKvkDiffersFromRequest_persistsFlaggedMismatch_statusUnchanged() {
        // A verified token whose proven KvK differs from the request identifier is
        // a flagged mismatch: one failure evidence (Rejected), status unchanged.
        var requestId = seed("80845678", Status.InProgress, syntheticSub("tok-owner-mis"));
        var before = evidences.count();
        var token = EHerkenningTokenKey.freshToken("99999999", "loa3", "as-pseudo-mis", true);

        given().contentType(ContentType.JSON).body(tokenBody(token)).when()
                .post("/v1/onboarding-requests/" + requestId + "/eherkenning/token").then().statusCode(200)
                .body("matched", org.hamcrest.Matchers.is(false)).body("flagged", org.hamcrest.Matchers.is(true));

        assertThat(evidences.count()).as("mismatch is recorded, not discarded").isEqualTo(before + 1);

        var stored = QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
        assertThat(stored.status()).as("mismatch does not move status").isEqualTo(Status.InProgress);

        var requestIdentifiers = fixtures.requiredIdentifiersOf(requestId);
        Evidence row = QuarkusTransaction.requiringNew()
                .call(() -> evidences.find(
                        EvidenceRepository.attestedByAnyIdentifier(1),
                        requestIdentifiers).firstResult());
        assertThat(row.type).isEqualTo(EHerkenningEvidenceTypes.EVIDENCE_TYPE);
        assertThat(row.validationStatus).as("flagged for admin attention").isEqualTo(Evidence.Status.Rejected);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "tok-owner-bad", roles = Roles.REQUESTOR)
    void completeToken_untrustedSignature_isRejected_beforeAnyWrite() throws Exception {
        var requestId = seed("81145678", Status.NeedsReview, syntheticSub("tok-owner-bad"));
        var before = evidences.count();
        // Sign with an untrusted key: verification must fail before any claim read.
        var generator = java.security.KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        var forged = EHerkenningTokenKey.token(generator.generateKeyPair().getPrivate(), "81145678", "loa3",
                "as-pseudo-x", true, Instant.now().plusSeconds(120));

        given().contentType(ContentType.JSON).body(tokenBody(forged)).when()
                .post("/v1/onboarding-requests/" + requestId + "/eherkenning/token").then().statusCode(400);

        assertThat(evidences.count()).as("a failing token never reaches a write").isEqualTo(before);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "tok-stranger", roles = Roles.REQUESTOR)
    void completeToken_byNonOwner_returns403() {
        var requestId = seed("81245678", Status.NeedsReview, UUID.randomUUID());
        var token = EHerkenningTokenKey.freshToken("81245678", "loa3", "as-pseudo-tok", true);

        given().contentType(ContentType.JSON).body(tokenBody(token)).when()
                .post("/v1/onboarding-requests/" + requestId + "/eherkenning/token").then().statusCode(403);
    }

    private UUID seed(String kvkNumber, Status target, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Probe Co B.V.";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.submittedAt = Instant.now();
        OnboardingLifecycleSeed.driveTo(request, target);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifiers.persist(identifier);
            repository.persist(request);
        });
        return request.id;
    }
}
