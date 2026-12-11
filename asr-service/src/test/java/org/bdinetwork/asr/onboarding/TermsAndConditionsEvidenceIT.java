package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.HashMap;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.governance.internal.persistence.TermsAndConditionsRepository;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.is;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

@QuarkusTest
@Tag("requires-database")
public class TermsAndConditionsEvidenceIT {

    private static final String ONBOARDING_PATH = "/v1/onboarding-requests";
    private static final String CTN_NL_PATH = "/v1/onboarding/ctn-nl";
    private static final String TC_PATH = "/v1/terms-and-conditions";
    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    TermsAndConditionsRepository tcRepository;

    @Inject
    org.bdinetwork.asr.document.DocumentService documentService;

    @Inject
    EvidenceRepository evidenceRepository;

    @Test
    @TestSecurity(user = "alice", roles = Roles.REQUESTOR)
    void signTermsAndConditions_createsEvidenceWithDocumentLink() {
        // 1. Create a current T&C version directly for a specific test locale. The document is stored in its own
        // transaction so its id is available in this test method's own scope, for the documentId assertion below.
        UUID docId = QuarkusTransaction.requiringNew().call(() -> {
            var caller = new org.bdinetwork.asr.document.CallerContext(UUID.randomUUID(), java.util.Set.of());
            var newDoc = new org.bdinetwork.asr.document.NewDocument(
                    org.bdinetwork.asr.document.DocumentTypes.TERMS_AND_CONDITIONS, "application/pdf", "tc.pdf", null);
            return documentService.store(caller, newDoc,
                    new java.io.ByteArrayInputStream("%PDF-1.5 content".getBytes())).id();
        });

        UUID tcId = QuarkusTransaction.requiringNew().call(() -> {
            tcRepository.update("isCurrent = false where locale = 'test-rest' and isCurrent = true");
            var tc = new org.bdinetwork.asr.governance.entity.TermsAndConditions();
            tc.version = "1.1.0-test";
            tc.locale = "test-rest";
            tc.documentId = docId;
            tc.isCurrent = true;
            tcRepository.persist(tc);
            return tc.id;
        });

        // 2. Seed a request owned by alice with the matching locale
        UUID requestId = QuarkusTransaction.requiringNew().call(() -> {
            var request = new OnboardingRequest();
            request.applicantUserId = UUID.nameUUIDFromBytes("alice".getBytes());
            request.applicantLocale = "test-rest";
            request.markCreated();
            request.transitionTo(OnboardingRequest.Status.InProgress);
            request.submittedAt = Instant.now();

            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, "12345678");
            request.addIdentifier(identifier);

            identifierRepository.persist(identifier);
            repository.persist(request);
            return request.id;
        });

        // 3. Edit with T&C signed = true through the per-country NL edit PUT (D3/COMP-287; the generic requestor PUT is
        // retired). The payload binds to EditNlOnboardingReq: the flag is named signedTermsAndConditions there, and
        // legalName/applicantName are @NotBlank, so a flag-only body is a 400. No kvkNumber is sent, so the (frozen once
        // Submitted) identifier is left untouched and only the scalar edit + T&C signature land.
        var body = new HashMap<String, Object>();
        body.put("legalName", "Probe Co B.V.");
        body.put("applicantName", "Alice Owner");
        body.put("signedTermsAndConditions", true);

        given().contentType(ContentType.JSON).body(body).when().put(CTN_NL_PATH + "/" + requestId).then()
                .statusCode(204);

        // 4. Verify evidence exists and is linked to document
        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var signed = request.termsAndConditionsSigned();
            assertThat(signed).isNotNull();
            var evidences = signed.getEvidences();
            assertThat(evidences).hasSize(1);
            var evidence = evidences.get(0);
            assertThat(evidence.type).isEqualTo(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE);
            assertThat(evidence.termsAndConditionsSignature).isNotNull();
            assertThat(evidence.termsAndConditionsSignature.termsAndConditions.id).isEqualTo(tcId);

