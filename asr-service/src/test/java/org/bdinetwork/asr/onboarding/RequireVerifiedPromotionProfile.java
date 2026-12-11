package org.bdinetwork.asr.onboarding;

import java.util.Set;

import io.quarkus.test.junit.QuarkusTestProfile;

/// Swaps the association's promotion policy for [RequireVerifiedPromotionPolicy], so
/// [OnboardingApproveRequireVerifiedIT] can drive approve under `REQUIRE_VERIFIED`.
public class RequireVerifiedPromotionProfile implements QuarkusTestProfile {

    @Override
    public Set<Class<?>> getEnabledAlternatives() {
        return Set.of(RequireVerifiedPromotionPolicy.class);
    }
}
