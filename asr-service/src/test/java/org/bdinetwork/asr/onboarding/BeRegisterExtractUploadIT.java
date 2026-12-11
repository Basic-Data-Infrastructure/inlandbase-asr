package org.bdinetwork.asr.onboarding;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.util.concurrent.ThreadLocalRandom;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.Collectors;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.RegisterExtracts;
import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.bdinetwork.marketplace.asr.onboarding.RegisterExtractArchival;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.is;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;

/// A BE applicant's uploaded register extract, over the real upload and evidence-verdict routes: it decides
/// `register.entry-present` once approved, the newest register evidence wins, and the other register checks ignore it.
/// The automatic register answer is written through [RegisterExtractArchival], the seam the KBO enricher writes through.
@QuarkusTest
@Tag("requires-database")
class BeRegisterExtractUploadIT {

    private static final String APPLICANT = "be-register-extract-applicant";
    private static final String LEGAL_NAME = "Upload Probe NV";

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    private static final String ENTRY_PRESENT = "register.entry-present";
    private static final List<String> CHECKS_IGNORING_THE_UPLOAD = List.of("register.active", "register.name-match");

    private static final AtomicInteger NUMBER_SEQUENCE = new AtomicInteger(
            ThreadLocalRandom.current().nextInt(0, 900_000));

    @Inject
    OnboardingEnrichment enrichment;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingRequestWriter requestWriter;

    @Inject
    EvidenceWriter evidenceWriter;

    @Inject
    RegisterExtracts registerExtracts;

    @Test
    @DisplayName("an uploaded register extract leaves entry-present pending, and approving it satisfies the check")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void uploadedRegisterExtract_pendingThenSatisfiedOnApproval() {
        var request = seed("BE", new IdentifierUri(KBO, uniqueKboNumber()));

        var evidenceId = uploadRegisterExtract(request);
        var whilePending = outcomeOf(request.id, ENTRY_PRESENT);
        verdict(request.id, evidenceId, "approve");

        assertThat(whilePending).isEqualTo(CheckOutcome.PENDING);
        assertThat(outcomeOf(request.id, ENTRY_PRESENT)).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    @DisplayName("the admin can open the uploaded register extract before deciding it")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void uploadedRegisterExtract_isDownloadableWithItsDocumentDetails() {
        var request = seed("BE", new IdentifierUri(KBO, uniqueKboNumber()));
        var evidenceId = uploadRegisterExtract(request);

        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", request.id,
                        identifierOf(request))
                .then().statusCode(200).body("find { it.id == '" + evidenceId + "' }.details.fileName",
                        is("register-extract.pdf"));
        given().when()
                .get("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence/{evidenceId}/document",
                        request.id, identifierOf(request), evidenceId)
                .then().statusCode(200).contentType("application/pdf").body(is("%PDF-1.4 extract"));
    }

