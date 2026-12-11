package org.bdinetwork.marketplace.asr.onboarding.kvk;

import java.util.List;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.All;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import nl.ctn.asr.onboarding.ConditionalEnricherGatesOffProfile;
import nl.ctn.asr.onboarding.nl.CtnNlReviewEnricher;

/// The key-absent half of the COMP-190 conditional-registration proof (reshaped by ADR-00030, step-owned by COMP-308;
/// [ConditionalEnricherGatesOffProfile] pins `kvk.api.key` empty — `%test` alone is not enough, a local `.env` with a
/// real `KVK_API_KEY` leaks into test mode): the *paid* [NlKvkEnricher] step bean is inactive, so the assembled
/// [CtnNlReviewEnricher] composes no KvK step (its [CtnNlReviewEnricher#steps] omits it) and a Dutch review-start run
/// reports nothing-to-run for the register poll instead of firing a doomed paid KVK call. With GLEIF also gated off, the
/// only composed review step is the keyless VIES oracle. The key-configured half lives
/// in [NlKvkEnricherRegistrationTest].
@QuarkusTest
@TestProfile(ConditionalEnricherGatesOffProfile.class)
class NlKvkEnricherUnregisteredWithoutKeyTest {

    @Inject
    @All
    List<EnrichmentStep<?>> steps;

    @Inject
    CtnNlReviewEnricher nlReview;

    @Test
    void noKvkKey_paidRegisterStepAbsentFromDiscoveredSteps() {
        assertThat(steps).noneMatch(NlKvkEnricher.class::isInstance);
    }

    @Test
    void noKvkKey_assembledReviewEnricherComposesNoKvkStep() {
        assertThat(nlReview.steps()).as("with the paid KvK bean inactive, the NL review enricher composes no KvK step")
                .noneMatch(NlKvkEnricher.class::isInstance);
    }
}