            // Verify documentId/fileName are in details via API — documentId is what lets a signed T&C row
            // offer a document to view, the same key the uploaded-document provider reports.
            given().when().get(ONBOARDING_PATH + "/" + requestId + "/compliance/evidence").then().statusCode(200)
                    .body("[0].type", is("TermsAndConditionsSignature"))
                    .body("[0].details.documentId", is(docId.toString()))
                    .body("[0].details.fileName", is("tc.pdf"))
                    .body("[0].details.version", is("1.1.0-test"));

            // Verify document is downloadable
            given().when().get(ONBOARDING_PATH + "/" + requestId + "/compliance/evidence/" + evidence.id + "/document")
                    .then().statusCode(200).contentType("application/pdf")
                    .header("Content-Disposition", is("attachment; filename=\"tc.pdf\"; filename*=UTF-8''tc.pdf"));
        });
    }

    /// Pins what the shared [org.bdinetwork.asr.attribute.EvidenceService#record(OnboardingDecisionAttribute,
    /// org.bdinetwork.asr.attribute.NewEvidence)] overload persists for this signed-terms writer, including its
    /// `reason`/`examinedEvidenceId`: `OnboardingTransitionsImpl` builds its `NewEvidence` with the 4-arg constructor,
    /// which defaults both to null, so a shared caller that also copies those two fields into the persisted row is a
    /// null-through here and changes nothing about what a signed T&C row carries.
    @Test
    @TestSecurity(user = "alice", roles = Roles.REQUESTOR)
    void signTermsAndConditions_persistsSourceStatusAttributionAndLeavesReasonAndExaminedEvidenceNull() {
        var applicantSub = UUID.nameUUIDFromBytes("alice".getBytes());

        UUID docId = QuarkusTransaction.requiringNew().call(() -> {
            var caller = new org.bdinetwork.asr.document.CallerContext(UUID.randomUUID(), java.util.Set.of());
            var newDoc = new org.bdinetwork.asr.document.NewDocument(
                    org.bdinetwork.asr.document.DocumentTypes.TERMS_AND_CONDITIONS, "application/pdf", "tc2.pdf", null);
            return documentService.store(caller, newDoc,
                    new java.io.ByteArrayInputStream("%PDF-1.5 content".getBytes())).id();
        });

        QuarkusTransaction.requiringNew().run(() -> {
            tcRepository.update("isCurrent = false where locale = 'test-rest2' and isCurrent = true");
            var tc = new org.bdinetwork.asr.governance.entity.TermsAndConditions();
            tc.version = "1.2.0-test";
            tc.locale = "test-rest2";
            tc.documentId = docId;
            tc.isCurrent = true;
            tcRepository.persist(tc);
        });

        UUID requestId = QuarkusTransaction.requiringNew().call(() -> {
            var request = new OnboardingRequest();
            request.applicantUserId = applicantSub;
            request.applicantLocale = "test-rest2";
            request.markCreated();
            request.transitionTo(OnboardingRequest.Status.InProgress);
            request.submittedAt = Instant.now();

            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, "87654321");
            request.addIdentifier(identifier);
            identifierRepository.persist(identifier);

            repository.persist(request);
            return request.id;
        });

        var body = new HashMap<String, Object>();
        body.put("legalName", "Probe Co B.V.");
        body.put("applicantName", "Alice Owner");
        body.put("signedTermsAndConditions", true);

        given().contentType(ContentType.JSON).body(body).when().put(CTN_NL_PATH + "/" + requestId).then()
                .statusCode(204);

        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var signed = request.termsAndConditionsSigned();
            assertThat(signed).isNotNull();
            var evidence = signed.getEvidences().get(0);
            assertThat(evidence.termsAndConditionsSignature).isNotNull();

            assertThat(evidence.type).isEqualTo(EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE);
            assertThat(evidence.source).isEqualTo(org.bdinetwork.asr.attribute.entity.Evidence.Source.ByParticipant);
            assertThat(evidence.validationStatus)
                    .isEqualTo(org.bdinetwork.asr.attribute.entity.Evidence.Status.Pending);
            assertThat(evidence.createdBy).isEqualTo(applicantSub);
            assertThat(evidence.termsAndConditionsSignature.signerUserId).isEqualTo(applicantSub);
            assertThat(evidence.reason).isNull();
            assertThat(evidence.examinedEvidenceId).isNull();
        });
    }

    @Test
    @TestSecurity(user = "bob", roles = Roles.REQUESTOR)
    void signTermsAndConditions_withRegionQualifiedLocale_linksTheBaseLanguageVersion() {
        // Real T&C rows are seeded at base-language locales ("en"/"nl"/"de"), but applicantLocale is stored as the
        // full BCP-47 tag the browser sends (e.g. "nl-NL"). The signature must link to the base-language version the
        // applicant actually read in the modal, not silently fall back to a different "en" row. The pseudo-locale here
        // carries no hyphen of its own, since the base language is the segment before the first one.
        UUID baseTcId = QuarkusTransaction.requiringNew().call(() -> {
            tcRepository.update("isCurrent = false where locale = 'trq' and isCurrent = true");
            tcRepository.update("isCurrent = false where locale = 'en' and isCurrent = true and version = 'trq-en'");

            var caller = new org.bdinetwork.asr.document.CallerContext(UUID.randomUUID(), java.util.Set.of());

            // The English row, present but must NOT be the one the signature links to.
            var enDoc = documentService.store(caller,
                    new org.bdinetwork.asr.document.NewDocument(
                            org.bdinetwork.asr.document.DocumentTypes.TERMS_AND_CONDITIONS,
                            "application/pdf", "tc-en.pdf", null),
                    new java.io.ByteArrayInputStream("%PDF-1.5 en".getBytes()));
            var enTc = new org.bdinetwork.asr.governance.entity.TermsAndConditions();
            enTc.version = "trq-en";
            enTc.locale = "en";
            enTc.documentId = enDoc.id();
            enTc.isCurrent = true;
            tcRepository.persist(enTc);

            // The base-language row the applicant actually saw in the modal for locale "test-rq".
            var baseDoc = documentService.store(caller,
                    new org.bdinetwork.asr.document.NewDocument(
                            org.bdinetwork.asr.document.DocumentTypes.TERMS_AND_CONDITIONS,
                            "application/pdf", "tc-base.pdf", null),
                    new java.io.ByteArrayInputStream("%PDF-1.5 base".getBytes()));
            var baseTc = new org.bdinetwork.asr.governance.entity.TermsAndConditions();
            baseTc.version = "trq-base";
            baseTc.locale = "trq";
            baseTc.documentId = baseDoc.id();
            baseTc.isCurrent = true;
            tcRepository.persist(baseTc);

            return baseTc.id;
        });

        UUID requestId = QuarkusTransaction.requiringNew().call(() -> {
            var request = new OnboardingRequest();
            request.applicantUserId = UUID.nameUUIDFromBytes("bob".getBytes());
            request.applicantLocale = "trq-XX";
            request.markCreated();
            request.transitionTo(OnboardingRequest.Status.InProgress);
            request.submittedAt = Instant.now();

            var identifier = new LegalEntityIdentifier();
            identifier.identifierUri = new IdentifierUri(SCHEME_0106, "87654321");
            request.addIdentifier(identifier);

            identifierRepository.persist(identifier);
            repository.persist(request);
            return request.id;
        });

        var body = new HashMap<String, Object>();
        body.put("legalName", "Regio Co B.V.");
        body.put("applicantName", "Bob Owner");
        body.put("signedTermsAndConditions", true);

        given().contentType(ContentType.JSON).body(body).when().put(CTN_NL_PATH + "/" + requestId).then()
                .statusCode(204);

        QuarkusTransaction.requiringNew().run(() -> {
            var request = repository.findById(requestId);
            var signed = request.termsAndConditionsSigned();
            assertThat(signed).isNotNull();
            var evidences = signed.getEvidences();
            assertThat(evidences).hasSize(1);
            var evidence = evidences.get(0);
            assertThat(evidence.termsAndConditionsSignature).isNotNull();
            assertThat(evidence.termsAndConditionsSignature.termsAndConditions.id).isEqualTo(baseTcId);
        });
    }
}