    @Test
    @DisplayName("rejecting the uploaded register extract fails entry-present")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void uploadedRegisterExtract_rejected_failsEntryPresent() {
        var request = seed("BE", new IdentifierUri(KBO, uniqueKboNumber()));

        verdict(request.id, uploadRegisterExtract(request), "reject");

        assertThat(outcomeOf(request.id, ENTRY_PRESENT)).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    @DisplayName("an approved upload leaves register.active and name-match as the automatic extract set them")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void approvedUpload_afterAFoundExtract_leavesTheOtherRegisterChecksUnchanged() {
        var kbo = new IdentifierUri(KBO, uniqueKboNumber());
        var request = seed("BE", kbo);
        archive(request.id, new RegisterFacts(kbo, LEGAL_NAME, "Kade 5, 1000 Brussel", null));
        var without = outcomesOf(request.id, CHECKS_IGNORING_THE_UPLOAD);

        verdict(request.id, uploadRegisterExtract(request), "approve");

        assertThat(without).containsEntry("register.active", CheckOutcome.SATISFIED)
                .containsEntry("register.name-match", CheckOutcome.SATISFIED);
        assertThat(outcomesOf(request.id, CHECKS_IGNORING_THE_UPLOAD)).isEqualTo(without);
    }

    @Test
    @DisplayName("an approved upload with no automatic extract leaves the other register checks pending")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void approvedUpload_withoutAnExtract_leavesTheOtherRegisterChecksUnchanged() {
        var request = seed("BE", new IdentifierUri(KBO, uniqueKboNumber()));
        var without = outcomesOf(request.id, CHECKS_IGNORING_THE_UPLOAD);

        verdict(request.id, uploadRegisterExtract(request), "approve");

        assertThat(outcomesOf(request.id, CHECKS_IGNORING_THE_UPLOAD)).isEqualTo(without);
    }

    @Test
    @DisplayName("an approved upload after a not-found extract leaves the other register checks as the extract set them")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void approvedUpload_afterANotFoundExtract_leavesTheOtherRegisterChecksUnchanged() {
        var kbo = new IdentifierUri(KBO, uniqueKboNumber());
        var request = seed("BE", kbo);
        archive(request.id, RegisterFacts.notFound(kbo));
        var without = outcomesOf(request.id, CHECKS_IGNORING_THE_UPLOAD);

        verdict(request.id, uploadRegisterExtract(request), "approve");

        assertThat(outcomesOf(request.id, CHECKS_IGNORING_THE_UPLOAD)).isEqualTo(without);
    }

    @Test
    @DisplayName("a mandate upload after a not-found extract leaves the register checks as the extract set them")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void mandateUpload_afterANotFoundExtract_leavesTheRegisterChecksUnchanged() {
        var kbo = new IdentifierUri(KBO, uniqueKboNumber());
        var request = seed("BE", kbo);
        archive(request.id, RegisterFacts.notFound(kbo));
        var registerChecks = new ArrayList<>(CHECKS_IGNORING_THE_UPLOAD);
        registerChecks.add(ENTRY_PRESENT);
        var without = outcomesOf(request.id, registerChecks);

        upload(request, null).then().statusCode(200);

        assertThat(outcomesOf(request.id, registerChecks)).isEqualTo(without);
    }

    @Test
    @DisplayName("a newer automatic not-found extract outranks an approved upload")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void newerAutomaticNotFound_afterAnApprovedUpload_fails() {
        var kbo = new IdentifierUri(KBO, uniqueKboNumber());
        var request = seed("BE", kbo);
        verdict(request.id, uploadRegisterExtract(request), "approve");

        archive(request.id, RegisterFacts.notFound(kbo));

        assertThat(outcomeOf(request.id, ENTRY_PRESENT)).isEqualTo(CheckOutcome.FAILED);
    }

    @Test
    @DisplayName("a newer automatic found extract after an approved upload satisfies entry-present")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void newerAutomaticFound_afterAnApprovedUpload_satisfies() {
        var kbo = new IdentifierUri(KBO, uniqueKboNumber());
        var request = seed("BE", kbo);
        verdict(request.id, uploadRegisterExtract(request), "approve");

        archive(request.id, new RegisterFacts(kbo, LEGAL_NAME, null, null));

        assertThat(outcomeOf(request.id, ENTRY_PRESENT)).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    @DisplayName("a newer automatic found extract after a rejected upload satisfies entry-present")
    @TestSecurity(user = APPLICANT, roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void newerAutomaticFound_afterARejectedUpload_satisfies() {
        var kbo = new IdentifierUri(KBO, uniqueKboNumber());
        var request = seed("BE", kbo);
        verdict(request.id, uploadRegisterExtract(request), "reject");

        archive(request.id, new RegisterFacts(kbo, LEGAL_NAME, null, null));

        assertThat(outcomeOf(request.id, ENTRY_PRESENT)).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    @DisplayName("a register-extract upload is refused with 400 on an NL request")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void registerExtractUpload_onAnNlRequest_isRefused() {
        var request = seed("NL", new IdentifierUri(KVK, uniqueKvkNumber()));

        assertThat(upload(request, "register-extract").statusCode()).isEqualTo(400);
    }

    @Test
    @DisplayName("a register-extract upload is refused with 400 on a DE request")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void registerExtractUpload_onADeRequest_isRefused() {
        var request = seed("DE", new IdentifierUri(EUID, "DEK1101R.HRB" + uniqueKvkNumber()));

        assertThat(upload(request, "register-extract").statusCode()).isEqualTo(400);
    }

    @Test
    @DisplayName("a register-extract upload is refused with 400 on a BE request's VAT identifier")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void registerExtractUpload_onABeNonKboIdentifier_isRefused() {
        var request = seed("BE", new IdentifierUri(VAT, "BE" + uniqueKboNumber()));

        assertThat(upload(request, "register-extract").statusCode()).isEqualTo(400);
    }

    @Test
    @DisplayName("an unknown upload kind is refused with 400")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void unknownKind_isRefused() {
        var request = seed("BE", new IdentifierUri(KBO, uniqueKboNumber()));

        assertThat(upload(request, "passport").statusCode()).isEqualTo(400);
    }

    @Test
    @DisplayName("an upload naming no kind still records a mandate attesting signatory only")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void uploadWithoutKind_recordsAMandate() {
        var request = seed("BE", new IdentifierUri(KBO, uniqueKboNumber()));

        upload(request, null).then().statusCode(200);

        assertThat(attestationsOn(request)).containsExactly(
                DocumentEvidenceTypes.EVIDENCE_TYPE + ":" + AttestationType.SIGNATORY);
    }

    @Test
    @DisplayName("a register-extract upload records the new type attesting present, pending, from the participant")
    @TestSecurity(user = APPLICANT, roles = Roles.REQUESTOR)
    void registerExtractUpload_recordsThePendingUploadedType() {
        var request = seed("BE", new IdentifierUri(KBO, uniqueKboNumber()));

        upload(request, "register-extract").then().statusCode(200)
                .body("type", is(DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT))
                .body("validationStatus", is("Pending"))
                .body("source", is("ByParticipant"));

        assertThat(attestationsOn(request))
                .containsExactly(DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT + ":" + AttestationType.PRESENT);
    }

    private Response upload(OnboardingRequest request, @Nullable String kind) {
        var spec = given().multiPart("file", "register-extract.pdf", "%PDF-1.4 extract".getBytes(),
                "application/pdf");
        if (kind != null) {
            spec = spec.multiPart("kind", kind);
        }
        return spec.when().post("/v1/onboarding-requests/{requestId}/identifiers/{identifierId}/evidence", request.id,
                identifierOf(request));
    }

    private UUID uploadRegisterExtract(OnboardingRequest request) {
        return UUID.fromString(upload(request, "register-extract").then().statusCode(200).extract().path("id"));
    }

    private static void verdict(UUID requestId, UUID evidenceId, String action) {
        given().contentType(ContentType.JSON).body("{\"reason\":\"Checked by the admin\"}").when()
                .post("/v1/onboarding-requests/{requestId}/evidence/{evidenceId}/" + action, requestId,
                        evidenceId)
                .then().statusCode(204);
    }

    private void archive(UUID requestId, RegisterFacts facts) {
        fixtures.withRequestDo(requestId, request -> RegisterExtractArchival.archiveRegisterExtract(requestWriter,
                evidenceWriter, registerExtracts, request, facts));
    }

    private CheckOutcome outcomeOf(UUID requestId, String checkId) {
        return Objects.requireNonNull(outcomesOf(requestId, List.of(checkId)).get(checkId));
    }

    private Map<String, CheckOutcome> outcomesOf(UUID requestId, List<String> checkIds) {
        var evaluation = fixtures.withRequest(requestId, enrichment::evaluate);
        var outcomes = evaluation.checks().stream().filter(check -> checkIds.contains(check.checkId()))
                .collect(Collectors.toMap(CheckResult::checkId, CheckResult::outcome));
        assertThat(outcomes).as("the evaluation carries %s", checkIds).containsOnlyKeys(checkIds);
        return outcomes;
    }

    private List<String> attestationsOn(OnboardingRequest request) {
        return fixtures.withRequest(request.id,
                managed -> managed.legalEntityIdentifiersViaJoin().iterator().next().getAttestations().stream()
                        .map(attestation -> attestation.evidence.type + ":" + attestation.attestationType).toList());
    }

    private static UUID identifierOf(OnboardingRequest request) {
        return request.legalEntityIdentifiersViaJoin().iterator().next().id;
    }

    private OnboardingRequest seed(String intakeCountry, IdentifierUri identifierUri) {
        return fixtures.aRequest().legalName(LEGAL_NAME).country(intakeCountry)
                .ownedBy(UUID.nameUUIDFromBytes(APPLICANT.getBytes()))
                .identifier(identifierUri.scheme(), identifierUri.value(), AttributeWithEvidence.Status.Pending)
                .withoutRegisterExtract().in(OnboardingRequest.Status.InProgress);
    }

    /// Returns a process-unique 10-digit KBO number with valid check digits, so the unique index on open identifiers
    /// never collides.
    private static String uniqueKboNumber() {
        var body = String.format("06%06d", NUMBER_SEQUENCE.incrementAndGet() % 1_000_000);
        var checkDigits = 97 - (Integer.parseInt(body) % 97);
        return body + String.format("%02d", checkDigits);
    }

    private static String uniqueKvkNumber() {
        return String.format("7%07d", NUMBER_SEQUENCE.incrementAndGet() % 10_000_000);
    }
}
