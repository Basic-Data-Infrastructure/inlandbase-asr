package org.bdinetwork.asr.onboarding;

import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Pins that the optional website survives a database round-trip and reaches both response views.
@QuarkusTest
@Tag("requires-database")
class OnboardingWebsiteIT {

    @Inject
    OnboardingReads reads;

    @Inject
    OnboardingFixtures fixtures;

    /// The applicant's website survives a database round-trip.
    @Test
    void website_survivesADatabaseRoundTrip() {
        var requestId = fixtures.aRequest().website("https://example.org").in(Status.NeedsReview).id;

        var reloaded = fixtures.reload(requestId);

        assertThat(reloaded.website).isEqualTo("https://example.org");
    }

    /// A website is optional: an unsupplied one round-trips as null.
    @Test
    void unansweredWebsite_roundTripsAsNull() {
        var requestId = fixtures.aRequest().in(Status.NeedsReview).id;

        var reloaded = fixtures.reload(requestId);

        assertThat(reloaded.website).isNull();
    }

    /// The response view carries the website, null when the applicant never supplied one.
    @Test
    void responseView_carriesWebsite() {
        var owner = UUID.randomUUID();
        fixtures.aRequest().ownedBy(owner).website("https://example.org").in(Status.NeedsReview);

        var view = reads.listOwnedBy(owner);

        assertThat(view).hasSize(1);
        assertThat(view.get(0).website()).isEqualTo("https://example.org");
    }

    /// The association admin's own view (the queue [AdminOnboardingReqResp]) carries the website too.
    @Test
    void adminView_carriesWebsite() {
        var requestId = fixtures.aRequest().website("https://example.org").in(Status.NeedsReview).id;

        var match = reads.list().stream().filter(a -> a.id().equals(requestId)).findFirst().orElseThrow();

        assertThat(match.website()).isEqualTo("https://example.org");
    }

    /// The admin view's website is null for a request that supplied none.
    @Test
    void adminView_unansweredWebsite_isNull() {
        var requestId = fixtures.aRequest().in(Status.NeedsReview).id;

        var match = reads.list().stream().filter(a -> a.id().equals(requestId)).findFirst().orElseThrow();

        assertThat(match.website()).isNull();
    }
}
