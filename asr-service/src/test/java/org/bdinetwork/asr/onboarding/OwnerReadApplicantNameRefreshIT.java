package org.bdinetwork.asr.onboarding;

import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Pins that the owner's read of their own unsubmitted request swaps an email-guessed `applicantName` for the account's
/// full name and persists it, on `/mine` ([OnboardingReads#listOwnedBy]) and on the owner-scoped by-id read
/// ([OnboardingReads#findReadable]).
@QuarkusTest
@Tag("requires-database")
class OwnerReadApplicantNameRefreshIT {

    @Inject
    OnboardingReads reads;

    @Inject
    FakeApplicantAccountProvisioner provisioner;

    @Inject
    OnboardingFixtures fixtures;

    @AfterEach
    void endOutage() {
        provisioner.setLookupOutage(false);
    }

    private static String uniqueEmail() {
        return "robin.retest." + UUID.randomUUID() + "@example.test";
    }

    private static String guessFor(String email) {
        return ApplicantNameGuess.guess(email).displayName().orElseThrow();
    }

    private UUID guessedRequest(String email, Status status, UUID owner) {
        return fixtures.aRequest().applicant(guessFor(email), email).ownedBy(owner).in(status).id;
    }

    @Test
    void mineRead_replacesGuessWithAccountNameAndPersistsIt() {
        var email = uniqueEmail();
        var owner = provisioner.seedNamedAccount(email, "Robin Retest");
        var id = guessedRequest(email, Status.Created, owner);

        var mine = reads.listOwnedBy(owner);

        assertThat(mine).singleElement().extracting(r -> r.applicantName()).isEqualTo("Robin Retest");
        assertThat(fixtures.reload(id).applicantName).isEqualTo("Robin Retest");
    }

    @Test
    void byIdOwnerRead_replacesGuessWhenItIsTheFirstRead() {
        var email = uniqueEmail();
        var owner = provisioner.seedNamedAccount(email, "Robin Retest");
        var id = guessedRequest(email, Status.InProgress, owner);

        var read = reads.findReadable(id, new OnboardingReads.Reader(new Actor(owner), false));

        assertThat(read.applicantName).isEqualTo("Robin Retest");
        assertThat(fixtures.reload(id).applicantName).isEqualTo("Robin Retest");
    }

    @Test
    void storedNameDifferingFromTheGuess_isLeftAlone() {
        var email = uniqueEmail();
        var owner = provisioner.seedNamedAccount(email, "Robin Retest");
        var id = fixtures.aRequest().applicant("Admin Entered", email).ownedBy(owner).in(Status.InProgress).id;

        reads.listOwnedBy(owner);

        assertThat(fixtures.reload(id).applicantName).isEqualTo("Admin Entered");
    }

    @Test
    void requestAtOrPastSubmission_keepsItsName() {
        for (var status : new Status[] { Status.NeedsReview, Status.SentBack, Status.Approved }) {
            var email = uniqueEmail();
            var owner = provisioner.seedNamedAccount(email, "Robin Retest");
            var id = guessedRequest(email, status, owner);

            reads.listOwnedBy(owner);

            assertThat(fixtures.reload(id).applicantName).as(status.name()).isEqualTo(guessFor(email));
        }
    }

    @Test
    void accountWithoutName_keepsGuessAndReadSucceeds() {
        var email = uniqueEmail();
        var owner = provisioner.seedNamedAccount(email, null);
        var id = guessedRequest(email, Status.InProgress, owner);

        assertThat(reads.listOwnedBy(owner)).hasSize(1);

        assertThat(fixtures.reload(id).applicantName).isEqualTo(guessFor(email));
    }

    @Test
    void failingLookup_doesNotFailTheReadAndKeepsTheName() {
        var email = uniqueEmail();
        var owner = provisioner.seedNamedAccount(email, "Robin Retest");
        var id = guessedRequest(email, Status.InProgress, owner);
        provisioner.setLookupOutage(true);

        assertThat(reads.listOwnedBy(owner)).hasSize(1);
        reads.findReadable(id, new OnboardingReads.Reader(new Actor(owner), false));

        assertThat(fixtures.reload(id).applicantName).isEqualTo(guessFor(email));
    }

    @Test
    void adminByIdRead_doesNotRefresh() {
        var email = uniqueEmail();
        var owner = provisioner.seedNamedAccount(email, "Robin Retest");
        var id = guessedRequest(email, Status.InProgress, owner);

        reads.findReadable(id, new OnboardingReads.Reader(new Actor(UUID.randomUUID()), true));

        assertThat(fixtures.reload(id).applicantName).isEqualTo(guessFor(email));
    }

    @Test
    void refreshedName_isNotRefreshedAgainWhenTheAccountIsRenamed() {
        var email = uniqueEmail();
        var owner = provisioner.seedNamedAccount(email, "Robin Retest");
        var id = guessedRequest(email, Status.InProgress, owner);
        reads.listOwnedBy(owner);
        provisioner.renameAccount(owner, "Renamed Later");

        reads.listOwnedBy(owner);
        reads.findReadable(id, new OnboardingReads.Reader(new Actor(owner), false));

        assertThat(fixtures.reload(id).applicantName).isEqualTo("Robin Retest");
    }
}
