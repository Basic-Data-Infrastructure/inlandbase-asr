package org.bdinetwork.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.DevLiquibaseContextProfile;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.DocumentEvidenceRepository;
import org.bdinetwork.asr.attribute.entity.DocumentEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeDisplay;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.document.CallerContext;
import org.bdinetwork.asr.document.DocumentService;
import org.bdinetwork.asr.document.DocumentTypes;
import org.bdinetwork.asr.document.NewDocument;
import org.bdinetwork.asr.error.OwnershipDeniedException;
import org.bdinetwork.asr.governance.internal.persistence.TermsAndConditionsRepository;
import org.bdinetwork.asr.onboarding.dto.EditOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ActiveParticipantExistsException;
import org.bdinetwork.asr.onboarding.exceptions.OnboardingNotEditableException;
import org.bdinetwork.asr.onboarding.internal.OnboardingTransitionsImpl;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// DB-backed test of the edit shell ([OnboardingEditor#edit], renamed from `enrich` by D3/COMP-287): the editable
/// subset persists, the lifecycle status is never written, read-only fields are untouched, and the
/// Created/InProgress-only identifier rule holds while a duplicate open request is allowed. Ownership and editable-state
/// guards are exercised here at the bean; HTTP wiring is covered in the per-country provider tests.
@QuarkusTest
@Tag("requires-database")
@TestProfile(DevLiquibaseContextProfile.class)
class OnboardingEditShellTest {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingEditor editor;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifierRepository;

    @Inject
    TermsAndConditionsRepository tcRepository;

    @Inject
    EvidenceRepository evidenceRepository;

    @Inject
    DocumentEvidenceRepository docEvidenceRepository;

    @Inject
    DocumentService documentService;

    @Inject
    OnboardingFixtures fixtures;

    private static EditOnboardingReq edit() {
        return new EditOnboardingReq("Acme Logistics International B.V.", "Alice Corrected", "Havenstraat", "12", null,
                "3011XX", "Rotterdam", "NL", false, null, null, null, null);
    }

    @Test
    void edit_ownerSubmittedRequest_persistsEditableSubsetAndKeepsStatus() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74145678", Status.InProgress, owner.sub());

        editor.edit(requestId, owner, edit());

