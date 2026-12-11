package org.bdinetwork.asr.onboarding;

import java.nio.charset.StandardCharsets;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;

/// Measures the statement count of the admin queue's list read at two queue sizes and pins that it does not grow with
/// the number of requests. Every request is seeded with identifiers, evidence and decision attributes, spread across NL,
/// BE and DE, and the real evaluators run for each.
@QuarkusTest
@Tag("requires-database")
class OnboardingRequestListStatementCountTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");

    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");

    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");

    /// Large enough that a read made once per request shows up as a count growing with the queue.
    private static final int SMALL = 40;

    private static final int LARGE = 2 * SMALL;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingReads reads;

    @Inject
    ObjectMapper mapper;

    @BeforeEach
    void wipeExistingOnboardingData() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    @DisplayName("list at twice the queue size -> no more statements")
    void listingTheQueue_costsTheSameNumberOfStatementsAtTwiceTheSize() {
        seed(SMALL);
        var small = fixtures.statementCountOf(reads::list);
        fixtures.deleteAllOnboardingData();
        seed(LARGE);
        var large = fixtures.statementCountOf(reads::list);

        assertThat(large).as("N=%d -> %d statements, 2N=%d -> %d", SMALL, small, LARGE, large)
                .isLessThanOrEqualTo(small);
    }

    /// The list's rows are unchanged by how their data is loaded: this fixed seed covers every intake country, a
    /// rejected register extract, a Pending signature and an identifier already held by a participant, so the rollups
    /// are mixed rather than uniformly green. The expected rendering lives in `list-golden.json`, with ids, timestamps
    /// and identifier numbers replaced by placeholders because they differ per run.
    @Test
    @DisplayName("mixed queue list -> every row and field matches golden file")
    void listingTheQueue_returnsEveryRowAndFieldUnchanged() throws Exception {
        seedMixed();

        var actual = normalised(mapper.writerWithDefaultPrettyPrinter().writeValueAsString(reads.list()));

        try (var golden = getClass().getResourceAsStream("list-golden.json")) {
            assertThat(golden).as("list-golden.json").isNotNull();
            assertThat(actual).isEqualTo(new String(golden.readAllBytes(), StandardCharsets.UTF_8));
        }
    }

    /// Gives `seed` two runs, see [OnboardingFixtures.Seed#withSupersededEnrichmentRuns]: only the kept run may show,
    /// and a clean SUCCEEDED run changes no rendered field, so the golden stays unchanged.
    private static OnboardingFixtures.Seed withRuns(OnboardingFixtures.Seed seed) {
        return seed.withSupersededEnrichmentRuns();
    }

    private void seedMixed() {
        for (int i = 0; i < 12; i++) {
            var kvk = OnboardingFixtures.uniqueKvkNumber();
            switch (i % 3) {
            case 0 -> {
                var seed = withRuns(fixtures.aRequest()).identifier(KVK, kvk, AttributeWithEvidence.Status.Verified);
                if (i % 2 == 0) {
                    seed.withRegisterExtract(false);
                }
                if (i % 4 == 0) {
                    fixtures.persistActiveParticipantHoldingKvkNumber(kvk);
                }
                seed.in(Status.NeedsReview);
            }
            case 1 -> withRuns(fixtures.aRequest()).country("BE")
                    .identifier(KBO, "0" + kvk, AttributeWithEvidence.Status.Pending)
                    .withSignatureAt(Evidence.Status.Pending).in(Status.NeedsReview);
            default -> fixtures.aRequest().country("DE")
                    .identifier(EUID, "DE-" + kvk, AttributeWithEvidence.Status.Pending)
                    .in(i % 2 == 0 ? Status.NeedsReview : Status.Approved);
            }
        }
    }

    private static String normalised(String json) {
        return json
                .replaceAll("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "<uuid>")
                .replaceAll("\\d{4}-\\d{2}-\\d{2}T[0-9:.]+Z", "<instant>")
                .replaceAll("\\b0?\\d{8}\\b", "<number>");
    }

    private void seed(int count) {
        for (int i = 0; i < count; i++) {
            switch (i % 3) {
            case 0 -> withRuns(fixtures.aRequest()).in(Status.NeedsReview);
            case 1 -> withRuns(fixtures.aRequest()).country("BE")
                    .identifier(KBO, "0" + OnboardingFixtures.uniqueKvkNumber(),
                            AttributeWithEvidence.Status.Pending)
                    .in(Status.NeedsReview);
            default -> fixtures.aRequest().country("DE")
                    .identifier(EUID, "DE-" + OnboardingFixtures.uniqueKvkNumber(),
                            AttributeWithEvidence.Status.Pending)
                    .in(Status.NeedsReview);
            }
        }
    }
}
