package org.bdinetwork.asr.onboarding.internal;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.CheckOutcome;
import org.bdinetwork.asr.onboarding.CheckResult;
import org.bdinetwork.asr.onboarding.CheckView;
import org.bdinetwork.asr.onboarding.OnboardingCheck;
import org.bdinetwork.asr.onboarding.OnboardingEvaluator;
import org.bdinetwork.asr.onboarding.OnboardingRequirement;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.arc.All;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/// Every check a country composes that consumes enrichment output must be settleable by a step that same country
/// composes, or be one the country validates by hand. Asked of the resolver the evaluation itself uses, so a check
/// passing here never reads `not-configured` to the admin unless it is listed below. Runs with every credential- and
/// flag-gated step switched on, the composition of a fully configured deployment.
@QuarkusTest
@TestProfile(ComposedChecksProducedPerCountryTest.AllEnrichersConfigured.class)
@Tag("requires-database")
class ComposedChecksProducedPerCountryTest {

    /// Activates the KvK, KBO and GLEIF steps. Nothing is called: the steps are only composed, never run.
    public static class AllEnrichersConfigured implements QuarkusTestProfile {

        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("kvk.api.key", "composition-probe", "cbe.kbodata.token", "composition-probe",
                    "gleif.enabled", "true");
        }
    }

    private static final List<String> COUNTRIES = List.of("NL", "BE", "DE");

    /// The checks a country validates by hand, by design: no step it composes produces what they consume. Germany has
    /// no online register the service can consult, so the administrator verifies its EUID manually.
    private static final Map<String, Set<String>> VALIDATED_BY_HAND = Map.of("DE",
            Set.of("identifier.euid.verified"));

    @Inject
    @All
    List<OnboardingEvaluator> evaluators;

    @Inject
    AwaitingStepResolver awaitingSteps;

    @Test
    void everyComposedEnrichmentCheck_isProducedInItsCountry_orValidatedByHand() {
        var unproduced = new ArrayList<String>();
        var notByHand = new ArrayList<String>();
        for (var country : COUNTRIES) {
            var request = new OnboardingRequest();
            request.intakeCountry = country;
            var byHand = VALIDATED_BY_HAND.getOrDefault(country, Set.of());
            for (var check : composedEnrichmentChecks(request, country)) {
                var notConfigured = CheckResult.NOT_CONFIGURED
                        .equals(awaitingSteps.awaitingStep(request, check, CheckOutcome.PENDING));
                if (notConfigured && !byHand.contains(check.checkId())) {
                    unproduced.add(country + " " + check.checkId());
                }
                if (!notConfigured && byHand.contains(check.checkId())) {
                    notByHand.add(country + " " + check.checkId());
                }
            }
        }

        assertThat(unproduced).as("composed checks no step of their own country produces").isEmpty();
        assertThat(notByHand).as("checks listed as validated by hand that a composed step now produces").isEmpty();
    }

    /// The listed checks must still be composed, or the list would excuse nothing and hide a removal.
    @Test
    void everyCheckValidatedByHand_isComposedInItsCountry() {
        VALIDATED_BY_HAND.forEach((country, checkIds) -> {
            var request = new OnboardingRequest();
            request.intakeCountry = country;
            assertThat(composedEnrichmentChecks(request, country)).extracting(OnboardingCheck::checkId).as(country)
                    .containsAll(checkIds);
        });
    }

    private List<OnboardingCheck> composedEnrichmentChecks(OnboardingRequest request, String country) {
        var evaluator = evaluators.stream().filter(candidate -> candidate.supports(country)).findFirst()
                .orElseThrow(() -> new AssertionError("no evaluator for " + country));
        return evaluator.getAttributeRequirements(CheckView.of(request)).stream()
                .flatMap(attribute -> attribute.requirements().stream()).map(OnboardingRequirement::check)
                .filter(check -> !check.consumedAttestations().isEmpty()).distinct().toList();
    }
}
