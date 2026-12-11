package org.bdinetwork.asr.onboarding;

import java.util.List;
import java.util.Optional;

import org.bdinetwork.asr.onboarding.EnrichmentRuns.BlockedWrite;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.LatestRun;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.RunStatus;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepReport;
import org.jspecify.annotations.Nullable;

/// Test fixture: canned [EnrichmentRuns] stubs for the pure `register.no-blocked-writes` check test, the evaluation
/// tests and the evaluator profile tests, mirroring [RegisterExtractsStub].
public final class EnrichmentRunsStub {

    private EnrichmentRunsStub() {
    }

    /// No Enrichment Run has run yet — the PENDING state.
    public static EnrichmentRuns noRun() {
        return of(null);
    }

    /// A run that recorded no blocked writes — the SATISFIED state.
    public static EnrichmentRuns runWithNoBlockedWrites() {
        return of(new LatestRun(RunStatus.SUCCEEDED, List.of(), List.of()));
    }

    /// A run that recorded at least one blocked write — the FAILED state.
    public static EnrichmentRuns runWithBlockedWrites(BlockedWrite... blocked) {
        return of(new LatestRun(RunStatus.CONFLICT, List.of(blocked), List.of()));
    }

    /// A run that ended with `status` after running `steps`, blocking no write.
    public static EnrichmentRuns runWithSteps(RunStatus status, StepReport... steps) {
        return of(new LatestRun(status, List.of(), List.of(steps)));
    }

    private static EnrichmentRuns of(@Nullable LatestRun canned) {
        return requestId -> Optional.ofNullable(canned);
    }
}
