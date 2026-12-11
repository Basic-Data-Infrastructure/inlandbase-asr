package org.bdinetwork.asr.onboarding.internal;

import java.util.List;

import org.bdinetwork.asr.onboarding.EnrichmentStep;
import org.bdinetwork.asr.onboarding.OnboardingEnricher;
import org.bdinetwork.asr.onboarding.ReviewEnricher;
import org.bdinetwork.asr.onboarding.SubmissionEnricher;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain POJO unit test of the enricher resolver (ADR-00026, reshaped by ADR-00030 ruling 1). Mirrors
/// [OnboardingEvaluations]' CDI `@All` discovery and country normalisation, and — like the evaluators — returns the
/// **first** enricher of the requested **trigger family** that supports the country, not a tier-gated set. The old
/// `CostTier` admitted-tier filter is gone; resolution is trigger-family type + `supports(country)`, first match.
class OnboardingEnrichmentsTest {

    @Test
    void resolve_submissionFamily_returnsSupportingSubmissionEnricher() {
        var nlSubmission = new FakeSubmissionEnricher("NL");
        var resolver = new OnboardingEnrichments(List.of(nlSubmission));

        assertThat(resolver.resolve("NL", SubmissionEnricher.class)).containsSame(nlSubmission);
    }

    @Test
    void resolve_reviewFamily_returnsSupportingReviewEnricher() {
        var nlReview = new FakeReviewEnricher("NL");
        var resolver = new OnboardingEnrichments(List.of(nlReview));

        assertThat(resolver.resolve("NL", ReviewEnricher.class)).containsSame(nlReview);
    }

    /// First-match: with two supporting SubmissionEnrichers for one country, resolve returns the FIRST in discovery
    /// (priority) order — deterministic, like the evaluator resolver, never a set.
    @Test
    void resolve_multipleSupportingSameFamily_returnsFirstMatch() {
        var first = new FakeSubmissionEnricher("NL");
        var second = new FakeSubmissionEnricher("NL");
        var resolver = new OnboardingEnrichments(List.of(first, second));

        assertThat(resolver.resolve("NL", SubmissionEnricher.class)).containsSame(first);
    }

    /// A trigger of one family never resolves an enricher of the other: a SubmissionEnricher query skips a same-country
    /// ReviewEnricher, so submit can never fire a review-family (external) enricher.
    @Test
    void resolve_submissionFamily_ignoresReviewEnricherOfSameCountry() {
        var nlReview = new FakeReviewEnricher("NL");
        var resolver = new OnboardingEnrichments(List.of(nlReview));

        assertThat(resolver.resolve("NL", SubmissionEnricher.class)).isEmpty();
    }

    @Test
    void resolve_otherCountry_empty() {
        var nlSubmission = new FakeSubmissionEnricher("NL");
        var resolver = new OnboardingEnrichments(List.of(nlSubmission));

        assertThat(resolver.resolve("BE", SubmissionEnricher.class)).isEmpty();
    }

    @Test
    void resolve_lowerCaseCountry_normalisedToUpperCaseBeforeMatching() {
        var nlSubmission = new FakeSubmissionEnricher("NL");
        var resolver = new OnboardingEnrichments(List.of(nlSubmission));

        assertThat(resolver.resolve("nl", SubmissionEnricher.class)).containsSame(nlSubmission);
    }

    @Test
    void resolve_unstampedCountry_matchesEnricherThatSupportsEmptyString() {
        var anyCountry = new FakeSubmissionEnricher("");
        var resolver = new OnboardingEnrichments(List.of(anyCountry));

        assertThat(resolver.resolve(null, SubmissionEnricher.class)).containsSame(anyCountry);
    }

    /// A fake enricher matching exactly one canonical (already upper-cased) country; it composes no steps (the resolver
    /// never calls [OnboardingEnricher#steps]).
    private abstract static class FakeEnricher implements OnboardingEnricher {

        private final String country;

        private FakeEnricher(String country) {
            this.country = country;
        }

        @Override
        public String getName() {
            return getClass().getSimpleName();
        }

        @Override
        public boolean supports(String intakeCountry) {
            return country.equals(intakeCountry);
        }

        @Override
        public List<EnrichmentStep<?>> steps() {
            return List.of();
        }
    }

    private static final class FakeSubmissionEnricher extends FakeEnricher implements SubmissionEnricher {

        private FakeSubmissionEnricher(String country) {
            super(country);
        }
    }

    private static final class FakeReviewEnricher extends FakeEnricher implements ReviewEnricher {

        private FakeReviewEnricher(String country) {
            super(country);
        }
    }
}
