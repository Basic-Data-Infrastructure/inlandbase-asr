package nl.ctn.asr.onboarding;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.backgroundtask.BackgroundTasks;
import org.bdinetwork.asr.backgroundtask.TaskKind;
import org.bdinetwork.asr.backgroundtask.TaskState;
import org.bdinetwork.asr.backgroundtask.dto.BackgroundTaskFailedResp;
import org.bdinetwork.asr.backgroundtask.dto.TaskOutcomeResp;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/// A bulk import's commit runs under `bulkimport.transaction-timeout`, not the Quarkus default: a commit slower than
/// the timeout ends its task FAILED and persists nothing.
@QuarkusTest
@TestProfile(BulkImportTransactionTimeoutTest.OneSecondCommit.class)
@Tag("requires-database")
class BulkImportTransactionTimeoutTest {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    /// Gives the bulk-import commit a one-second transaction timeout.
    public static class OneSecondCommit implements QuarkusTestProfile {

        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("bulkimport.transaction-timeout", "PT1S");
        }
    }

    @Inject
    BulkImportService service;

    @Inject
    BackgroundTasks backgroundTasks;

    @Inject
    FakeApplicantAccountProvisioner provisioner;

    @Inject
    OnboardingFixtures fixtures;

    @Test
    void commit_slowerThanTheTransactionTimeout_endsFailedPersistingNothing() {
        var admin = UUID.randomUUID();
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var checked = service.checkRows(List.of(new ImportRow(2, Map.of("naam", "Slow " + kvk + " B.V.", "kvk", kvk,
                "contact e-mail", "slow-" + kvk + "@acme.example", "contact volledige naam", "Sam Slow"))));
        provisioner.setProvisioningDelay(Duration.ofSeconds(2));
        try {
            var id = backgroundTasks.start(TaskKind.BULK_IMPORT, "slow.xlsx", 1, admin,
                    () -> service.commitAsTask(checked, admin));

            var task = await().atMost(Duration.ofSeconds(30)).until(
                    () -> backgroundTasks.visibleTo(admin).stream().filter(listed -> listed.id().equals(id))
                            .findFirst().filter(listed -> listed.state() != TaskState.RUNNING).orElse(null),
                    listed -> listed != null);

            assertThat(task.state()).isEqualTo(TaskState.FAILED);
            assertThat(task.outcome()).isNotNull().extracting(TaskOutcomeResp::key)
                    .isEqualTo(BackgroundTaskFailedResp.KEY);
        } finally {
            provisioner.setProvisioningDelay(Duration.ZERO);
        }
        assertThat(fixtures.requestCountFor(new IdentifierUri(SCHEME_0106, kvk))).isZero();
    }
}