        var stored = reload(requestId);
        assertThat(stored.status()).as("status unchanged by edit").isEqualTo(Status.InProgress);
        assertThat(stored.legalName).isEqualTo("Acme Logistics International B.V.");
        assertThat(stored.applicantName).isEqualTo("Alice Corrected");
        assertThat(stored.street).isEqualTo("Havenstraat");
        assertThat(stored.houseNumber).isEqualTo("12");
        assertThat(stored.postalCode).isEqualTo("3011XX");
        assertThat(stored.city).isEqualTo("Rotterdam");
        assertThat(stored.countryCode).isEqualTo("NL");
    }

    @Test
    void edit_ownerChangesRequestedRequest_isEditable() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74245678", Status.SentBack, owner.sub());

        editor.edit(requestId, owner, edit());

        assertThat(reload(requestId).status()).isEqualTo(Status.SentBack);
        assertThat(reload(requestId).legalName).isEqualTo("Acme Logistics International B.V.");
    }

    @Test
    void edit_leavesReadOnlyFieldsUntouched() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74345678", Status.InProgress, owner.sub());
        var beforeIdentifiersSize = reload(requestId).legalEntityIdentifiersViaJoin().size();
        var beforeFirstIdentifierUri = reload(requestId).legalEntityIdentifiersViaJoin().iterator()
                .next().identifierUri;
        var beforeEmail = reload(requestId).applicantEmail;
        var beforeCountry = reload(requestId).intakeCountry;

        editor.edit(requestId, owner, edit());

        var after = reload(requestId);
        assertThat(after.legalEntityIdentifiersViaJoin()).hasSize(beforeIdentifiersSize);
        assertThat(after.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(beforeFirstIdentifierUri);
        assertThat(after.applicantEmail).isEqualTo(beforeEmail);
        assertThat(after.intakeCountry).isEqualTo(beforeCountry);
    }

    @Test
    void edit_byNonOwner_isRefusedAndLeavesRequestUnchanged() {
        var owner = new Actor(UUID.randomUUID());
        var stranger = new Actor(UUID.randomUUID());
        var requestId = seed("74445678", Status.NeedsReview, owner.sub());

        assertThatThrownBy(() -> editor.edit(requestId, stranger, edit())).isInstanceOf(OwnershipDeniedException.class);

        assertThat(reload(requestId).legalName).isEqualTo("Probe Co B.V.");
    }

    @Test
    void edit_whenUnderReview_isRefusedAsNotEditable() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74545678", Status.NeedsReview, owner.sub());

        assertThatThrownBy(() -> editor.edit(requestId, owner, edit()))
                .isInstanceOf(OnboardingNotEditableException.class);
    }

    @Test
    void edit_whenApproved_isRefusedAsNotEditable() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74645678", Status.Approved, owner.sub());

        assertThatThrownBy(() -> editor.edit(requestId, owner, edit()))
                .isInstanceOf(OnboardingNotEditableException.class);
    }

    /// Created/InProgress-only identifier edit: an owner may re-mint the business register identifier of their
    /// pre-submission request.
    @Test
    void edit_draftIdentifier_reMintsAndReplaces() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74745678", Status.Created, owner.sub());

        editor.edit(requestId, owner, withIdentifier("88888888"));

        var stored = reload(requestId);
        assertThat(stored.legalEntityIdentifiersViaJoin()).hasSize(1);
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "88888888"));
    }

    /// Created/InProgress-only identifier edit, the InProgress half of the rule (the Created half is
    /// [#edit_draftIdentifier_reMintsAndReplaces]; closes a gap left by deleting ApplicationWizardBrowserE2EIT,
    /// COMP-604): the re-mint is not Created-only, an owner may still change the identifier once the request has been
    /// promoted to InProgress.
    @Test
    void edit_inProgressIdentifier_reMintsAndReplaces() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74695678", Status.InProgress, owner.sub());

        editor.edit(requestId, owner, withIdentifier("88880088"));

        var stored = reload(requestId);
        assertThat(stored.legalEntityIdentifiersViaJoin()).hasSize(1);
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "88880088"));
    }

    /// An identifier can already carry Document evidence (e.g. an uploaded register extract) by the time it is
    /// re-minted, since an automatic check can record it as early as Created/InProgress. `document_evidence` holds a NO
    /// ACTION FK back to evidence, so a hard DELETE of that evidence is rejected; re-minting soft-deletes it and removes
    /// its attestations instead.
    @Test
    void edit_draftIdentifierWithDocumentEvidence_reMintsWithoutFkViolation() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("77145678", Status.InProgress, owner.sub());
        var identifierId = reload(requestId).legalEntityIdentifiersViaJoin().iterator().next().id;
        var evidenceId = setupDocumentEvidence(owner.sub(), identifierId, "extract.pdf", "dummy content");

        editor.edit(requestId, owner, withIdentifier("77245678"));

        var stored = reload(requestId);
        assertThat(stored.legalEntityIdentifiersViaJoin()).hasSize(1);
        assertThat(stored.legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "77245678"));

        var survivingEvidence = QuarkusTransaction.requiringNew().call(() -> evidenceRepository.findById(evidenceId));
        assertThat(survivingEvidence).as("old evidence kept as soft-deleted history, not hard-deleted").isNotNull();
        assertThat(survivingEvidence.deleted).isTrue();
        var attestations = QuarkusTransaction.requiringNew()
                .call(() -> evidenceRepository.getEntityManager()
                        .createQuery("select count(a) from Attestation a where a.evidence.id = ?1", Long.class)
                        .setParameter(1, evidenceId).getSingleResult());
        assertThat(attestations).as("detached from the retired identifier").isZero();
    }

    private UUID setupDocumentEvidence(UUID userId, UUID identifierId, String fileName, String content) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var identifier = identifierRepository.findById(identifierId);

            var newDoc = new NewDocument(DocumentTypes.REGISTRY_EXTRACT, "application/pdf", fileName, null);
            var doc = documentService.store(new CallerContext(userId, Set.of()), newDoc,
                    new ByteArrayInputStream(content.getBytes()));

            var evidence = new Evidence();
            evidence.type = DocumentEvidenceTypes.EVIDENCE_TYPE;
            evidence.validationStatus = Evidence.Status.Pending;
            evidence.source = Evidence.Source.ByParticipant;
            evidence.createdBy = userId;
            identifier.addEvidence(evidence, Set.of(AttestationType.SIGNATORY));
            evidenceRepository.persist(evidence);

            var docEvidence = new DocumentEvidence();
            docEvidence.evidence = evidence;
            docEvidence.documentId = doc.id();
            docEvidence.createdBy = userId;
            docEvidenceRepository.persist(docEvidence);

            return evidence.id;
        });
    }

    /// Identifier freeze: changing the identifier on a SentBack request is refused (Created/InProgress-only), even
    /// though a non-identifier edit on that same SentBack request still passes
    /// ([#edit_ownerChangesRequestedRequest_isEditable]).
    @Test
    void edit_identifierOnSentBackRequest_isRefusedAsNotEditable() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("75845678", Status.SentBack, owner.sub());

        assertThatThrownBy(() -> editor.edit(requestId, owner, withIdentifier("88888877")))
                .isInstanceOf(OnboardingNotEditableException.class);

        var beforeUri = reload(requestId).legalEntityIdentifiersViaJoin().iterator().next().identifierUri;
        assertThat(beforeUri).isEqualTo(new IdentifierUri(SCHEME_0106, "75845678"));
    }

    /// Duplicate open requests are allowed, at intake and on edit alike: editing a Created request's identifier to one
    /// another open request holds is accepted, and admission settles the rivalry later.
    @Test
    void edit_identifierHeldByOtherOpenRequest_isAccepted() {
        var otherOwner = new Actor(UUID.randomUUID());
        seed("76045678", Status.NeedsReview, otherOwner.sub());

        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("76145678", Status.Created, owner.sub());

        editor.edit(requestId, owner, withIdentifier("76045678"));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin()).singleElement()
                .extracting(identifier -> identifier.identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "76045678"));
    }

    /// Duplicate open requests are allowed, so a request that intake placed on an identifier another open request holds
    /// can leave that identifier and come back to it.
    @Test
    void edit_identifierBackToOneAnotherOpenRequestHolds_isAccepted() {
        seed("79145678", Status.InProgress, UUID.randomUUID());

        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("79145678", Status.InProgress, owner.sub());

        editor.edit(requestId, owner, withIdentifier("79245678"));
        editor.edit(requestId, owner, withIdentifier("79145678"));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin()).singleElement()
                .extracting(identifier -> identifier.identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "79145678"));
    }

    /// An identifier edit to one a participant already holds is refused with intake's held-identifier error, whatever
    /// the holder's status, and the request keeps its own identifier.
    @Test
    void edit_createdRequestIdentifierHeldByActiveParticipant_isRefusedAndIdentifiersUnchanged() {
        assertHeldIdentifierRefused("76345678", Status.Created, Participant.Status.Active);
    }

    @Test
    void edit_inProgressRequestIdentifierHeldBySuspendedParticipant_isRefusedAndIdentifiersUnchanged() {
        assertHeldIdentifierRefused("76445678", Status.InProgress, Participant.Status.Suspended);
    }

    private void assertHeldIdentifierRefused(String ownKvk, Status status, Participant.Status holderStatus) {
        var holderId = fixtures.persistBareParticipant(holderStatus);
        var heldUri = fixtures
                .reloadIdentifier(fixtures.persistLegalEntityIdentifierDirectly(holderId, null)).identifierUri;
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed(ownKvk, status, owner.sub());
        var req = new EditOnboardingReq("Probe Co B.V.", "Owen Owner", null, null, null, null, null, "NL", null,
                List.of(heldUri), null, null, null);

        assertThatThrownBy(() -> editor.edit(requestId, owner, req))
                .isInstanceOf(ActiveParticipantExistsException.class)
                .hasMessage(ActiveParticipantExistsException.messageFor(SchemeDisplay.defaults().label(heldUri)));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin()).extracting(i -> i.identifierUri)
                .containsExactly(new IdentifierUri(SCHEME_0106, ownKvk));
    }

    /// The wizard re-sends the request's identifiers unchanged on every save. An identifier a participant came to hold
    /// after intake must not block an edit of the other fields: the edit lands and the identifier stays.
    @Test
    void edit_unchangedIdentifierLaterHeldByParticipant_isNotRefused() {
        var heldUri = participantHeldUri();
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed(heldUri.value(), Status.InProgress, owner.sub());

        var streetFix = new EditOnboardingReq("Probe Co B.V.", "Owen Owner", "Havenstraat", "12", null, "3011XX",
                "Rotterdam", "NL", null, List.of(heldUri), null, null, null);

        editor.edit(requestId, owner, streetFix);

        var stored = reload(requestId);
        assertThat(stored.street).isEqualTo("Havenstraat");
        assertThat(stored.legalEntityIdentifiersViaJoin()).extracting(i -> i.identifierUri).containsExactly(heldUri);
    }

    /// When the target identifier is held by a participant AND by another open request, the edit is refused for the
    /// participant, as intake does (TC-386).
    @Test
    void edit_identifierHeldByParticipantAndOtherOpenRequest_isRefusedAsActiveParticipant() {
        var heldUri = participantHeldUri();
        seed(heldUri.value(), Status.NeedsReview, UUID.randomUUID());
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("76545678", Status.Created, owner.sub());

        assertThatThrownBy(() -> editor.edit(requestId, owner, withIdentifier(heldUri.value())))
                .isInstanceOf(ActiveParticipantExistsException.class);
        assertThat(reload(requestId).legalEntityIdentifiersViaJoin()).extracting(i -> i.identifierUri)
                .containsExactly(new IdentifierUri(SCHEME_0106, "76545678"));
    }

    /// A mixed edit, the request's own identifier plus a new one a participant holds, is still an identifier change:
    /// the new identifier is refused, and the request keeps its own.
    @Test
    void edit_ownIdentifierPlusNewParticipantHeldOne_isRefusedAsActiveParticipant() {
        var heldUri = participantHeldUri();
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("76945678", Status.Created, owner.sub());
        var ownUri = new IdentifierUri(SCHEME_0106, "76945678");
        var mixed = new EditOnboardingReq("Probe Co B.V.", "Owen Owner", null, null, null, null, null, "NL", null,
                List.of(ownUri, heldUri), null, null, null);

        assertThatThrownBy(() -> editor.edit(requestId, owner, mixed))
                .isInstanceOf(ActiveParticipantExistsException.class)
                .hasMessage(ActiveParticipantExistsException.messageFor(SchemeDisplay.defaults().label(heldUri)));
        assertThat(reload(requestId).legalEntityIdentifiersViaJoin()).extracting(i -> i.identifierUri)
                .containsExactly(ownUri);
    }

    /// An edit naming only the identifier the request already carries changes nothing, so the identifier is not
    /// re-minted: the same row stays, and with it the evidence it carries.
    @Test
    void edit_unchangedIdentifier_keepsTheSameIdentifierRow() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("78045678", Status.InProgress, owner.sub());
        var before = reload(requestId).legalEntityIdentifiersViaJoin().iterator().next().id;

        editor.edit(requestId, owner, withIdentifier("78045678"));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin()).extracting(i -> i.id).containsExactly(before);
    }

    /// The identifier freeze refuses a change on a SentBack request, not an edit that re-sends the identifier unchanged
    /// alongside a scalar fix: that edit lands.
    @Test
    void edit_sentBackRequestWithUnchangedIdentifier_appliesTheScalarEdit() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("78145678", Status.SentBack, owner.sub());
        var streetFix = new EditOnboardingReq("Probe Co B.V.", "Owen Owner", "Havenstraat", "12", null, "3011XX",
                "Rotterdam", "NL", null, List.of(new IdentifierUri(SCHEME_0106, "78145678")), null, null, null);

        editor.edit(requestId, owner, streetFix);

        var stored = reload(requestId);
        assertThat(stored.street).isEqualTo("Havenstraat");
        assertThat(stored.status()).isEqualTo(Status.SentBack);
    }

    private IdentifierUri participantHeldUri() {
        var holderId = fixtures.persistBareParticipant(Participant.Status.Active);
        return fixtures.reloadIdentifier(fixtures.persistLegalEntityIdentifierDirectly(holderId, null)).identifierUri;
    }

    /// Editing a request back to its OWN existing identifier does not collide with itself.
    @Test
    void edit_identifierToOwnCurrentValue_doesNotCollide() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("76245678", Status.Created, owner.sub());

        editor.edit(requestId, owner, withIdentifier("76245678"));

        assertThat(reload(requestId).legalEntityIdentifiersViaJoin().iterator().next().identifierUri)
                .isEqualTo(new IdentifierUri(SCHEME_0106, "76245678"));
    }

    @Test
    void edit_ownerSignsTermsAndConditions_persistsAttributeAndEvidence() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("74845678", Status.InProgress, owner.sub());

        var editWithSignature = new EditOnboardingReq("Acme Logistics B.V.", "Alice Owner", "Kade", "5", null, "1011AB",
                "Amsterdam", "NL", true, null, null, null, null);

        editor.edit(requestId, owner, editWithSignature);

        var stored = reload(requestId);
        var signed = stored.termsAndConditionsSigned();
        assertThat(signed).isNotNull();
        // COMP-164 reworked the model: signing records Pending signature evidence on the Pending attribute; only an
        // admin approving that evidence verifies the attribute — signing alone never does.
        assertThat(signed.validationStatus).isEqualTo(AttributeWithEvidence.Status.Pending);
        assertThat(signed.getEvidences()).hasSize(1);
        assertThat(signed.getEvidences().get(0).termsAndConditionsSignature).isNotNull();
    }

    /// `updatedAt` is the version the participant portal's unsaved-answers mirror trusts: an edit that changes only the
    /// identifier writes child rows alone, and must still move it.
    @Test
    void edit_identifierOnly_movesUpdatedAt() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("77345678", Status.InProgress, owner.sub());
        editor.edit(requestId, owner, withIdentifier("77345678")); // settles the scalars the next edit repeats
        var before = reload(requestId).updatedAt;

        editor.edit(requestId, owner, withIdentifier("77445678"));

        assertThat(reload(requestId).updatedAt).isNotNull().isAfter(before);
    }

    /// The other half of [#edit_identifierOnly_movesUpdatedAt]: the wizard saves on every route leave, so an edit that
    /// changes nothing must not make a new version, or a draft on another device would be discarded for nothing.
    @Test
    void edit_changingNothing_keepsUpdatedAt() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("77645678", Status.InProgress, owner.sub());
        editor.edit(requestId, owner, edit());
        var before = reload(requestId).updatedAt;

        editor.edit(requestId, owner, edit());

        assertThat(reload(requestId).updatedAt).isEqualTo(before);
    }

    /// As [#edit_identifierOnly_movesUpdatedAt], for a terms signature: it writes a decision attribute and evidence,
    /// never the request row itself.
    @Test
    void edit_termsSignatureOnly_movesUpdatedAt() {
        var owner = new Actor(UUID.randomUUID());
        var requestId = seed("77545678", Status.InProgress, owner.sub());
        editor.edit(requestId, owner, edit());
        var before = reload(requestId).updatedAt;
        var signing = new EditOnboardingReq("Acme Logistics International B.V.", "Alice Corrected", "Havenstraat", "12",
                null, "3011XX", "Rotterdam", "NL", true, null, null, null, null);

        editor.edit(requestId, owner, signing);

        var after = reload(requestId);
        assertThat(after.termsAndConditionsSigned()).isNotNull();
        assertThat(after.updatedAt).isNotNull().isAfter(before);
    }

    /// The narrow SPI resolves to the transition shell, and exposes only the single void `edit` method — no
    /// entity-returning method (loadEditableOwned/findOwned) crosses the SPI line.
    @Test
    void onboardingEditor_resolvesToTransitionShell_andExposesOnlyVoidEdit() {
        assertThat(editor).isInstanceOf(OnboardingTransitionsImpl.class);

        var methods = OnboardingEditor.class.getDeclaredMethods();
        assertThat(methods).hasSize(1);
        assertThat(methods[0].getName()).isEqualTo("edit");
        assertThat(methods[0].getReturnType()).isEqualTo(void.class);
    }

    private static EditOnboardingReq withIdentifier(String kvkNumber) {
        return new EditOnboardingReq("Probe Co B.V.", "Owen Owner", null, null, null, null, null, "NL", null,
                List.of(new IdentifierUri(SCHEME_0106, kvkNumber)), null, null, null);
    }

    private OnboardingRequest reload(UUID requestId) {
        return QuarkusTransaction.requiringNew().call(() -> {
            var request = repository.findById(requestId);
            if (request != null) {
                request.legalEntityIdentifiersViaJoin().size();
                var signed = request.termsAndConditionsSigned();
                if (signed != null) {
                    signed.getEvidences().size();
                }
            }
            return request;
        });
    }

    private UUID seed(String kvkNumber, Status target, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Probe Co B.V.";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.submittedAt = Instant.now();

        var identifier = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        request.addIdentifier(identifier);

        OnboardingLifecycleSeed.driveTo(request, target);
        QuarkusTransaction.requiringNew().run(() -> {
            request.legalEntityIdentifiersViaJoin().forEach(identifierRepository::persist);
            repository.persist(request);
        });
        return request.id;
    }
}
