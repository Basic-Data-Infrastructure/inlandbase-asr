package org.bdinetwork.asr.onboarding.internal;

import java.util.Arrays;
import java.util.Collection;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

import org.bdinetwork.asr.onboarding.EnrichmentRuns;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.RunStatus;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepReport;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepStatus;
import org.bdinetwork.asr.onboarding.internal.persistence.EnrichmentRunRecordRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain POJO unit test of the [EnrichmentRunsImpl] mapping against a fake repository (mirroring
/// `RegisterExtractsImplTest`): the JSON `blocked_writes` and `enricher_outcomes` columns round-trip into the
/// [EnrichmentRuns] read model, next to the run's status.
class EnrichmentRunsImplTest {

    private final FakeEnrichmentRunRecordRepository repository = new FakeEnrichmentRunRecordRepository();
    private final EnrichmentRunsImpl enrichmentRuns = new EnrichmentRunsImpl(repository, new ObjectMapper());

    /// The read model maps the persisted enums by name, so a value added to one side only would throw on reading a row.
    @Test
    void readModelEnums_mirrorThePersistedEnums_valueForValue() {
        assertThat(names(RunStatus.values())).containsExactlyElementsOf(names(EnrichmentRunRecord.Status.values()));
        assertThat(names(StepStatus.values())).containsExactlyElementsOf(names(EnricherOutcome.Outcome.values()));
    }

    @Test
    void latestFor_noRunPersisted_empty() {
        assertThat(enrichmentRuns.latestFor(UUID.randomUUID())).isEmpty();
    }

    @Test
    void latestFor_runWithNullBlockedWrites_emptyBlockedWritesList() {
        var record = record(EnrichmentRunRecord.Status.SUCCEEDED);
        record.blockedWrites = null;
        repository.record = record;

        var view = enrichmentRuns.latestFor(UUID.randomUUID()).orElseThrow();

        assertThat(view.blockedWrites()).isEmpty();
        assertThat(view.steps()).isEmpty();
    }

    @Test
    void latestFor_runWithBlockedWritesJson_roundTripsIntoTheView() throws Exception {
        var blocked = new BlockedIdentifierWrite("urn:iso6523:0106", "68750110", "12345678");
        var record = record(EnrichmentRunRecord.Status.CONFLICT);
        record.blockedWrites = new ObjectMapper().writeValueAsString(List.of(blocked));
        repository.record = record;

        var view = enrichmentRuns.latestFor(UUID.randomUUID()).orElseThrow();

        assertThat(view.status()).isEqualTo(RunStatus.CONFLICT);
        assertThat(view.blockedWrites()).containsExactly(
                new EnrichmentRuns.BlockedWrite("urn:iso6523:0106", "68750110", "12345678", "COLLISION"));
    }

    /// Rows recorded before blocked writes carried a reason were all value collisions.
    @Test
    void latestFor_blockedWriteWithoutReason_readsAsCollision() {
        var record = record(EnrichmentRunRecord.Status.CONFLICT);
        record.blockedWrites = """
                [{"scheme":"urn:iso6523:0106","attemptedValue":"68750110","existingValue":"12345678"}]""";
        repository.record = record;

        var view = enrichmentRuns.latestFor(UUID.randomUUID()).orElseThrow();

        assertThat(view.blockedWrites()).singleElement()
                .satisfies(write -> assertThat(write.reason()).isEqualTo("COLLISION"));
    }

    @Test
    void latestFor_runWithStepOutcomes_mapsEveryStepWithItsEnricher() throws Exception {
        var outcomes = List.of(
                EnricherOutcome.failed("NlKvkEnricher", "register unavailable", "NlKvkEnricher",
                        List.of(new StepOutcome("NlKvkEnricher", EnricherOutcome.Outcome.FAILED,
                                "register unavailable"))),
                EnricherOutcome.timedOut("CtnNlReviewEnricher",
                        List.of(new StepOutcome("ViesEnricher", EnricherOutcome.Outcome.TIMED_OUT, null))));
        var record = record(EnrichmentRunRecord.Status.FAILED);
        record.enricherOutcomes = new ObjectMapper().writeValueAsString(outcomes);
        repository.record = record;

        var view = enrichmentRuns.latestFor(UUID.randomUUID()).orElseThrow();

        assertThat(view.status()).isEqualTo(RunStatus.FAILED);
        assertThat(view.steps()).containsExactly(
                new StepReport("NlKvkEnricher", "NlKvkEnricher", StepStatus.FAILED, "register unavailable"),
                new StepReport("CtnNlReviewEnricher", "ViesEnricher", StepStatus.TIMED_OUT, null));
        assertThat(view.step("ViesEnricher")).map(StepReport::outcome).contains(StepStatus.TIMED_OUT);
    }

    @Test
    @DisplayName("latest run read inside prefetch -> from batch")
    void latestFor_insideAPrefetch_answersFromTheBatch() {
        var requestId = UUID.randomUUID();
        repository.batched = Map.of(requestId, record(EnrichmentRunRecord.Status.CONFLICT));

        var view = enrichmentRuns.withLatestPrefetched(List.of(requestId), () -> enrichmentRuns.latestFor(requestId));

        assertThat(view).map(EnrichmentRuns.LatestRun::status).contains(RunStatus.CONFLICT);
    }

    @Test
    @DisplayName("latest run read after prefetch -> database again")
    void latestFor_afterThePrefetchReturns_readsTheDatabaseAgain() {
        var requestId = UUID.randomUUID();
        repository.batched = Map.of(requestId, record(EnrichmentRunRecord.Status.CONFLICT));
        enrichmentRuns.withLatestPrefetched(List.of(requestId), () -> enrichmentRuns.latestFor(requestId));

        assertThat(enrichmentRuns.latestFor(requestId)).isEmpty();
    }

    @Test
    @DisplayName("latest run read after prefetch body threw -> database again")
    void latestFor_afterThePrefetchBodyThrew_readsTheDatabaseAgain() {
        var requestId = UUID.randomUUID();
        repository.batched = Map.of(requestId, record(EnrichmentRunRecord.Status.CONFLICT));

        assertThatThrownBy(() -> enrichmentRuns.withLatestPrefetched(List.of(requestId), () -> {
            throw new IllegalStateException("row mapping failed");
        })).hasMessage("row mapping failed");

        assertThat(enrichmentRuns.latestFor(requestId)).isEmpty();
    }

    private static EnrichmentRunRecord record(EnrichmentRunRecord.Status status) {
        var record = new EnrichmentRunRecord();
        record.status = status;
        return record;
    }

    private static List<String> names(Enum<?>[] values) {
        return Arrays.stream(values).map(Enum::name).toList();
    }

    /// Fake repository: serves back whatever `record` is set to as the latest one, and `batched` to a batch read.
    private static final class FakeEnrichmentRunRecordRepository extends EnrichmentRunRecordRepository {

        private @Nullable EnrichmentRunRecord record;

        private Map<UUID, EnrichmentRunRecord> batched = Map.of();

        @Override
        public Map<UUID, EnrichmentRunRecord> latestForEach(Collection<UUID> requestIds) {
            return batched;
        }

        @Override
        public Optional<EnrichmentRunRecord> latestFor(UUID requestId) {
            return Optional.ofNullable(record);
        }
    }
}
