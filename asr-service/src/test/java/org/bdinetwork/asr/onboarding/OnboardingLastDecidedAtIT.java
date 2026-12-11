package org.bdinetwork.asr.onboarding;

import java.time.Instant;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.onboarding.dto.OnboardingReqResp;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.participant.OrganizationAliasSchemesStub;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// `lastDecidedAt` is the time of the admin's latest decision, read back from committed rows: each decision sets it, an
/// undecided request has none, and a resubmit leaves the send-back time alone even though it rewrites `reviewedAt`.
@QuarkusTest
@Tag("requires-database")
class OnboardingLastDecidedAtIT {

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingFixtures fixtures;

    private final UUID applicant = UUID.randomUUID();

    private final Actor owner = new Actor(applicant);

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void beforeAnyDecision_isNullOnTheEntityAndTheResponse() {
        var requestId = fixtures.aRequest().in(Status.NeedsReview).id;

        assertThat(fixtures.reload(requestId).lastDecidedAt).isNull();
        assertThat(responseOf(requestId).lastDecidedAt()).isNull();
    }

    @Test
    void approve_setsLastDecidedAtToNow() {
        var requestId = fixtures.aRequest().in(Status.NeedsReview).id;
        var before = Instant.now();

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertDecidedSince(requestId, before);
    }

    @Test
    void reject_setsLastDecidedAtToNow() {
        var requestId = fixtures.aRequest().in(Status.NeedsReview).id;
        var before = Instant.now();

        transitions.reject(requestId, admin, "KvK number does not resolve");

        assertDecidedSince(requestId, before);
    }

    @Test
    void sendBack_setsLastDecidedAtToNow() {
        var requestId = fixtures.aRequest().in(Status.NeedsReview).id;
        var before = Instant.now();

        transitions.sendBack(requestId, admin, "Upload a readable extract");

        assertDecidedSince(requestId, before);
    }

    @Test
    void supersede_setsLastDecidedAtToNow() {
        var requestId = fixtures.aRequest().in(Status.Created).id;
        var before = Instant.now();

        transitions.supersede(requestId, admin, "identifier admitted elsewhere");

        assertDecidedSince(requestId, before);
    }

    @Test
    void archive_setsLastDecidedAtToNow() {
        var requestId = fixtures.aRequest().in(Status.NeedsReview).id;
        var before = Instant.now();

        transitions.archive(requestId, admin);

        assertDecidedSince(requestId, before);
    }

    @Test
    void resubmitAfterSendBack_keepsTheSendBackTime() {
        var requestId = fixtures.aRequest().ownedBy(applicant).in(Status.NeedsReview).id;
        transitions.sendBack(requestId, admin, "Upload a readable extract");
        var sentBackAt = fixtures.reload(requestId).lastDecidedAt;
        assertThat(sentBackAt).isNotNull();

        transitions.resubmit(requestId, owner);

        var resubmitted = fixtures.reload(requestId);
        assertThat(resubmitted.status()).isEqualTo(Status.NeedsReview);
        assertThat(resubmitted.reviewedAt).isAfter(sentBackAt);
        assertThat(resubmitted.lastDecidedAt).isEqualTo(sentBackAt);
        assertThat(responseOf(requestId).lastDecidedAt()).isEqualTo(sentBackAt);
    }

    private void assertDecidedSince(UUID requestId, Instant before) {
        var decided = fixtures.reload(requestId).lastDecidedAt;
        assertThat(decided).isNotNull().isAfterOrEqualTo(before.minusMillis(1)).isBeforeOrEqualTo(Instant.now());
        assertThat(responseOf(requestId).lastDecidedAt()).isEqualTo(decided);
    }

    private OnboardingReqResp responseOf(UUID requestId) {
        return fixtures.withRequest(requestId,
                request -> OnboardingReqResp.forMine(request, null, OrganizationAliasSchemesStub.asShipped()));
    }
}
