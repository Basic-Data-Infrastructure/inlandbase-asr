package org.bdinetwork.asr.onboarding.internal;

import java.util.List;

import org.bdinetwork.asr.attribute.RegisterFacts;
import org.bdinetwork.asr.common.EnrichmentFact;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.DerivedIdentifier;
import org.bdinetwork.asr.onboarding.GuardView;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.marketplace.asr.onboarding.NlEuidEnricher;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of [OneDerivedValuePerSchemeGuardStep]: within **one step's** convert-all output (COMP-267) it
/// keeps one derived value per scheme, first-in-order winning, passes non-identifier kinds straight through, and never
/// blocks (a narrowed-away duplicate is not a TDR-CORE-0008 discrepancy). Collisions against *other* steps or against
/// already-persisted identifiers are [VerifiedIdentifierWriteGuardStep]'s tests, not these.
class OneDerivedValuePerSchemeGuardStepTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final SchemeUri RSIN = new SchemeUri("urn:bdi:legal-id:rsin");

    private final OneDerivedValuePerSchemeGuardStep guard = new OneDerivedValuePerSchemeGuardStep();

    @Test
    void twoValuesForOneScheme_keepsExactlyTheFirst() {
        var first = derivedFact(EUID, "NLNHR.68750110");
        var second = derivedFact(EUID, "NLNHR.99999999");

        var verdict = guard.vet(GuardView.of(new OnboardingRequest()), List.of(first, second));

        assertThat(verdict.survivors()).containsExactly(first);
        assertThat(verdict.blocked()).isEmpty();
    }

    @Test
    void oneValuePerDistinctScheme_allKept() {
        var euid = derivedFact(EUID, "NLNHR.68750110");
        var rsin = derivedFact(RSIN, "857724694");

        var verdict = guard.vet(GuardView.of(new OnboardingRequest()), List.of(euid, rsin));

        assertThat(verdict.survivors()).containsExactly(euid, rsin);
    }

    @Test
    void nonIdentifierFacts_alwaysPassThrough() {
        EnrichmentFact registerFacts = new RegisterFacts(new IdentifierUri(KVK, "68750110"), "Test BV", null, null);
        var euid = derivedFact(EUID, "NLNHR.68750110");

        var verdict = guard.vet(GuardView.of(new OnboardingRequest()), List.of(registerFacts, euid, registerFacts));

        assertThat(verdict.survivors()).containsExactly(registerFacts, euid, registerFacts);
    }

    private static DerivedIdentifier derivedFact(SchemeUri scheme, String value) {
        return new DerivedIdentifier(new IdentifierUri(scheme, value), new IdentifierUri(KVK, "68750110"),
                NlEuidEnricher.EVIDENCE_TYPE);
    }
}
