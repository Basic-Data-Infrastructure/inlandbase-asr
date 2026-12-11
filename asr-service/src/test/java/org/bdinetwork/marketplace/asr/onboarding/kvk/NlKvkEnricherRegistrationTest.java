package org.bdinetwork.marketplace.asr.onboarding.kvk;

import java.util.List;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.All;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import nl.ctn.asr.onboarding.ConditionalEnricherGatesOnProfile;

/// The key-configured half of the COMP-190 conditional-registration proof (reshaped by ADR-00030): with `kvk.api.key`
/// set, [NlKvkEnricher] is CDI-discoverable as an [EnrichmentStep] — so the assembled `CtnNlReviewEnricher` can compose
/// the paid register poll into the Dutch review-start trigger family. The key-absent half lives in
/// [NlKvkEnricherUnregisteredWithoutKeyTest] (a separate class because a `@TestProfile` is per-class).
@QuarkusTest
@TestProfile(ConditionalEnricherGatesOnProfile.class)
class NlKvkEnricherRegistrationTest {

    @Inject
    @All
    List<EnrichmentStep<?>> steps;

    @Test
    void kvkKeyConfigured_nlKvkEnricherStepIsRegistered() {
        assertThat(steps).filteredOn(NlKvkEnricher.class::isInstance).hasSize(1);
    }

}
