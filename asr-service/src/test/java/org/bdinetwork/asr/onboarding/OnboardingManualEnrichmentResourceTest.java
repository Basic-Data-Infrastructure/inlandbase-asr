package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.instanceOf;
import static org.hamcrest.Matchers.is;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// Contract test of the admin "Enrich now" endpoint (`POST /v1/onboarding-requests/{id}/enrich`, ADR-00026 MANUAL
/// trigger, COMP-189): admin-only access, the bare-array EvaluationDelta body (a real change and the nothing-changed
/// empty array), and the 404 an unknown or soft-deleted request yields. The bean-level MANUAL trigger admission is
/// pinned in [org.bdinetwork.asr.onboarding.internal.EnrichmentRunTest]; the full Submission-EUID run is pinned in
/// [nl.ctn.asr.onboarding.EuidEnrichmentRunIT].
@QuarkusTest
class OnboardingManualEnrichmentResourceTest {

    private static final String PATH = "/v1/onboarding-requests";
    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final String EUID_VERIFIED = "identifier.euid.verified";

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Test
    void enrichNow_withoutToken_returns401() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/enrich").then().statusCode(401);
    }

    @Test
    @TestSecurity(user = "rita", roles = Roles.REQUESTOR)
    void enrichNow_asRequestor_returns403() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/enrich").then().statusCode(403);
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void enrichNow_adminOnNlRequestWithOnlyKvk_returns200WithEuidDeltaArray() {
        var requestId = seed("NL", KVK, uniqueNumber(), false);

        // The Submission EUID enricher mints the EUID, flipping identifier.euid.verified NOT_APPLICABLE -> PENDING. The body is the
        // bare OutcomeChange array (not the {changes:[...]} wrapper), so the root is a JSON list carrying that change.
        given().when().post(PATH + "/" + requestId + "/enrich").then().statusCode(200).body("$", instanceOf(List.class))
                .body("checkId", hasItem(EUID_VERIFIED))
                .body("find { it.checkId == '" + EUID_VERIFIED + "' }.before", is("NOT_APPLICABLE"))
                .body("find { it.checkId == '" + EUID_VERIFIED + "' }.after", is("PENDING"));
    }

    /// An Intake Country without a registered enricher: a MANUAL run admits none and no onboarding check moves — the
    /// bare-array body is the empty array `[]`.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void enrichNow_adminOnCountryWithoutRegisteredEnricher_returnsEmptyArray() {
        var requestId = seed("ZZ", KVK, uniqueNumber(), false);

        given().when().post(PATH + "/" + requestId + "/enrich").then().statusCode(200).body("$", instanceOf(List.class))
                .body("size()", is(0));
    }

    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void enrichNow_adminOnUnknownId_returns404() {
        given().when().post(PATH + "/" + UUID.randomUUID() + "/enrich").then().statusCode(404).body("status", is(404));
    }

    /// A soft-deleted request is invisible to the seam's `findById`, so the endpoint 404s exactly as it does for an
    /// unknown id — the same behaviour as the sibling admin verbs.
    @Test
    @Tag("requires-database")
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void enrichNow_adminOnSoftDeletedRequest_returns404() {
        var requestId = seed("NL", KVK, uniqueNumber(), true);

        given().when().post(PATH + "/" + requestId + "/enrich").then().statusCode(404).body("status", is(404));
    }

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger();

    /// Process-unique 8-digit register number so seeds never share an open identifier across tests.
    private static String uniqueNumber() {
        return String.format("64%06d", NUMBER_SEQUENCE.incrementAndGet());
    }

    private UUID seed(String intakeCountry, SchemeUri scheme, String number, boolean deleted) {
        var request = new OnboardingRequest();
        request.legalName = "Enrich Now Probe B.V.";
        request.applicantName = "Nora Now";
        request.applicantEmail = "nora@probe.example";
        request.applicantUserId = UUID.randomUUID();
        request.intakeCountry = intakeCountry;
        request.street = "Kade"; // NL onboarding requirements carry address.line1-present at submitObs=BLOCKS
        request.houseNumber = "5";
        request.postalCode = "1011AB";
        request.city = "Amsterdam";
        request.submittedAt = Instant.now();
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.NeedsReview);
        request.deleted = deleted;

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(scheme, number);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }
}
