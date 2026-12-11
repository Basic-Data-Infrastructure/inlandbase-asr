package org.bdinetwork.asr.onboarding;

import java.util.EnumSet;
import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Stream;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.participant.internal.persistence.Contact;
import org.bdinetwork.asr.participant.internal.persistence.ContactRepository;
import org.bdinetwork.asr.participant.internal.persistence.LegalEntityRepository;
import org.bdinetwork.asr.participant.internal.persistence.ParticipantRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.entry;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;

/// Runs the application with the Liquibase `dev` context pinned — exactly what the `%dev` profile does — and proves the
/// demo onboarding queue is seeded. Counterpart of [DevSeedAbsenceTest], which proves the same changeset stays off under
/// the `test` context. Uses its own database so the seed rows cannot leak into the tests running against the regular
/// test database.
@QuarkusTest
@Tag("requires-database")
@TestProfile(DevSeedAppliedTest.DevContextProfile.class)
class DevSeedAppliedTest {

    /// Runs the Liquibase `dev` context against its own database, so the seed under test is applied from empty.
    public static class DevContextProfile implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("quarkus.liquibase.contexts", "dev", "quarkus.datasource.devservices.db-name",
                    "devseedcheck");
        }
    }

    /// The statuses a request reaches only through Submit.
    private static final Set<OnboardingRequest.Status> PAST_SUBMIT = EnumSet.of(OnboardingRequest.Status.NeedsReview,
            OnboardingRequest.Status.SentBack, OnboardingRequest.Status.Approved, OnboardingRequest.Status.Declined,
            OnboardingRequest.Status.Cancelled, OnboardingRequest.Status.Archived);

    @Inject
    OnboardingRequestRepository onboardingRequestRepository;

    @Inject
    ParticipantRepository participantRepository;

    @Inject
    LegalEntityRepository legalEntityRepository;

    @Inject
    ContactRepository contactRepository;

    @Inject
    org.bdinetwork.asr.system.SystemRepository systemRepository;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    AttributeTransitions attributes;

    @Inject
    OnboardingEnrichment enrichment;

    @Test
    void devContext_seedsDemoOnboardingQueue() {
        DevSeedFixture.SEED_REQUEST_IDS
                .forEach(seedId -> assertThat(onboardingRequestRepository.findByIdOptional(seedId))
                        .as("dev seed onboarding request %s must exist under the dev context", seedId).isPresent());
    }

    /// The applicant's "Decided" row reads `last_decided_at`, which the changeset's backfill cannot fill on a fresh
    /// database (it runs before the seed), so the seed sets it on every decided request itself.
    @Test
    void devContext_seededDecidedRequests_carryLastDecidedAt() {
        var decided = EnumSet.of(OnboardingRequest.Status.Approved, OnboardingRequest.Status.Declined,
                OnboardingRequest.Status.SentBack, OnboardingRequest.Status.Archived);

        var seededDecided = onboardingRequestRepository.listAll().stream()
                .filter(request -> decided.contains(request.status())).toList();

        assertThat(seededDecided).isNotEmpty().allSatisfy(request -> assertThat(request.lastDecidedAt)
                .as("last_decided_at of seeded %s request %s", request.status(), request.id).isNotNull());
    }

    @Test
    void devContext_seedsParticipantBackingApprovedRequest() {
        assertThat(participantRepository.findByIdOptional(DevSeedFixture.SEED_PARTICIPANT_ID)).isPresent();
    }

    /// COMP-396: the profile participant must carry both Keycloak columns, or the own-profile guard can never resolve
    /// it — see the guard's unconditional 500 on a null `keycloakOrganizationId`.
    @Test
    void devContext_seedsParticipantWithKeycloakColumnsForTheOwnProfileGuard() {
        var participant = participantRepository.findByIdOptional(DevSeedFixture.SEED_PARTICIPANT_ID).orElseThrow();

        assertThat(participant.keycloakOrganizationId).isEqualTo(DevSeedFixture.SEED_KEYCLOAK_ORGANIZATION_ID);
        assertThat(participant.ownerUserId).isEqualTo(DevSeedFixture.SEED_OWNER_USER_ID);
    }

    /// test-automation suspends and reactivates this participant on every run, so it is safe only while it owns no
    /// system (a suspend would cascade to it, and reactivate does not undo that) and has no contact (each run would mail
    /// the Primary contact twice). Its fixed id is what lets an environment reset recreate it under the
    /// same `AuditFixtureParticipantId`.
    @Test
    void devContext_seedsAnActiveSystemlessContactlessAuditFixtureParticipant() {
        var participant = participantRepository.findByIdOptional(DevSeedFixture.SEED_AUDIT_FIXTURE_PARTICIPANT_ID)
                .orElseThrow();
        var legalEntity = legalEntityRepository.findByParticipant(participant.id).orElseThrow();

        assertThat(participant.status).isEqualTo(Participant.Status.Active);
        assertThat(systemRepository.findByParticipantId(participant.id)).isEmpty();
        assertThat(contactRepository.findByLegalEntity(legalEntity.id)).isEmpty();
    }

    @Test
    void devContext_seedsExactlyOneLegalEntityForTheProfileParticipant() {
        assertThat(legalEntityRepository.findByParticipant(DevSeedFixture.SEED_PARTICIPANT_ID)).isPresent()
                .get()
                .satisfies(legalEntity -> assertThat(legalEntity.id).isEqualTo(DevSeedFixture.SEED_LEGAL_ENTITY_ID));
    }

    @Test
    void devContext_seedsPrimaryAndTechnicalContacts() {
        var contacts = contactRepository.findByLegalEntity(DevSeedFixture.SEED_LEGAL_ENTITY_ID);

        assertThat(contacts).extracting(contact -> contact.contactType)
                .containsExactlyInAnyOrder(Contact.ContactType.Primary,
                        Contact.ContactType.Technical);
    }

    /// Guards the seed's demo value rather than its mere presence: the ready-to-approve request has to carry the shape
    /// the NL requirements demand of an approval — under review, with a single Verified identifier of the country's
    /// organization alias scheme. A seed edit that leaves it Pending, or adds a second identifier, would still insert a
    /// row, and the admin's Approve would then refuse.
    @Test
    void devContext_seedsARequestTheAdminCanApproveWithoutOverrides() {
        var request = onboardingRequestRepository.findByIdOptional(DevSeedFixture.SEED_APPROVABLE_REQUEST_ID)
                .orElseThrow();

        assertThat(request.status()).isEqualTo(OnboardingRequest.Status.NeedsReview);
        assertThat(request.intakeCountry).isEqualTo("NL");
        assertThat(request.street).isNotBlank();
        assertThat(request.houseNumber).isNotBlank();
        assertThat(request.legalEntityIdentifiersViaJoin()).singleElement().satisfies(identifier -> {
            assertThat(identifier.identifierUri.scheme().value()).isEqualTo("urn:iso6523:0106");
            assertThat(identifier.validationStatus).isEqualTo(AttributeWithEvidence.Status.Verified);
        });
    }

    /// Guards the intake invariant the seed has to share: every request has an applicant. A request without one leaves
    /// its signature with no signer to name, and the evidence pop-up shows a raw id.
    @Test
    void devContext_seedsAnApplicantOnEveryRequest() {
        DevSeedFixture.SEED_REQUEST_IDS.forEach(seedId -> assertThat(
                onboardingRequestRepository.findByIdOptional(seedId).orElseThrow().applicantUserId)
                .as("dev seed onboarding request %s must have an applicant", seedId).isNotNull());
    }

    /// Guards the applicant side of the demo: arda's own request has to be editable, because every applicant flow the
    /// walkthrough drives needs it. The wizard redirects a request outside {Created, InProgress, SentBack} to the
    /// read-only status page and the eHerkenning step-up start endpoint refuses it, so a seed edit that submits this row
    /// would still insert it and then strand the whole applicant demo on a page with no actions.
    @Test
    void devContext_seedsAnEditableRequestForArda() {
        var request = onboardingRequestRepository.findByIdOptional(DevSeedFixture.SEED_ARDA_EDITABLE_REQUEST_ID)
                .orElseThrow();

        assertThat(request.status()).isIn(OnboardingRequest.Status.Created, OnboardingRequest.Status.InProgress,
                OnboardingRequest.Status.SentBack);
        assertThat(request.applicantUserId).isNotNull();
        assertThat(request.submittedAt).isNull();
    }

    /// Guards the rows approving a demo request fills: each request past submit that is open, Declined or Cancelled
    /// holds one live `Pending` row per decision its evaluator declares, as the real submit leaves it — bar the
    /// signed-terms row the unsigned override demo lacks.
    @Test
    void devContext_seedsThePendingDecisionRowsSubmitOpens() {
        DevSeedFixture.SEED_PENDING_DECISION_ATTRIBUTE_IDS.forEach((requestId, attributeIds) -> {
            var expected = new HashSet<>(fixtures.withRequest(requestId, enrichment::declaredDecisionIds));
            if (requestId.equals(DevSeedFixture.SEED_UNSIGNED_SUBMITTED_REQUEST_ID)) {
                expected.remove(OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED);
            }

            assertThat(attributes.decisionAnswers(requestId)).as("decision rows of request %s", requestId)
                    .containsOnlyKeys(expected)
                    .allSatisfy(
                            (decisionId, status) -> assertThat(status).isEqualTo(AttributeWithEvidence.Status.Pending));
            assertThat(fixtures.liveDecisionAttributeIds(requestId)).containsExactlyInAnyOrderElementsOf(attributeIds);
        });
    }

    /// Guards the signature a submitted request cannot exist without: `terms.signed` refuses Submit, so a request past
    /// submit reads as signed only if a signature backs its terms row. The one exception is the unsigned BE override
    /// demo. Classified by status, the state Submit leaves behind.
    @Test
    void devContext_signsEveryRequestPastSubmitButTheUnsignedOverrideDemo() {
        var pastSubmit = DevSeedFixture.SEED_REQUEST_IDS.stream()
                .filter(id -> !id.equals(DevSeedFixture.SEED_UNSIGNED_SUBMITTED_REQUEST_ID))
                .filter(id -> PAST_SUBMIT.contains(onboardingRequestRepository.findById(id).status()))
                .toList();

        assertThat(pastSubmit).hasSize(24).allSatisfy(requestId -> assertThat(fixtures.signedTermsRead(requestId))
                .as("signed terms of request %s", requestId)
                .hasValueSatisfying(terms -> assertThat(terms.signatureVerdicts()).isNotEmpty()));
    }

    /// Guards the note a sendBack or decline refuses to go without, which the applicant reads as the reviewer's ask.
    @Test
    void devContext_seedsTheDecisionNoteOnEverySentBackOrDeclinedRequest() {
        var decided = DevSeedFixture.SEED_REQUEST_IDS.stream()
                .map(onboardingRequestRepository::findById)
                .filter(request -> request.status() == OnboardingRequest.Status.SentBack
                        || request.status() == OnboardingRequest.Status.Declined)
                .toList();

        assertThat(decided).isNotEmpty().allSatisfy(request -> assertThat(request.lastDecisionNote)
                .as("decision note of request %s", request.id).isNotBlank());
    }

    /// Guards the drafts against a submission date only Submit stamps.
    @Test
    void devContext_leavesTheDraftsUnsubmitted() {
        assertThat(DevSeedFixture.SEED_DRAFT_REQUEST_IDS).allSatisfy(draftId -> assertThat(
                onboardingRequestRepository.findById(draftId).submittedAt).as("submittedAt of draft %s", draftId)
                .isNull());
    }

    /// Guards the short Ref the portals show, the first eight characters of the id, against repeating across the seed.
    @Test
    void devContext_givesEveryRequestADistinctShortRef() {
        var refs = DevSeedFixture.SEED_REQUEST_IDS.stream().map(id -> id.toString().substring(0, 8)).toList();

        assertThat(refs).doesNotHaveDuplicates();
    }

    /// Guards the unsigned states the demo still has to show: the BE override demo past submit, and a draft whose
    /// applicant has not reached the sign step yet.
    @Test
    void devContext_leavesTheOverrideDemoAndADraftUnsigned() {
        assertThat(fixtures.signedTermsRead(DevSeedFixture.SEED_UNSIGNED_SUBMITTED_REQUEST_ID)).isEmpty();
        assertThat(DevSeedFixture.SEED_DRAFT_REQUEST_IDS)
                .anySatisfy(draftId -> assertThat(fixtures.signedTermsRead(draftId)).isEmpty());
    }

    /// Guards the three verdicts an admin can give a signature, so each one can be demoed without producing it first.
    @Test
    void devContext_seedsASignatureInEveryVerdict() {
        var verdicts = DevSeedFixture.SEED_REQUEST_IDS.stream()
                .flatMap(id -> fixtures.signedTermsRead(id).stream())
                .flatMap(terms -> terms.signatureVerdicts().stream())
                .toList();

        assertThat(verdicts).contains(Evidence.Status.Pending, Evidence.Status.Approved, Evidence.Status.Rejected);
    }

    /// Guards the re-sign demo: a sent-back request whose signature the admin rejected, with the answer on its audit
    /// trail, so the applicant has to sign again before she can resubmit.
    @Test
    void devContext_seedsASentBackRequestWhoseSignatureTheAdminRejected() {
        var requestId = DevSeedFixture.SEED_REJECTED_TERMS_REQUEST_ID;

        assertThat(fixtures.signedTermsRead(requestId)).hasValueSatisfying(terms -> {
            assertThat(terms.status()).isEqualTo(AttributeWithEvidence.Status.Rejected);
            assertThat(terms.signatureVerdicts()).containsExactly(Evidence.Status.Rejected);
        });
        assertThat(attributes.decisionAnswers(requestId)).containsOnly(
                entry("valid-registered-company", AttributeWithEvidence.Status.Pending),
                entry("contact-person-identity", AttributeWithEvidence.Status.Pending),
                entry(OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED,
                        AttributeWithEvidence.Status.Rejected));
        assertThat(fixtures.auditRecordsFor("OnboardingDecisionAnswer", requestId.toString()))
                .singleElement()
                .satisfies(answer -> {
                    var payload = Objects.requireNonNull(answer.payload(), "decision answer payload");
                    assertThat(payload.path("decisionId").asText())
                            .isEqualTo(OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED);
                    assertThat(payload.path("from").asText()).isEqualTo("Pending");
                    assertThat(payload.path("to").asText()).isEqualTo("Rejected");
                });
    }

    /// The sent-back demo is only reachable when the applicant can act on it, so the request carries the verification
    /// evidence the other submitted requests carry alongside the rejected signature and the reviewer's note. Read the
    /// way the applicant reads it: the owning requestor's request view.
    @Test
    @TestSecurity(user = "d25d8f6b-9686-446c-b9dc-1de63581c868", roles = Roles.REQUESTOR)
    void devContext_sentBackRequestCarriesVerificationEvidenceBesideTheRejectedSignature() {
        var view = given().when().get("/v1/onboarding-requests/" + DevSeedFixture.SEED_REJECTED_TERMS_REQUEST_ID)
                .then().statusCode(200).extract().jsonPath();

        assertThat(view.getList("identifiers.find { it.identifierUri.value == '90004143' }.evidences"))
                .as("verification evidence on the sent-back request's own identifier").isNotEmpty();
        assertThat(view.getString("termsAndConditionsSigned.validationStatus")).isEqualTo("Rejected");
        assertThat(view.getList("termsAndConditionsSigned.evidences.validationStatus.flatten()"))
                .containsExactly("Rejected");
        assertThat(view.getString("lastDecisionNote")).isEqualTo(
                "We could not read the signature on your signed terms and conditions: the scan is too blurry. Please sign the terms again, or upload a clearer scan.");
    }

    /// Guards the audit trail against the rows it describes: each decision answer on it is the answer the request
    /// holds, and a signed-terms row answered Verified is backed by an Approved signature.
    @Test
    void devContext_holdsEveryDecisionAnswerItsAuditTrailRecords() {
        DevSeedFixture.SEED_REQUEST_IDS.forEach(requestId -> {
            var answers = attributes.decisionAnswers(requestId);
            fixtures.auditRecordsFor("OnboardingDecisionAnswer", requestId.toString()).forEach(answer -> {
                var payload = Objects.requireNonNull(answer.payload(), "decision answer payload");
                assertThat(answers.get(payload.path("decisionId").asText()))
                        .as("answer to %s on request %s", payload.path("decisionId").asText(), requestId)
                        .hasToString(payload.path("to").asText());
            });
            fixtures.signedTermsRead(requestId)
                    .filter(terms -> terms.status() == AttributeWithEvidence.Status.Verified)
                    .ifPresent(terms -> assertThat(terms.signatureVerdicts()).as("signature of request %s", requestId)
                            .contains(Evidence.Status.Approved));
        });
    }

    /// Guards the Approved requests against what admission leaves behind: the Participant holds every live decision row
    /// of the request it was admitted from.
    @Test
    void devContext_givesEveryApprovedRequestsDecisionRowsToItsParticipant() {
        var approved = DevSeedFixture.SEED_REQUEST_IDS.stream()
                .filter(id -> onboardingRequestRepository.findById(id).status() == OnboardingRequest.Status.Approved)
                .toList();

        assertThat(approved).isNotEmpty().allSatisfy(requestId -> {
            var participantId = fixtures.withRequest(requestId,
                    request -> Objects.requireNonNull(request.participant, "participant of an Approved request").id);
            assertThat(fixtures.participantDecisionAttributeIds(participantId))
                    .as("decision rows of the participant admitted from request %s", requestId)
                    .containsExactlyInAnyOrderElementsOf(fixtures.liveDecisionAttributeIds(requestId));
        });
    }

    /// Guards the request audit trail against status names the lifecycle no longer has: every status it names is a
    /// current one, and the last one is the status the request holds.
    @Test
    void devContext_auditsOnlyCurrentStatusesEndingAtTheRequestsOwn() {
        var statusNames = EnumSet.allOf(OnboardingRequest.Status.class).stream().map(Enum::name).toList();

        DevSeedFixture.SEED_REQUEST_IDS.forEach(requestId -> {
            var trail = fixtures.auditRecordsFor("OnboardingRequest", requestId.toString()).stream()
                    .map(OnboardingFixtures.AuditEntry::payload)
                    .filter(Objects::nonNull)
                    .flatMap(payload -> Stream.of(payload.path("status"), payload.path("from"), payload.path("to")))
                    .filter(JsonNode::isTextual)
                    .map(JsonNode::asText)
                    .toList();
            if (trail.isEmpty()) {
                return;
            }

            assertThat(trail).as("statuses on the audit trail of request %s", requestId).isSubsetOf(statusNames);
            assertThat(trail.getLast()).as("last audited status of request %s", requestId)
                    .isEqualTo(onboardingRequestRepository.findById(requestId).status().name());
        });
    }

    @Test
    void devContext_seedsSystemForProfileParticipant() {
        var system = systemRepository.findByIdOptional(DevSeedFixture.SEED_SYSTEM_ID).orElseThrow();
        assertThat(system.name).isEqualTo("LogiFlow");
        assertThat(system.participant.id).isEqualTo(DevSeedFixture.SEED_PARTICIPANT_ID);
    }

    /// The seed half of the dev realm's static M2M client: that client names [DevSeedFixture#SEED_SYSTEM_ID], and its
    /// `legal_identifiers` claim is the Verified identifiers of the system's participant, here its one real KvK test
    /// number. [org.bdinetwork.asr.system.keycloak.KeycloakSystemProvisionerIT] proves the live half, against a row of
    /// its own.
    @Test
    void devContext_seedsOneVerifiedIdentifierBehindTheStaticSystemClient() {
        var verified = QuarkusTransaction.requiringNew().call(() -> systemRepository
                .findByIdOptional(DevSeedFixture.SEED_SYSTEM_ID).orElseThrow().participant.identifiersViaJoin().stream()
                .filter(identifier -> identifier.validationStatus == AttributeWithEvidence.Status.Verified)
                .map(identifier -> identifier.identifierUri.toString())
                .toList());

        assertThat(verified).containsExactly(DevSeedFixture.SEED_SYSTEM_VERIFIED_IDENTIFIER);
    }

    /// COMP-538: the approved request and the participant it produced must agree on the same company, since the
    /// participant side (Keycloak org/owner linkage) is pinned and cannot change — a stale request-side identity
    /// (formerly "Zeeland Port Services") made the admin's request-details screen and the own-profile read disagree on
    /// which company `…a05` had approved.
    @Test
    void devContext_approvedRequestAgreesWithItsParticipantsLegalEntity() {
        var request = onboardingRequestRepository.findByIdOptional(DevSeedFixture.SEED_APPROVED_REQUEST_ID)
                .orElseThrow();
        var legalEntity = legalEntityRepository.findByParticipant(DevSeedFixture.SEED_PARTICIPANT_ID).orElseThrow();
        var primaryContact = contactRepository.findByLegalEntity(DevSeedFixture.SEED_LEGAL_ENTITY_ID)
                .stream()
                .filter(contact -> contact.contactType == Contact.ContactType.Primary)
                .findFirst()
                .orElseThrow();

        assertThat(request.legalName).isEqualTo(legalEntity.primaryLegalName);
        assertThat(request.street).isEqualTo(legalEntity.street);
        assertThat(request.houseNumber).isEqualTo(legalEntity.houseNumber);
        assertThat(request.postalCode).isEqualTo(legalEntity.postalCode);
        assertThat(request.city).isEqualTo(legalEntity.city);
        assertThat(request.countryCode).isEqualTo(legalEntity.countryCode);
        assertThat(request.applicantName).isEqualTo(primaryContact.fullName);
        assertThat(request.applicantEmail).isEqualTo(primaryContact.email);
    }

    /// COMP-538: no seeded request may still carry the retired "Zeeland" identity, and the approved request must carry
    /// the renamed one.
    @Test
    void devContext_seedHasNoStaleCompanyName() {
        var legalNames = DevSeedFixture.SEED_REQUEST_IDS.stream()
                .map(id -> onboardingRequestRepository.findByIdOptional(id).orElseThrow())
                .map(request -> request.legalName)
                .toList();

        assertThat(legalNames).noneMatch(legalName -> legalName != null && legalName.contains("Zeeland"));

        var approvedRequest = onboardingRequestRepository.findByIdOptional(DevSeedFixture.SEED_APPROVED_REQUEST_ID)
                .orElseThrow();
        assertThat(approvedRequest.legalName).isEqualTo(DevSeedFixture.SEED_APPROVED_REQUEST_LEGAL_NAME);
    }

    /// Pins the seed's current size by asserting the total row counts in the database. This fails if the seed count
    /// drifts from the intentional state.
    @Test
    void devContext_seedMatchesExpectedRowCounts() {
        assertThat(onboardingRequestRepository.count()).isEqualTo(28);
        assertThat(participantRepository.count()).isEqualTo(12);
        // 38 decision rows on the open, Declined and Cancelled requests, plus the signed-terms row of each of the 11
        // Approved and Archived requests.
        assertThat(DevSeedFixture.SEED_REQUEST_IDS.stream().mapToLong(fixtures::decisionAttributeRowCount).sum())
                .isEqualTo(49);
    }
}
