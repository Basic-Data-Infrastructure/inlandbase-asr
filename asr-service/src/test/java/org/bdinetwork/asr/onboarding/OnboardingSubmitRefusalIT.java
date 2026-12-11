package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsInAnyOrder;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.everyItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;
import static org.hamcrest.Matchers.not;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// End-to-end (HTTP body shape) coverage of the submit-refusal violations wired in COMP-346: a 409 refusal on
/// `submit`/`resubmit` names every failing submit-blocking check as its own `errors[]` entry (RFC 9457
/// {@link org.bdinetwork.asr.error.ViolationError}) instead of the old single UUID-bearing sentence. The bean-level
/// behaviour (blocked/not-blocked, transition outcome) is already covered in [OnboardingTransitionsEnrichmentTest]; this
/// class exists to pin the actual wire shape a frontend consumer (COMP-347) will read.
@QuarkusTest
@Tag("requires-database")
class OnboardingSubmitRefusalIT {

    private static final String PATH = "/v1/onboarding-requests";

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    /// Every request this class seeded, so [#removeSeededRequests] can drop exactly those again.
    private final List<UUID> seeded = new ArrayList<>();

    /// The DevServices database is shared by the whole test run, so rows left behind here would skew another class's
    /// duplicate-intake or list/count assertions. Only this class's own requests are removed — a blanket `deleteAll`
    /// would risk taking a neighbouring class's fixtures with it. Identifiers go along via the `orphanRemoval` cascade
    /// on [OnboardingRequest#identifiers].
    @AfterEach
    void removeSeededRequests() {
        QuarkusTransaction.requiringNew().run(() -> seeded.forEach(repository::deleteById));
        seeded.clear();
    }

