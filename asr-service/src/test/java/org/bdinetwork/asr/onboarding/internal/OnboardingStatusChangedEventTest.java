package org.bdinetwork.asr.onboarding.internal;

import java.util.List;
import java.util.UUID;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.Rollup;
import org.bdinetwork.asr.onboarding.dto.CheckOverrideReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// How a decision act states the decisions it overrode (COMP-696): by deriving from an event that already carries its
/// own intent, rather than by spelling out every component and communicating "nothing to say" with a literal null in a
/// position the reader has to count out.
class OnboardingStatusChangedEventTest {

    private static final Actor ADMIN = new Actor(UUID.randomUUID());

    @Test
    void withOverriddenDecisions_namesTheDecisionsAndCarriesEveryOtherComponentOver() {
        var request = new OnboardingRequest();
        var overrides = List.of(new CheckOverrideReq("identifier.verified", "Confirmed by phone"));
        var base = new OnboardingStatusChangedEvent(request, Status.NeedsReview, Status.Approved, ADMIN,
                "The register agrees", overrides);
        var overridden = List.of(new AcceptedDecision("terms-and-conditions-accepted", Rollup.ATTENTION,
                List.of("terms.signed")));

        var derived = base.withOverriddenDecisions(overridden);

        assertThat(derived.overriddenDecisions()).isEqualTo(overridden);
        assertThat(derived.request()).isSameAs(request);
        assertThat(derived.from()).isEqualTo(Status.NeedsReview);
        assertThat(derived.to()).isEqualTo(Status.Approved);
        assertThat(derived.actor()).isEqualTo(ADMIN);
        assertThat(derived.note()).isEqualTo("The register agrees");
        assertThat(derived.appliedOverrides()).isEqualTo(overrides);
    }

    /// The two components the old nine-argument call sites passed as literal nulls. They are absent because a decision
    /// act creates no account and is not a marker verb — not because a caller counted the positions right.
    @Test
    void withOverriddenDecisions_leavesTheAccountSubAndTheMarkerAbsent() {
        var derived = new OnboardingStatusChangedEvent(new OnboardingRequest(), Status.NeedsReview, Status.Declined,
                ADMIN, "Not a transport operator").withOverriddenDecisions(List.of());

        assertThat(derived.newlyCreatedAccountSub()).isNull();
        assertThat(derived.marker()).isNull();
        assertThat(derived.appliedOverrides()).isEmpty();
        assertThat(derived.overriddenDecisions()).isEmpty();
    }

    /// A marker verb's event derives the same way and keeps its marker, so the derivation is not approve/reject-shaped.
    @Test
    void withOverriddenDecisions_keepsAMarkerVerbsMarker() {
        var derived = new OnboardingStatusChangedEvent(new OnboardingRequest(), Status.NeedsReview, ADMIN,
                "Chasing the deed", "flagged").withOverriddenDecisions(List.of());

        assertThat(derived.marker()).isEqualTo("flagged");
        assertThat(derived.from()).isEqualTo(Status.NeedsReview);
        assertThat(derived.to()).isEqualTo(Status.NeedsReview);
    }
}
