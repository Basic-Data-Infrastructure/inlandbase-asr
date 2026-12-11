package org.bdinetwork.asr.onboarding;

import java.util.List;

import org.bdinetwork.asr.onboarding.EnrichmentRuns.LatestRun;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.RunStatus;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepReport;
import org.bdinetwork.asr.onboarding.EnrichmentRuns.StepStatus;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class EnrichmentRunsTest {

    /// A Manual run runs both trigger families, so one step name can report from two enrichers; a clean pass in the
    /// first must not hide the second's failure from the check that awaits the step.
    @Test
    void step_sameStepFailedInALaterEnricher_returnsTheFailure() {
        var run = new LatestRun(RunStatus.FAILED, List.of(),
                List.of(new StepReport("CtnNlSubmissionEnricher", "NlKvkEnricher", StepStatus.OK, null),
                        new StepReport("CtnNlReviewEnricher", "NlKvkEnricher", StepStatus.FAILED, "register down")));

        assertThat(run.step("NlKvkEnricher")).map(StepReport::outcome).contains(StepStatus.FAILED);
    }

    @Test
    void step_sameStepTimedOutInALaterEnricher_returnsTheTimeout() {
        var run = new LatestRun(RunStatus.SUCCEEDED, List.of(),
                List.of(new StepReport("CtnNlSubmissionEnricher", "ViesEnricher", StepStatus.NOTHING_TO_RUN, null),
                        new StepReport("CtnNlReviewEnricher", "ViesEnricher", StepStatus.TIMED_OUT, null)));

        assertThat(run.step("ViesEnricher")).map(StepReport::outcome).contains(StepStatus.TIMED_OUT);
    }

    @Test
    void step_stepRanOnce_returnsItsReport() {
        var run = new LatestRun(RunStatus.SUCCEEDED, List.of(),
                List.of(new StepReport("CtnNlReviewEnricher", "NlKvkEnricher", StepStatus.OK, null)));

        assertThat(run.step("NlKvkEnricher")).map(StepReport::outcome).contains(StepStatus.OK);
        assertThat(run.step("ViesEnricher")).isEmpty();
    }
}
