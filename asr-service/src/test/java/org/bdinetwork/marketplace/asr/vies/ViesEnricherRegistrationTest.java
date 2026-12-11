package org.bdinetwork.marketplace.asr.vies;

import java.util.List;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.All;
import io.quarkus.test.junit.QuarkusTest;

/// VIES is keyless (COMP-195), so — unlike the KVK/CBE credential-gated steps — the [ViesEnricher] is **always**
/// CDI-discovered as an [EnrichmentStep]; there is no flag to gate it (reshaped by ADR-00030). It is the shared
/// VAT-validity step both the NL and BE assembled `CtnXxReviewEnricher`s compose into their review-start trigger family.
@QuarkusTest
class ViesEnricherRegistrationTest {

    @Inject
    @All
    List<EnrichmentStep<?>> steps;

    @Test
    void viesEnricherStepIsAlwaysRegistered() {
        assertThat(steps).filteredOn(ViesEnricher.class::isInstance).hasSize(1);
    }
}
