package org.bdinetwork.marketplace.asr.onboarding.gleif;

import java.util.List;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.All;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import nl.ctn.asr.onboarding.ConditionalEnricherGatesOffProfile;

/// With `gleif.enabled=false` the [GleifEnricher] step bean is inactive, so a deployment that opts out composes no LEI
/// step and never calls the GLEIF API. The flag-on half lives in [GleifEnricherRegistrationTest].
///
/// @implNote [ConditionalEnricherGatesOffProfile] pins the flag off because `%test` alone is not enough: a local `.env`
///           with `GLEIF_ENABLED=true` leaks into test mode. Analog of
///           [org.bdinetwork.marketplace.asr.onboarding.kvk.NlKvkEnricherUnregisteredWithoutKeyTest] (ADR-00030).
@QuarkusTest
@TestProfile(ConditionalEnricherGatesOffProfile.class)
class GleifEnricherDisabledTest {

    @Inject
    @All
    List<EnrichmentStep<?>> steps;

    @Test
    @DisplayName("flag off: no GLEIF step")
    void flagOff_gleifEnricherStepAbsentFromDiscoveredSteps() {
        assertThat(steps).noneMatch(GleifEnricher.class::isInstance);
    }
}
