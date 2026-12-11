package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.AttributeWithEvidence.Status;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.audit.Action;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;

/// Proves the identifier half of CTN's promotion policy (TDR-CORE-0071): upon onboarding approval, pending primary and
/// machine-derived identifiers transition to `Verified` before admission runs, each audited, while an explicitly
/// rejected one among them refuses the approve and unvetted secondary identifiers stay as they are.
@QuarkusTest
@Tag("requires-database")
@TestSecurity(user = "admin", roles = Roles.ASSOCIATION_ADMIN)
class OnboardingApproveAutoVerifyIdentifiersIT {

    private static final SchemeUri SCHEME_NL = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri SCHEME_BE = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final SchemeUri SCHEME_VAT = new SchemeUri("urn:bdi:legal-id:vat");
    private static final SchemeUri SCHEME_LEI = new SchemeUri("urn:iso6523:0199");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor acceptingAdmin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    private List<OnboardingFixtures.AuditEntry> findAuditRecords(UUID entityKey) {
        return fixtures.auditRecordsFor("LegalEntityIdentifier", entityKey.toString());
    }

    @Test
    void approve_autoVerifiesPendingPrimaryIdentifier_andRecordsAuditRecord_be() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        var reloaded = fixtures.reloadIdentifier(identifierId);
        assertThat(reloaded.validationStatus).isEqualTo(Status.Verified);
        assertThat(reloaded.updatedBy).isEqualTo(acceptingAdmin.sub());

