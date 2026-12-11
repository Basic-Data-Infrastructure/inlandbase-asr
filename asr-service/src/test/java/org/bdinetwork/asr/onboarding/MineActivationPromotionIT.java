package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.CancellationReason;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.tuple;

import io.quarkus.test.junit.QuarkusTest;

/// Pins the COMP-410 promotion seam: `GET /v1/onboarding-requests/mine` — served here through
/// [OnboardingReads#listOwnedBy], the seam the resource calls — is the sole trigger that promotes a `Created` request to
/// `InProgress`, on the applicant's first authenticated read.
@QuarkusTest
@Tag("requires-database")
class MineActivationPromotionIT {

    @Inject
    OnboardingIntake intake;

    @Inject
    FakeApplicantAccountProvisioner provisioner;

    @Inject
    OnboardingReads reads;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingTransitions transitions;

    @Test
    void firstMineRead_promotesOwnCreatedRequestToInProgress() {
        var owner = UUID.randomUUID();
        var requestId = fixtures.aRequest().ownedBy(owner).in(Status.Created).id;

        reads.listOwnedBy(owner);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.InProgress);
    }

    /// Repeat reads are a no-op: an already-`InProgress` request is not re-transitioned (and does not throw), and the
    /// second read's response body is unaffected by the first read's promotion — both reads answer the same view.
    @Test
    void repeatedMineReads_areIdempotentAndLeaveTheResponseUnaffected() {
        var owner = UUID.randomUUID();
        var requestId = fixtures.aRequest().ownedBy(owner).in(Status.Created).id;

        var first = reads.listOwnedBy(owner);
        var second = reads.listOwnedBy(owner);

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.InProgress);
        assertThat(first).hasSize(1);
        assertThat(second).hasSize(1);
        assertThat(first.get(0).status()).isEqualTo(second.get(0).status());
        assertThat(first.get(0).status()).isEqualTo(Status.InProgress);
    }

    /// The negative space of the promotion seam: a request whose applicant never calls `/mine` (never authenticates)
    /// stays `Created` indefinitely — no other trigger promotes it.
    @Test
    void requestWhoseOwnerNeverReadsMine_staysCreatedIndefinitely() {
        var owner = UUID.randomUUID();
        var requestId = fixtures.aRequest().ownedBy(owner).in(Status.Created).id;

        // A different requestor's own /mine read must not touch this owner's request.
        reads.listOwnedBy(UUID.randomUUID());

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.Created);
    }

    /// A request awaiting its owner's confirmation is not promoted by a read: only an ordinary `Created` request is, in
    /// the same listing.
    @Test
    void mineRead_leavesAwaitingRequestCreatedWhilePromotingTheOrdinaryOne() {
        var owner = UUID.randomUUID();
        var awaitingId = fixtures.aRequest().ownedBy(owner).awaitingHolderConfirmation().in(Status.Created).id;
        var ordinaryId = fixtures.aRequest().ownedBy(owner).in(Status.Created).id;

        var listed = reads.listOwnedBy(owner);

        assertThat(fixtures.reload(awaitingId).status()).isEqualTo(Status.Created);
        assertThat(fixtures.reload(ordinaryId).status()).isEqualTo(Status.InProgress);
        assertThat(listed).extracting(r -> r.id(), r -> r.awaitingHolderConfirmation())
                .contains(tuple(awaitingId, true),
                        tuple(ordinaryId, false));
    }

    /// A declined request is Cancelled, and the owner's list still shows it.
    @Test
    void mineRead_stillReturnsARequestTheOwnerDeclined() {
        var owner = UUID.randomUUID();
        var requestId = fixtures.aRequest().ownedBy(owner).awaitingHolderConfirmation().in(Status.Created).id;
        transitions.declineHolder(requestId, new Actor(owner));

        var listed = reads.listOwnedBy(owner);

        assertThat(listed).extracting(r -> r.id(), r -> r.status())
                .containsExactly(tuple(requestId, Status.Cancelled));
    }

    /// A bulk-imported row against a claimed account stays `Created` and awaiting across the holder's `/mine` read; the
    /// holder's answer then moves it on through the owner transitions.
    @Test
    void importedClaimedRow_staysAwaitingOnMineRead_andHolderCanConfirm() {
        var holder = importClaimedRow("mine-claimed-confirm@import.example");

        var listed = reads.listOwnedBy(holder.sub());

        assertThat(listed).extracting(r -> r.id(), r -> r.status(), r -> r.awaitingHolderConfirmation())
                .containsExactly(tuple(holder.requestId(), Status.Created, true));

        transitions.confirmHolder(holder.requestId(), new Actor(holder.sub()));

        assertThat(fixtures.reload(holder.requestId()).status()).isEqualTo(Status.InProgress);
    }

    /// The holder declining a bulk-imported row closes it with the holder-declined reason, not an applicant withdrawal.
    @Test
    void importedClaimedRow_holderDeclines_cancelsWithHolderDeclinedReason() {
        var holder = importClaimedRow("mine-claimed-decline@import.example");

        transitions.declineHolder(holder.requestId(), new Actor(holder.sub()));

        var reloaded = fixtures.reload(holder.requestId());
        assertThat(reloaded.status()).isEqualTo(Status.Cancelled);
        assertThat(reloaded.cancellationReason).isEqualTo(CancellationReason.HolderDeclined);
    }

    /// A bulk-imported row whose account the import minted is promoted on the invited applicant's first read.
    @Test
    void importedUnclaimedRow_isPromotedOnFirstMineRead() {
        var response = intake.importAll(
                List.of(new IntakeRow(2, OnboardingFixtures.bulkImportRequest(), "mine-minted@import.example")),
                UUID.randomUUID()).getFirst();

        reads.listOwnedBy(Objects.requireNonNull(fixtures.reload(response.id()).applicantUserId));

        assertThat(fixtures.reload(response.id()).status()).isEqualTo(Status.InProgress);
    }

    /// A bulk-imported row whose account already existed but was never claimed is promoted on the holder's first read.
    @Test
    void importedReusedUnclaimedRow_isPromotedOnFirstMineRead() {
        var email = "mine-reused@import.example";
        var sub = provisioner.seedPasswordlessAccount(email);
        var response = intake
                .importAll(List.of(new IntakeRow(2, OnboardingFixtures.bulkImportRequest(), email)), UUID.randomUUID())
                .getFirst();

        reads.listOwnedBy(sub);

        assertThat(fixtures.reload(response.id()).status()).isEqualTo(Status.InProgress);
    }

    private ImportedRequest importClaimedRow(String email) {
        var sub = provisioner.seedExistingAccount(email);
        var response = intake
                .importAll(List.of(new IntakeRow(2, OnboardingFixtures.bulkImportRequest(), email)), UUID.randomUUID())
                .getFirst();
        return new ImportedRequest(response.id(), sub);
    }

    private record ImportedRequest(UUID requestId, UUID sub) {
    }
}
