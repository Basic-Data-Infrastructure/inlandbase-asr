package org.bdinetwork.asr.onboarding.entity;

import java.util.UUID;
import java.util.stream.Stream;

import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins [OnboardingRequestDecisionAttribute#of]'s pass-through contract. Pure unit test — no JPA bootstrap, the entity
/// is exercised as a POJO through `of`, never through the package-private no-arg constructor itself; this class sits
/// inside `org.bdinetwork.asr.onboarding.entity` as a convention that keeps it next to the boundary `of` enforces, not
/// as evidence of that enforcement — the compiler check is that a caller outside this package fails to build.
class OnboardingRequestDecisionAttributeFactoryTest {

    private static final String SIGNED_TERMS = OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED;

    /// The partial unique index `uq_onboarding_decision_attribute_live` keys on this join's own `type`, telling the
    /// signed-Terms row apart from a decision answer under the same request. Copying it off `attribute` rather than
    /// trusting a caller-supplied value is what makes that index-backed invariant hold for every join ever built.
    @Test
    void of_copiesTypeFromTheAttribute_neverAMismatchedOne() {
        var request = new OnboardingRequest();
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = SIGNED_TERMS;

        var join = OnboardingRequestDecisionAttribute.of(request, attribute, true, null);

        assertThat(join.type).isEqualTo(SIGNED_TERMS);
    }

    /// The partial unique index is keyed on `live`, so two joins for the same request and type may coexist only when at
    /// most one of them claims liveness. The factory is the single place that decides, which is what lets a governance
    /// trail entry sit beside the live answer it records rather than colliding with it.
    @Test
    void of_liveAndTrailEntryForOneRequestAndType_onlyOneClaimsLiveness() {
        var request = new OnboardingRequest();
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = SIGNED_TERMS;

        var liveJoin = OnboardingRequestDecisionAttribute.of(request, attribute, true, null);
        var trailEntry = OnboardingRequestDecisionAttribute.of(request, attribute, false, null);

        assertThat(Stream.of(liveJoin, trailEntry).filter(join -> join.live)).hasSize(1);
        assertThat(liveJoin.type).isEqualTo(trailEntry.type);
    }

    /// Every join row is attributable to whoever caused it, and the factory is the only construction point that can
    /// still see the actor. Two joins built by different actors must stay distinguishable — a factory that dropped or
    /// shared the value would make the audit trail claim one actor wrote both.
    @Test
    void of_joinsBuiltByDifferentActors_stayAttributableToEachOne() {
        var attribute = new OnboardingDecisionAttribute();
        attribute.type = SIGNED_TERMS;
        var firstActor = UUID.randomUUID();
        var secondActor = UUID.randomUUID();

        var first = OnboardingRequestDecisionAttribute.of(new OnboardingRequest(), attribute, true, firstActor);
        var second = OnboardingRequestDecisionAttribute.of(new OnboardingRequest(), attribute, true, secondActor);

        assertThat(first.createdBy).isEqualTo(firstActor);
        assertThat(second.createdBy).isEqualTo(secondActor);
        assertThat(first.createdBy).isNotEqualTo(second.createdBy);
    }
}