        var audits = findAuditRecords(identifierId);
        assertThat(audits).hasSize(1);
        var audit = audits.getFirst();
        assertThat(audit.action()).isEqualTo(Action.Modified);
        assertThat(audit.performedBy()).isEqualTo(acceptingAdmin.sub().toString());
        var payload = Objects.requireNonNull(audit.payload());
        assertThat(payload.path("field").asText()).isEqualTo("validationStatus");
        assertThat(payload.path("from").asText()).isEqualTo("Pending");
        assertThat(payload.path("to").asText()).isEqualTo("Verified");
    }

    @Test
    void approve_autoVerifiesPendingPrimaryIdentifier_andRecordsAuditRecord_nl() {
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("NL").identifier(SCHEME_NL, kvk, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var identifierId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        var reloaded = fixtures.reloadIdentifier(identifierId);
        assertThat(reloaded.validationStatus).isEqualTo(Status.Verified);
        assertThat(reloaded.updatedBy).isEqualTo(acceptingAdmin.sub());

        var audits = findAuditRecords(identifierId);
        assertThat(audits).hasSize(1);
        assertThat(audits.getFirst().action()).isEqualTo(Action.Modified);
        assertThat(audits.getFirst().performedBy()).isEqualTo(acceptingAdmin.sub().toString());
    }

    @Test
    void approve_autoVerifiesPendingDerivedIdentifierWithAutomaticEvidence() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var primaryId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        var derivedVat = fixtures.addIdentifier(request.id, SCHEME_VAT, "BE0" + kboNumber, Status.Pending);
        fixtures.attachAutomaticEvidence(derivedVat.id, "VatDerivation");

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reloadIdentifier(primaryId).validationStatus).isEqualTo(Status.Verified);
        var reloadedDerived = fixtures.reloadIdentifier(derivedVat.id);
        assertThat(reloadedDerived.validationStatus).isEqualTo(Status.Verified);
        assertThat(reloadedDerived.updatedBy).isEqualTo(acceptingAdmin.sub());

        var audits = findAuditRecords(derivedVat.id);
        assertThat(audits).hasSize(1);
        var audit = audits.getFirst();
        assertThat(audit.action()).isEqualTo(Action.Modified);
        assertThat(audit.performedBy()).isEqualTo(acceptingAdmin.sub().toString());
        var payload = Objects.requireNonNull(audit.payload());
        assertThat(payload.path("field").asText()).isEqualTo("validationStatus");
        assertThat(payload.path("from").asText()).isEqualTo("Pending");
        assertThat(payload.path("to").asText()).isEqualTo("Verified");
    }

    /// Soft-deleted evidence no longer shows a machine derived the value, so approval leaves the identifier as unvetted
    /// as one that never had a derivation.
    @Test
    void approve_leavesDerivedIdentifierWhoseDerivationEvidenceIsSoftDeletedPending() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);

        var derivedVat = fixtures.addIdentifier(request.id, SCHEME_VAT, "BE0" + kboNumber, Status.Pending);
        fixtures.softDeleteEvidence(fixtures.attachAutomaticEvidence(derivedVat.id, "VatDerivation"));

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reloadIdentifier(derivedVat.id).validationStatus).isEqualTo(Status.Pending);
        assertThat(findAuditRecords(derivedVat.id)).isEmpty();
    }

    @Test
    void approve_overAnExplicitlyRejectedDerivedIdentifier_isRefused_andMovesNothing() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var primaryId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        var rejectedDerived = fixtures.addIdentifier(request.id, SCHEME_VAT, "BE0" + kboNumber, Status.Rejected);
        fixtures.attachAutomaticEvidence(rejectedDerived.id, "VatDerivation");

        assertThatThrownBy(
                () -> transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOf(ApprovalBlockedException.class);

        assertThat(fixtures.reloadIdentifier(rejectedDerived.id).validationStatus).isEqualTo(Status.Rejected);
        assertThat(fixtures.reloadIdentifier(primaryId).validationStatus).isEqualTo(Status.Pending);
        assertThat(findAuditRecords(rejectedDerived.id)).isEmpty();
        assertThat(findAuditRecords(primaryId)).isEmpty();
    }

    @Test
    void approve_leavesARejectedSecondaryIdentifierRejected_andStillApproves() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var rejectedSecondary = fixtures.addIdentifier(request.id, SCHEME_LEI, "969500Q2K430W8000001", Status.Rejected);

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reloadIdentifier(rejectedSecondary.id).validationStatus).isEqualTo(Status.Rejected);
        assertThat(findAuditRecords(rejectedSecondary.id)).isEmpty();
        assertThat(fixtures.reload(request.id).status()).isEqualTo(OnboardingRequest.Status.Approved);
    }

    @Test
    void approve_leavesUnvettedSecondaryIdentifierWithoutAutomaticEvidenceInPending() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);

        var secondaryLei = fixtures.addIdentifier(request.id, SCHEME_LEI, "969500Q2K430W8000000", Status.Pending);
        // Note: No automatic evidence attached to secondaryLei.

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        var reloadedSecondary = fixtures.reloadIdentifier(secondaryLei.id);
        assertThat(reloadedSecondary.validationStatus).isEqualTo(Status.Pending);

        var audits = findAuditRecords(secondaryLei.id);
        assertThat(audits).isEmpty();
    }

    /// A check confirms a secondary intake identifier without deriving it: its Automatic evidence attests the VAT
    /// number active, so approval leaves it Pending while the primary and a minted identifier become Verified.
    @Test
    void approve_leavesCheckedSecondaryIntakeIdentifierPending_whileVerifyingPrimaryAndMintedIdentifiers() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);
        var primaryId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        var checkedVat = fixtures.addIdentifier(request.id, SCHEME_VAT, "BE" + kboNumber, Status.Pending);
        fixtures.attachAutomaticEvidence(checkedVat.id, EvidenceTypes.VAT_VALIDATION, AttestationType.ACTIVE);
        var mintedEuid = fixtures.addIdentifier(request.id, SCHEME_EUID, "BEKBOBCE." + kboNumber, Status.Pending);
        fixtures.attachAutomaticEvidence(mintedEuid.id, "EuidDerivation", AttestationType.DERIVED);

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reloadIdentifier(primaryId).validationStatus).isEqualTo(Status.Verified);
        assertThat(fixtures.reloadIdentifier(mintedEuid.id).validationStatus).isEqualTo(Status.Verified);
        assertThat(fixtures.reloadIdentifier(checkedVat.id).validationStatus).isEqualTo(Status.Pending);
        assertThat(findAuditRecords(checkedVat.id)).isEmpty();
    }

    @Test
    void approve_leavesAlreadyVerifiedIdentifierUntouchedWithoutDuplicateAudit() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Verified)
                .in(OnboardingRequest.Status.NeedsReview);
        var primaryId = request.legalEntityIdentifiersViaJoin().iterator().next().id;

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(fixtures.reloadIdentifier(primaryId).validationStatus).isEqualTo(Status.Verified);
        var audits = findAuditRecords(primaryId);
        assertThat(audits).isEmpty();
    }

    @Test
    void approve_provisionsVerifiedPrimaryAndDerivedIdentifiersToAdmittedParticipant() {
        var kboNumber = "0" + OnboardingFixtures.uniqueKvkNumber();
        var request = fixtures.aRequest().country("BE").identifier(SCHEME_BE, kboNumber, Status.Pending)
                .in(OnboardingRequest.Status.NeedsReview);

        var derivedEuid = fixtures.addIdentifier(request.id, SCHEME_EUID, "EUID-BE-" + kboNumber, Status.Pending);
        fixtures.attachAutomaticEvidence(derivedEuid.id, "EuidDerivation");

        transitions.approve(request.id, acceptingAdmin, OnboardingFixtures.APPROVE_WITH_REASON);

        var participants = fixtures.allParticipants();
        assertThat(participants).hasSize(1);
        var participant = participants.getFirst();

        var participantIdentifiers = fixtures.withParticipant(participant.id, p -> List.copyOf(p.identifiersViaJoin()));
        assertThat(participantIdentifiers).hasSize(2);
        assertThat(participantIdentifiers)
                .allSatisfy(identifier -> assertThat(identifier.validationStatus).isEqualTo(Status.Verified));
    }
}
