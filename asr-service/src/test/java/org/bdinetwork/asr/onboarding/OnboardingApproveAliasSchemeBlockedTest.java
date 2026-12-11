package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.dto.ApproveOnboardingReq;
import org.bdinetwork.asr.onboarding.dto.CheckOverrideReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;

/// A request that cannot yield exactly one organization alias is refused at the evaluator gate, not by an exception
/// inside admission (COMP-388): the reason sits on the review checklist where the admin reads it, and the request stays
/// UnderReview with nothing created.
@QuarkusTest
@Tag("requires-database")
class OnboardingApproveAliasSchemeBlockedTest {

    private static final String ALIAS_SCHEME = "identifier.alias-scheme";

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingEnrichment enrichment;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void approve_twoIdentifiersOfTheAliasScheme_isBlockedWithTheReasonOnTheChecklist() {
        var requestId = fixtures.aRequest().country("NL")
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), AttributeWithEvidence.Status.Verified)
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), AttributeWithEvidence.Status.Verified)
                .in(Status.NeedsReview).id;

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOf(ApprovalBlockedException.class);

        assertThat(outcomeOf(requestId, ALIAS_SCHEME)).isEqualTo(CheckOutcome.FAILED);
        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
        assertThat(fixtures.allParticipants()).isEmpty();
    }

    @Test
    void approve_noIdentifierOfTheAliasScheme_isBlockedWithTheReasonOnTheChecklist() {
        var requestId = fixtures.aRequest().country("NL")
                .identifier(EUID, "NLNHR." + OnboardingFixtures.uniqueKvkNumber(),
                        AttributeWithEvidence.Status.Verified)
                .in(Status.NeedsReview).id;

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                .isInstanceOf(ApprovalBlockedException.class);

        assertThat(outcomeOf(requestId, ALIAS_SCHEME)).isEqualTo(CheckOutcome.MISSING);
        assertThat(fixtures.allParticipants()).isEmpty();
    }

    /// The rule sits at `acceptObs=BLOCKS_TECHNICAL`, the one severity an override cannot clear, so an admin who
    /// insists is still refused.
    @Test
    void approve_withAnOverrideOfTheAliasSchemeRule_isStillBlocked() {
        var requestId = fixtures.aRequest().country("NL")
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), AttributeWithEvidence.Status.Verified)
                .identifier(SCHEME_0106, OnboardingFixtures.uniqueKvkNumber(), AttributeWithEvidence.Status.Verified)
                .in(Status.NeedsReview).id;
        var insistent = new ApproveOnboardingReq("admin insists",
                List.of(new CheckOverrideReq(ALIAS_SCHEME, "we will fix the duplicate later")));

        assertThatThrownBy(() -> transitions.approve(requestId, admin, insistent))
                .isInstanceOf(ApprovalBlockedException.class);

        assertThat(fixtures.allParticipants()).isEmpty();
    }

    private CheckOutcome outcomeOf(UUID requestId, String checkId) {
        return fixtures.withRequest(requestId, request -> enrichment.evaluate(request).checks().stream()
                .filter(check -> check.checkId().equals(checkId)).findFirst().orElseThrow().outcome());
    }
}
