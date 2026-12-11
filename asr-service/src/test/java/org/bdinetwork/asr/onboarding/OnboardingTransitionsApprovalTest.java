package org.bdinetwork.asr.onboarding;

import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.error.ViolationError;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;

/// DB-backed test that the transition shell gates `approve` on the resolved
/// [org.bdinetwork.asr.onboarding.OnboardingEvaluator] (ADR-00024, COMP-171): approve is refused when the freshly
/// computed Evaluation has a not-good check above `ADVISORY`. A country without its own evaluator falls to the core
/// Default Evaluator, whose `register.manual-judgement` check is `AWAITING_JUDGEMENT` at `acceptObs=BLOCKS` — so it
/// blocks approval until the admin overrides it (a later ticket). An NL request with an address **and a verified
/// identifier** is judged by the [nl.ctn.asr.onboarding.nl.CtnNlOnboardingEvaluator], whose only checks above `ADVISORY`
/// (`identifier.available`, `identifier.verified`) are then satisfied — its `terms.*` placeholders sit at `ADVISORY`
/// until COMP-176 — so approve proceeds. The real evaluator beans are discovered via CDI.
@QuarkusTest
@Tag("requires-database")
class OnboardingTransitionsApprovalTest {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    OnboardingTransitions transitions;

    @Inject
    OnboardingFixtures fixtures;

    private final Actor admin = new Actor(UUID.randomUUID());

    @Test
    void approve_countryWithoutOwnEvaluatorAwaitingRegisterJudgement_blockedAndStaysUnderReview() {
        var requestId = seed("74145678", "ZZ", null);

        assertThatThrownBy(() -> transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON))
                // The refusal names the check that blocked it, rather than a generic sentence (COMP-388).
                .isInstanceOfSatisfying(ApprovalBlockedException.class,
                        e -> assertThat(e.violations()).extracting(ViolationError::field)
                                .containsExactly("register.manual-judgement"))
                .hasMessageContaining("register.manual-judgement");

        assertThat(reload(requestId).status()).isEqualTo(Status.NeedsReview);
    }

    /// An NL request with an address and a verified identifier is judged by the dedicated NL evaluator: its
    /// `submitObs=BLOCKS` and `acceptObs=BLOCKS`/`BLOCKS_TECHNICAL` checks are all satisfied and its `terms.*`
    /// placeholders sit at `ADVISORY` — so nothing above `ADVISORY` is not-good, the approve guard is met and the
    /// request moves to Approved. Contrast the no-own-evaluator case above, which the Default Evaluator holds at an
    /// awaiting-judgement register check.
    @Test
    void approve_nlRequestVerifiedWithNoApprovalBlock_movesToApproved() {
        var requestId = seed("74245678", "NL", "Kade 5");

        transitions.approve(requestId, admin, OnboardingFixtures.APPROVE_WITH_REASON);

        assertThat(reload(requestId).status()).isEqualTo(Status.Approved);
    }

    private OnboardingRequest reload(UUID requestId) {
        return fixtures.reload(requestId);
    }

    /// Seeds an UnderReview request with one **verified** identifier, so the identifier floor (`present`, `available`,
    /// `verified`) is fully satisfied and the only remaining approval concern is the check under test. For the NL
    /// evaluator this clears every check above `ADVISORY`; the Default floor still holds on its awaiting-judgement
    /// `register.manual-judgement`, which does not consult the identifier's verification.
    private UUID seed(String kvkNumber, String intakeCountry, @Nullable String addressLine1) {
        return fixtures.aRequest().country(intakeCountry).address(addressLine1)
                .identifier(SCHEME_0106, kvkNumber, AttributeWithEvidence.Status.Verified).in(Status.NeedsReview).id;
    }
}
