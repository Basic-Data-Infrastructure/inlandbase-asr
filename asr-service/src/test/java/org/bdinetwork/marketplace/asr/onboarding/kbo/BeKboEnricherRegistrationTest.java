package org.bdinetwork.marketplace.asr.onboarding.kbo;

import java.util.List;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.All;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import nl.ctn.asr.onboarding.ConditionalEnricherGatesOnProfile;

/// The credential-configured half of the COMP-194 conditional-registration proof (reshaped by ADR-00030, channel
/// narrowed to kbodata.app by COMP-334): with `cbe.kbodata.token` set, [BeKboEnricher] is CDI-discoverable as an
/// [EnrichmentStep] — so the assembled `CtnBeReviewEnricher` can compose the paid CBE register poll into the Belgian
/// review-start trigger family. The credential-absent half lives in [BeKboEnricherUnregisteredWithoutCredentialsTest] (a
/// separate class because a `@TestProfile` is per-class).
@QuarkusTest
@TestProfile(ConditionalEnricherGatesOnProfile.class)
class BeKboEnricherRegistrationTest {

    @Inject
    @All
    List<EnrichmentStep<?>> steps;

    @Test
    void kbodataTokenConfigured_beKboEnricherStepIsRegistered() {
        assertThat(steps).filteredOn(BeKboEnricher.class::isInstance).hasSize(1);
    }

}
