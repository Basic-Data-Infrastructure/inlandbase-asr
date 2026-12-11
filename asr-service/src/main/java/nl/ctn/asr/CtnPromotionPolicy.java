package nl.ctn.asr;

import java.util.Set;

import jakarta.annotation.Priority;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.inject.Alternative;

import org.bdinetwork.asr.onboarding.PromotionMode;
import org.bdinetwork.asr.onboarding.PromotionPolicy;
import org.bdinetwork.asr.onboarding.PromotionSelector;

/// CTN's [PromotionPolicy]: approve verifies every Onboarding Decision Attribute, the primary Legal Entity Identifier
/// and all of its derivations (ADR-00032 §8).
///
/// @implNote An `@Alternative` with a priority, so it is selected over core's default policy.
@ApplicationScoped
@Alternative
@Priority(1)
public class CtnPromotionPolicy implements PromotionPolicy {

    @Override
    public Set<PromotionSelector> selectors() {
        return Set.of(PromotionSelector.ALL_DECISION_ATTRIBUTES, PromotionSelector.PRIMARY_IDENTIFIER,
                PromotionSelector.DERIVED_IDENTIFIERS);
    }

    @Override
    public PromotionMode mode() {
        return PromotionMode.VERIFY_ON_PROMOTION;
    }
}
