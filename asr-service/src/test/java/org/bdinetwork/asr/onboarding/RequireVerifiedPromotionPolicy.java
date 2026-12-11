package org.bdinetwork.asr.onboarding;

import java.util.Set;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Alternative;

/// A promotion policy that requires every declared decision, the primary and every derived identifier `Verified` before
/// approve, enabled only by [RequireVerifiedPromotionProfile].
///
/// @implNote An `@Alternative` without a `@Priority`: a prioritized one would shadow CTN's policy for every
///           `@QuarkusTest`, not only the profile's.
@Alternative
@ApplicationScoped
public class RequireVerifiedPromotionPolicy implements PromotionPolicy {

    @Override
    public Set<PromotionSelector> selectors() {
        return Set.of(PromotionSelector.ALL_DECISION_ATTRIBUTES, PromotionSelector.PRIMARY_IDENTIFIER,
                PromotionSelector.DERIVED_IDENTIFIERS);
    }

    @Override
    public PromotionMode mode() {
        return PromotionMode.REQUIRE_VERIFIED;
    }
}