    /// The synthetic actor sub the resource derives from a non-UUID principal (mirrors
    /// [OnboardingRequestResourceTest]), so a seeded request can be owned by a `@TestSecurity` user.
    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8));
    }

    @Test
    @TestSecurity(user = "blank-address-submitter", roles = Roles.REQUESTOR)
    void submit_draftWithBlankAddress_returns409WithNamedAddressViolation() {
        var requestId = seedDraft("73145679", null, syntheticSub("blank-address-submitter"));

        given().when().post(PATH + "/" + requestId + "/submit").then().statusCode(409)
                .body("type", is("urn:asr:problem:enrichment-incomplete"))
                .body("title", is("Enrichment incomplete"))
                .body("detail", not(containsString(requestId.toString()))).body("errors", hasSize(1))
                .body("errors[0].field", is("address.line1-present"))
                .body("errors[0].key", is("onboarding.evaluation.address.line1-present"))
                .body("errors[0].message",
                        is("Registered office address is present"));

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    @Test
    @TestSecurity(user = "multi-blocker-submitter", roles = Roles.REQUESTOR)
    void submit_draftMissingIdentifierAndAddress_returns409WithOneEntryPerBlocker() {
        var requestId = seedDraft(null, null, syntheticSub("multi-blocker-submitter"));

        given().when().post(PATH + "/" + requestId + "/submit").then().statusCode(409).body("errors", hasSize(3))
                .body("errors.field",
                        containsInAnyOrder("identifier.present", "address.line1-present", "identifier.alias-scheme"))
                .body("errors.message", everyItem(not(is(""))));

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    @Test
    @TestSecurity(user = "resubmit-blanked-address", roles = Roles.REQUESTOR)
    void resubmit_changesRequestedWithBlankAddress_returns409WithNamedAddressViolation() {
        var requestId = seedChangesRequested("73145680", null, syntheticSub("resubmit-blanked-address"));

        given().when().post(PATH + "/" + requestId + "/resubmit").then().statusCode(409)
                .body("type", is("urn:asr:problem:enrichment-incomplete"))
                .body("title", is("Enrichment incomplete"))
                .body("detail", not(containsString(requestId.toString()))).body("errors", hasSize(1))
                .body("errors[0].field", is("address.line1-present"))
                .body("errors[0].key", is("onboarding.evaluation.address.line1-present"))
                .body("errors[0].message",
                        is("Registered office address is present"));

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    /// With navigation through the wizard no longer gated, accepting the consortium terms is enforced here and nowhere
    /// else — so the refusal has to name it the same way it names a missing address.
    @Test
    @TestSecurity(user = "unsigned-terms-submitter", roles = Roles.REQUESTOR)
    void submit_draftWithUnacceptedTerms_returns409WithNamedTermsViolation() {
        var requestId = seedDraft("73145681", "Kade 5", syntheticSub("unsigned-terms-submitter"), false);

        given().when().post(PATH + "/" + requestId + "/submit").then().statusCode(409).body("errors", hasSize(1))
                .body("errors[0].field", is("terms.signed"))
                .body("errors[0].key", is("onboarding.evaluation.terms.signed"))
                .body("errors[0].message", is("Terms and conditions are signed"));

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    /// A wizard user has always read `/mine` before reaching Submit, so the request the refusal has to leave untouched
    /// is `InProgress`, not the `Created` the other seeds sit in — an `InProgress` request that slid to any other state
    /// on a refused submit would strand the applicant outside the wizard.
    @Test
    @TestSecurity(user = "activated-blocked-submitter", roles = Roles.REQUESTOR)
    void submit_activatedDraftWithBlankAddress_leavesRequestInProgress() {
        var requestId = seedActivatedDraft("73145682", syntheticSub("activated-blocked-submitter"));

        given().when().post(PATH + "/" + requestId + "/submit").then().statusCode(409).body("errors", hasSize(1))
                .body("errors[0].field", is("address.line1-present"));

        assertThat(reload(requestId).status()).isEqualTo(Status.InProgress);
    }

    /// An NL request with an address and signed terms but no verification on file is refused by name, and stays where
    /// it was.
    @Test
    @TestSecurity(user = "unverified-submitter", roles = Roles.REQUESTOR)
    void submit_draftWithoutVerificationOnFile_returns409WithNamedVerificationViolation() {
        var request = seedBase("73145683", "Kade 5", syntheticSub("unverified-submitter"), true, false);
        var requestId = persistDraft(request);

        given().when().post(PATH + "/" + requestId + "/submit").then().statusCode(409).body("errors", hasSize(1))
                .body("errors[0].field", is("verification.on-file"))
                .body("errors[0].key", is("onboarding.evaluation.verification-on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    /// A mandate that has expired is no verification: the refusal names `verification.on-file` and leaves the draft
    /// where it was.
    @Test
    @TestSecurity(user = "expired-mandate-submitter", roles = Roles.REQUESTOR)
    void submit_draftWhoseOnlyMandateIsExpired_returns409WithNamedVerificationViolation() {
        var request = seedBase("73145685", "Kade 5", syntheticSub("expired-mandate-submitter"), true, false);
        var mandate = new Evidence();
        mandate.type = "Mandate";
        mandate.source = Evidence.Source.ByParticipant;
        mandate.validationStatus = Evidence.Status.Expired;
        request.legalEntityIdentifiersViaJoin().iterator().next().addEvidence(mandate,
                Set.of(AttestationType.SIGNATORY));
        var requestId = persistDraft(request);

        given().when().post(PATH + "/" + requestId + "/submit").then().statusCode(409).body("errors", hasSize(1))
                .body("errors[0].field", is("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.Created);
    }

    @Test
    @TestSecurity(user = "unverified-resubmitter", roles = Roles.REQUESTOR)
    void resubmit_sentBackWithoutVerificationOnFile_returns409WithNamedVerificationViolation() {
        var request = seedBase("73145684", "Kade 5", syntheticSub("unverified-resubmitter"), true, false);
        request.submittedAt = Instant.now();
        request.markCreated();
        request.transitionTo(Status.NeedsReview);
        request.transitionTo(Status.SentBack);
        var requestId = persist(request);

        given().when().post(PATH + "/" + requestId + "/resubmit").then().statusCode(409).body("errors", hasSize(1))
                .body("errors[0].field", is("verification.on-file"));

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
    }

    private UUID persistDraft(OnboardingRequest request) {
        request.markCreated();
        return persist(request);
    }

    private UUID persist(OnboardingRequest request) {
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        seeded.add(request.id);
        return request.id;
    }

    private OnboardingRequest reload(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> repository.findById(requestId));
    }

    private UUID seedDraft(@Nullable String kvkNumber, @Nullable String street, UUID applicantUserId) {
        return seedDraft(kvkNumber, street, applicantUserId, true);
    }

    private UUID seedDraft(
            @Nullable String kvkNumber,
            @Nullable String street,
            UUID applicantUserId,
            boolean signedTerms) {
        var request = seedBase(kvkNumber, street, applicantUserId, signedTerms);
        request.markCreated();
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        seeded.add(request.id);
        return request.id;
    }

    private UUID seedActivatedDraft(String kvkNumber, UUID applicantUserId) {
        var request = seedBase(kvkNumber, null, applicantUserId, true);
        request.markCreated();
        request.activate();
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        seeded.add(request.id);
        return request.id;
    }

    private UUID seedChangesRequested(@Nullable String kvkNumber, @Nullable String street, UUID applicantUserId) {
        var request = seedBase(kvkNumber, street, applicantUserId, true);
        request.submittedAt = Instant.now();
        request.markCreated();
        request.transitionTo(Status.NeedsReview);
        request.transitionTo(Status.SentBack);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        seeded.add(request.id);
        return request.id;
    }

    private OnboardingRequest seedBase(
            @Nullable String kvkNumber,
            @Nullable String street,
            UUID applicantUserId,
            boolean signedTerms) {
        return seedBase(kvkNumber, street, applicantUserId, signedTerms, true);
    }

    /// `verified` records the mandate that `verification.on-file` needs, so that check is not an unasked-for entry in
    /// the violation set a test names exactly.
    private OnboardingRequest seedBase(
            @Nullable String kvkNumber,
            @Nullable String street,
            UUID applicantUserId,
            boolean signedTerms,
            boolean verified) {
        var request = new OnboardingRequest();
        request.legalName = "Submit Refusal Probe B.V.";
        request.applicantName = "Rita Refusal";
        request.applicantEmail = "rita@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        // A non-null street stands for "a complete registered address" (COMP-425 split addressLine1 into four
        // discrete fields): address.line1-present needs all of them, and the one caller passing a street here means
        // to leave it satisfied so terms.signed is not a second, unasked-for entry in the violation set it names.
        if (street != null) {
            request.street = street;
            request.houseNumber = "5";
            request.postalCode = "1011AB";
            request.city = "Amsterdam";
        }
        // Callers accept the terms unless they are probing that refusal, so `terms.signed` (submitObs=BLOCKS since
        // COMP-485) is not a second, unasked-for entry in the violation set each test names exactly.
        if (signedTerms) {
            OnboardingFixtures.signTerms(request, Evidence.Status.Pending);
        }
        if (kvkNumber != null) {
            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
            request.addIdentifier(identifier);
            if (verified) {
                OnboardingFixtures.recordMandate(request);
            }
        }
        return request;
    }
}
