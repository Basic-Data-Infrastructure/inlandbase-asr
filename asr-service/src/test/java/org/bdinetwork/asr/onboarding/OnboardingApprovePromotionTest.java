package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeLifecycleAction;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.dto.ApproveOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.CheckOverrideReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.bdinetwork.asr.onboarding.exceptions.OnboardingNotEditableException;
import org.bdinetwork.asr.participant.ParticipantAdmission;
import org.bdinetwork.asr.participant.entity.Participant;
import org.bdinetwork.asr.participant.exceptions.IdentifierAlreadyHeldException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;

/// Approving an onboarding request admits its applicant as a Participant (COMP-379). Driven through the lifecycle seam
/// [OnboardingTransitions], as [OnboardingTransitionsApprovalTest] does, because that is the only production caller of
/// the admission verb.
///
/// The hole this closes: before promotion existed no Participant was ever created, so `identifier.available` stayed
/// SATISFIED and a second request naming the same business register identifier could be approved as well.
@QuarkusTest
@Tag("requires-database")
class OnboardingApprovePromotionTest {

    private static final String TERMS_ACCEPTED = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment enrichment;

    @Inject
    ParticipantAdmission admission;

    /// The attribute-lifecycle seam, asserted here because an admission is what closes it.
    @Inject
    AttributeTransitions attributes;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    private final UUID applicant = UUID.randomUUID();

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void approve_underReviewRequest_createsOneActiveParticipantOwnedByTheApplicant() {
        var requestId = seedApprovable().id;

        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.allParticipants()).singleElement().satisfies(participant -> {
            assertThat(participant.id).isEqualTo(summary.participantId());
            assertThat(participant.status).isEqualTo(Participant.Status.Active);
            assertThat(participant.ownerUserId).isEqualTo(applicant);
            assertThat(participant.keycloakOrganizationId)
                    .as("the participant's own Keycloak organization is minted by the same verb (COMP-388)")
                    .isNotNull();
        });
    }

    @Test
    void approve_underReviewRequest_createsOneLegalEntityCarryingTheRegisteredNameAndAddress() {
        var requestId = seedApprovable().id;

        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.legalEntitySnapshotsOf(summary.participantId())).singleElement().satisfies(legalEntity -> {
            assertThat(legalEntity.participantId()).isEqualTo(summary.participantId());
            assertThat(legalEntity.primaryLegalName()).isEqualTo("Promotable Probe B.V.");
            assertThat(legalEntity.street()).isEqualTo("Kade");
            assertThat(legalEntity.houseNumber()).isEqualTo("5");
            assertThat(legalEntity.postalCode()).isEqualTo("1011 AB");
            assertThat(legalEntity.city()).isEqualTo("Amsterdam");
            assertThat(legalEntity.countryCode()).isEqualTo("NL");
        });
    }

    /// The applicant gave no address country, so the legal entity falls back to the country the intake was
    /// stamped with.
    @Test
    void approve_requestWithOnlyAnIntakeCountry_givesTheLegalEntityThatCountry() {
        var requestId = seedApprovableWithAddressCountry(null).id;

        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.legalEntitySnapshotsOf(summary.participantId())).singleElement()
                .satisfies(legalEntity -> assertThat(legalEntity.countryCode()).isEqualTo("NL"));
    }

    /// The address says where the organisation is, so it beats the country whose provider handled the intake.
    @Test
    void approve_requestWithBothCountries_keepsTheAddressCountryOnTheLegalEntity() {
        var requestId = seedApprovableWithAddressCountry("BE").id;

        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.legalEntitySnapshotsOf(summary.participantId())).singleElement()
                .satisfies(legalEntity -> assertThat(legalEntity.countryCode()).isEqualTo("BE"));
    }

    /// Admission anchors the very same identifier row to the Participant and leaves the request's reference in place,
    /// so the approved request still reads as the request that was made rather than as an emptied husk.
    @Test
    void approve_underReviewRequest_anchorsTheIdentifierRowToTheParticipantAndLeavesItOnTheRequest() {
        var request = seedApprovable();
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        var identifierUri = request.legalEntityIdentifiersViaJoin().iterator().next().identifierUri;

        var summary = transitions.approve(request.id, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        var admitted = fixtures.reloadIdentifier(identifierId);
        assertThat(fixtures.participantIdFor(identifierId)).isEqualTo(summary.participantId());
        assertThat(fixtures.requestIdFor(identifierId)).as("the request keeps its identifier, it is not emptied")
                .isEqualTo(request.id);
        assertThat(admitted.validationStatus).as("the validation verdict is the row's own, so it needs no carrying")
                .isEqualTo(AttributeWithEvidence.Status.Verified);
        assertThat(fixtures.identifierRowCountFor(identifierUri)).as("one row, held by both, not copied").isEqualTo(1);
        assertThat(fixtures.reload(request.id).legalEntityIdentifiersViaJoin()).hasSize(1);
        assertThat(summary.identifiers()).containsExactly(identifierUri.uri());
    }

    @Test
    void approve_underReviewRequest_namesTheAdmittedParticipantOnTheRequest() {
        var requestId = seedApprovable().id;

        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        var approved = fixtures.reload(requestId);
        assertThat(approved.participant).isNotNull();
        assertThat(approved.participant.id).isEqualTo(summary.participantId());
    }

    /// The attribute rows an admission handed to a Participant are no longer the onboarding surface's to write. They
    /// stay reachable through the approved request (ADR-00031 §4), so the attribute-lifecycle verbs guard on the request
    /// being open — otherwise this admin verb would retract a live Participant's verified identifier.
    @Test
    void transitionIdentifier_onAnApprovedRequest_isRefused() {
        var request = seedApprovable();
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;
        transitions.approve(request.id, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThatThrownBy(
                () -> attributes.transitionIdentifier(request.id, identifierId, AttributeLifecycleAction.reject,
                        "Mismatch", admin))
                .isInstanceOf(OnboardingNotEditableException.class);
        assertThat(fixtures.reloadIdentifier(identifierId).validationStatus)
                .isEqualTo(AttributeWithEvidence.Status.Verified);
    }

    @Test
    void answeringTheTermsDecision_onAnApprovedRequest_isRefused() {
        var requestId = fixtures.aRequest().ownedBy(applicant).withSignedTermsAndConditions()
                .in(Status.NeedsReview).id;
        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThatThrownBy(
                () -> attributes.transitionDecision(requestId, TERMS_ACCEPTED, AttributeLifecycleAction.reject,
                        "Changed my mind", admin))
                .isInstanceOf(OnboardingNotEditableException.class);
    }

    /// The refusal above is real, not a no-op that quietly let the retraction through: the Participant's row — reached
    /// through its own join, with no `onboardingRequest` reference on the attribute to gate on anymore — is untouched by
    /// the refused attempt.
    @Test
    void answeringTheTermsDecision_onAnApprovedRequest_leavesTheParticipantsAttributeUntouched() {
        var requestId = fixtures.aRequest().ownedBy(applicant).withSignedTermsAndConditions()
                .in(Status.NeedsReview).id;
        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);
        var before = fixtures.participantSignedTermsSnapshot(summary.participantId());

        assertThatThrownBy(
                () -> attributes.transitionDecision(requestId, TERMS_ACCEPTED, AttributeLifecycleAction.reject,
                        "Changed my mind", admin))
                .isInstanceOf(OnboardingNotEditableException.class);

        assertThat(fixtures.participantHoldsSignedTerms(summary.participantId()))
                .as("still live — a terminal request cannot retract a live Participant's attribute").isTrue();
        assertThat(fixtures.participantSignedTermsSnapshot(summary.participantId())).isEqualTo(before);
    }

    @Test
    void enrichManually_onAnApprovedRequest_isRefused() {
        var requestId = seedApprovable().id;
        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThatThrownBy(() -> enrichment.enrichManually(requestId))
                .isInstanceOf(OnboardingNotEditableException.class);
    }

    /// Re-reading an approved request's checklist shows the identifier it was approved on as available: the holder is
    /// the participant this very request became, not a rival.
    @Test
    void evaluation_ofAnApprovedRequest_reportsIdentifierAvailableSatisfied() {
        var requestId = seedApprovable().id;

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(outcomeOfIdentifierAvailable(requestId)).isEqualTo(CheckOutcome.SATISFIED);
    }

    @Test
    void approve_requestWithSignedTermsAndConditions_holdsThemForBothTheParticipantAndTheRequest() {
        var requestId = fixtures.aRequest().ownedBy(applicant).withSignedTermsAndConditions()
                .in(Status.NeedsReview).id;

        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.participantHoldsSignedTerms(summary.participantId())).isTrue();
        assertThat(fixtures.requestHoldsSignedTerms(requestId)).as("the signature stays evidence of what was signed")
                .isTrue();
    }

    /// Admission joins the Participant to the very same signed-Terms-and-Conditions row the request already held,
    /// rather than copying it: same id, same evidence, reached through each aggregate's own join entity. Pinned by id
    /// rather than by count, since two equal-looking rows would still pass a count-only assertion. The validation status
    /// is the one field admission changes, and it changes on that shared row: approval verifies a pending signature
    /// (TDR-CORE-0071), so the request and the participant read the same Verified row.
    @Test
    void approve_requestWithSignedTermsAndConditions_theParticipantHoldsTheExactSamePreAdmissionRow() {
        var requestId = fixtures.aRequest().ownedBy(applicant).withSignedTermsAndConditions()
                .in(Status.NeedsReview).id;
        var beforeAdmission = fixtures.requestSignedTermsSnapshot(requestId);

        var summary = transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        var afterAdmission = fixtures.participantSignedTermsSnapshot(summary.participantId());
        assertThat(afterAdmission.id()).isEqualTo(beforeAdmission.id());
        assertThat(afterAdmission.evidenceIds()).isEqualTo(beforeAdmission.evidenceIds());
        assertThat(afterAdmission.validationStatus()).isEqualTo(AttributeWithEvidence.Status.Verified);
        assertThat(afterAdmission).isEqualTo(fixtures.requestSignedTermsSnapshot(requestId));
    }

    /// `terms.signed` sits at `submitObs=BLOCKS`, so an unsigned request can never reach `NeedsReview` through the real
    /// submit gate — this replaces the older probe that approved one and asserted the Participant carried no signature.
    /// With no override in the approve body, the same requirement's `acceptObs=BLOCKS` refuses approve too:
    /// `OnboardingApproveTermsOverrideIT` covers the override that *does* clear it, for a request an admin reaches by
    /// another route than submit.
    @Test
    void approve_requestWithoutSignedTermsAndConditions_isRefused() {
        var requestId = fixtures.aRequest().legalName("Promotable Probe B.V.").ownedBy(applicant)
                .address("Kade 5", "1011 AB", "Amsterdam", "NL")
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), AttributeWithEvidence.Status.Verified)
                .withoutSignedTermsAndConditions().in(Status.NeedsReview).id;

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOf(ApprovalBlockedException.class);
    }

    /// The hole closed: with the identifier now held by an Active Participant, a rival request naming it reports
    /// `identifier.available` FAILED, and approve is refused even when the admin explicitly overrides that check —
    /// `acceptObs=BLOCKS_TECHNICAL` is the one severity an override cannot clear.
    @Test
    void approve_secondRequestNamingAnAdmittedIdentifier_isBlockedAndNotOverridable() {
        var kvkNumber = OnboardingFixtures.uniqueKvkNumber();
        transitions.approve(seedApprovable(kvkNumber).id, admin, OnboardingFixtures.APPROVE_WITH_REASON);
        // Seeded after the admission, so it is a fresh applicant meeting a taken identifier rather than a rival the
        // approve swept.
        var rival = fixtures.aRequest().identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified)
                .in(Status.NeedsReview).id;

        assertThat(outcomeOfIdentifierAvailable(rival)).isEqualTo(CheckOutcome.FAILED);
        var insistent = new ApproveOnboardingReq("admin insists",
                List.of(new CheckOverrideReq("identifier.available", "verified by phone")));
        assertThatThrownBy(() -> transitions.approve(rival, admin, insistent))
                .isInstanceOf(ApprovalBlockedException.class);
    }

    /// Admission refuses a request whose identifier a Participant already holds, rather than handing back that
    /// Participant: the applicant would otherwise be approved into an organization that is not theirs.
    ///
    /// @apiNote Asserted against the admission seam rather than through `approve`, unlike every other case here: the
    ///          from-state guard makes a second approve of the same request impossible, and any *other* request naming
    ///          an admitted identifier is refused by the hard `identifier.available` block above — so no path through
    ///          the lifecycle seam reaches the refusal.
    @Test
    void admit_identifierAlreadyHeldByAParticipant_refusesAndCreatesNoSecondParticipant() {
        var kvkNumber = OnboardingFixtures.uniqueKvkNumber();
        transitions.approve(seedApprovable(kvkNumber).id, admin, OnboardingFixtures.APPROVE_WITH_REASON);
        var rerun = fixtures.aRequest().identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified)
                .in(Status.Created).id;

        assertThatThrownBy(() -> fixtures.withRequest(rerun, request -> admission.admit(request, admin)))
                .isInstanceOf(IdentifierAlreadyHeldException.class).hasMessageContaining(kvkNumber);
        assertThat(fixtures.allParticipants()).hasSize(1);
    }

    /// A Suspended holder blocks admission the same way an Active one does, and the refusal names the identifier as a
    /// person reads it, not as a urn and not by request id.
    @Test
    void admit_identifierHeldBySuspendedParticipant_refusesNamingTheKvkNumber() {
        var kvkNumber = OnboardingFixtures.uniqueKvkNumber();
        fixtures.persistSuspendedParticipantHoldingKvkNumber(kvkNumber);
        var request = fixtures.aRequest().identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified)
                .in(Status.Created).id;

        assertThatThrownBy(() -> fixtures.withRequest(request, r -> admission.admit(r, admin)))
                .isInstanceOf(IdentifierAlreadyHeldException.class)
                .hasMessage("KvK " + kvkNumber + " is already held by a participant");
    }

    /// The check is wired through the production holder query: a Suspended holder makes `identifier.available` FAILED.
    @Test
    void identifierAvailable_identifierHeldBySuspendedParticipant_failed() {
        var kvkNumber = OnboardingFixtures.uniqueKvkNumber();
        fixtures.persistSuspendedParticipantHoldingKvkNumber(kvkNumber);
        var request = fixtures.aRequest().identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified)
                .in(Status.NeedsReview).id;

        assertThat(outcomeOfIdentifierAvailable(request)).isEqualTo(CheckOutcome.FAILED);
    }

    private CheckOutcome outcomeOfIdentifierAvailable(UUID requestId) {
        return fixtures.withRequest(requestId, request -> enrichment.evaluate(request).checks().stream()
                .filter(check -> check.checkId().equals("identifier.available")).findFirst().orElseThrow().outcome());
    }

    private OnboardingRequest seedApprovable() {
        return seedApprovable(OnboardingFixtures.uniqueKvkNumber());
    }

    /// An NL request the NL evaluator clears above ADVISORY: a full registered address plus one verified
    /// KvK identifier.
    private OnboardingRequest seedApprovable(String kvkNumber) {
        return seedApprovable(kvkNumber, "NL");
    }

    /// [#seedApprovable()] with the address country chosen; the intake country is set to `NL` explicitly.
    private OnboardingRequest seedApprovableWithAddressCountry(@Nullable String addressCountry) {
        return seedApprovable(OnboardingFixtures.uniqueKvkNumber(), addressCountry);
    }

    private OnboardingRequest seedApprovable(String kvkNumber, @Nullable String addressCountry) {
        return fixtures.aRequest().legalName("Promotable Probe B.V.").ownedBy(applicant)
                .address("Kade 5", "1011 AB", "Amsterdam", addressCountry).country("NL")
                .identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified).in(Status.NeedsReview);
    }
}
