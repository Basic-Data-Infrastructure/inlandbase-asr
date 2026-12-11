package nl.ctn.asr.onboarding;

import java.io.ByteArrayInputStream;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.audit.AuditFixtures;
import org.bdinetwork.asr.backgroundtask.BackgroundTasks;
import org.bdinetwork.asr.backgroundtask.TaskKind;
import org.bdinetwork.asr.backgroundtask.TaskState;
import org.bdinetwork.asr.backgroundtask.dto.BackgroundTaskFailedResp;
import org.bdinetwork.asr.backgroundtask.dto.BackgroundTaskResp;
import org.bdinetwork.asr.backgroundtask.dto.TaskOutcomeResp;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.MockOnboardingRequestListener;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.participant.ParticipantFixtures;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import io.quarkus.security.identity.CurrentIdentityAssociation;
import io.quarkus.security.runtime.QuarkusPrincipal;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.quarkus.test.junit.QuarkusTest;
import nl.ctn.asr.onboarding.dto.BulkImportIdentityServiceUnavailableResp;
import nl.ctn.asr.onboarding.dto.BulkImportRowsRejectedResp;
import nl.ctn.asr.onboarding.dto.BulkImportSucceededResp;
import nl.ctn.asr.onboarding.dto.ImportRowErrorResp;

/// Tests of a bulk import's commit as a Background Task (TDR-CORE-0085): how each way a commit can end becomes the
/// task's outcome, that a failed commit persists nothing, and that the commit's audit records name the uploading admin.
///
/// @implNote No `@TestSecurity`: its identity is application-wide and visible on every thread, so the worker would act
///           as the admin whether or not the identity was restored. The admin is set on this test's own request context.
@QuarkusTest
@Tag("requires-database")
class BulkImportTaskTest {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    @Inject
    BulkImportService service;

    @Inject
    BackgroundTasks backgroundTasks;

    @Inject
    FakeApplicantAccountProvisioner provisioner;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    CurrentIdentityAssociation identities;

    @Inject
    ObjectMapper json;

    /// A row that passed the check but meets an active participant at commit — one that became a participant in between
    /// — fails the task with its row error as a parameter, the 400's field and column without its sentence.
    @Test
    void commit_rowBecameAnActiveParticipantAfterTheCheck_failsWithRowsRejectedPersistingNothing() {
        var admin = UUID.randomUUID();
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var checked = service.checkRows(List.of(row(2, kvk, "race-" + kvk + "@acme.example")));
        ParticipantFixtures.anActiveParticipantHolding(new IdentifierUri(SCHEME_0106, kvk));
        var provisioningBefore = provisioner.createOrInviteCalls();

        var task = runAsTask(admin, checked);

        assertThat(task.state()).isEqualTo(TaskState.FAILED);
        assertThat(json.convertValue(task.outcome(), BulkImportRowsRejectedResp.class))
                .isEqualTo(new BulkImportRowsRejectedResp(List.of(new ImportRowErrorResp("row[2].identifiers",
                        "onboarding.request.activeParticipantExists", "KVK", Map.of("identifier", kvk)))));
        assertThat(json.valueToTree(task.outcome()).path("key").asText()).isEqualTo(BulkImportRowsRejectedResp.KEY);
        assertThat(fixtures.requestCountFor(new IdentifierUri(SCHEME_0106, kvk))).isZero();
        // the in-transaction gate refused before any account was provisioned, so none is left behind
        assertThat(provisioner.createOrInviteCalls()).isEqualTo(provisioningBefore);
    }

    /// Keycloak going down between the check and the commit fails the task as the identity service's failure.
    @Test
    void commit_keycloakDownAtCommit_failsWithIdentityServiceUnavailable() {
        var admin = UUID.randomUUID();
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var checked = service.checkRows(List.of(row(2, kvk, "down-" + kvk + "@acme.example")));
        provisioner.setLive(false);
        BackgroundTaskResp task;
        try {
            task = runAsTask(admin, checked);
        } finally {
            provisioner.setLive(true);
        }

        assertThat(task.state()).isEqualTo(TaskState.FAILED);
        assertThat(outcomeJson(task)).isEqualTo(outcomeJson(new BulkImportIdentityServiceUnavailableResp()));
        assertThat(fixtures.requestCountFor(new IdentifierUri(SCHEME_0106, kvk))).isZero();
    }

    /// An account Keycloak would not provision fails the task as the identity service's failure, carrying nothing of it
    /// — not the email the failing row names, not the exception's text — and the accounts the batch minted are deleted.
    @Test
    void commit_provisioningFailsMidBatch_failsWithIdentityServiceUnavailableAndDeletesMintedAccounts() {
        var admin = UUID.randomUUID();
        var good = OnboardingFixtures.uniqueKvkNumber();
        var failing = OnboardingFixtures.uniqueKvkNumber();
        var checked = service.checkRows(List.of(row(2, good, "minted-" + good + "@acme.example"),
                row(3, failing, FakeApplicantAccountProvisioner.FAILING_EMAIL)));
        var deletedBefore = provisioner.deletedSubs().size();

        var task = runAsTask(admin, checked);

        assertThat(task.state()).isEqualTo(TaskState.FAILED);
        assertThat(outcomeJson(task)).isEqualTo(outcomeJson(new BulkImportIdentityServiceUnavailableResp()));
        assertThat(fixtures.requestCountFor(new IdentifierUri(SCHEME_0106, good))).isZero();
        assertThat(provisioner.deletedSubs()).hasSize(deletedBefore + 1);
    }

    /// A failure that is not the identity service's — here an in-transaction observer throwing after every account was
    /// provisioned — ends the task under the generic key with no parameters, and the accounts the batch minted
    /// are deleted.
    @Test
    void commit_unexpectedFailure_failsWithTheGenericKeyAndDeletesMintedAccounts() {
        var admin = UUID.randomUUID();
        var good = OnboardingFixtures.uniqueKvkNumber();
        var failing = OnboardingFixtures.uniqueKvkNumber();
        var checked = service.checkRows(List.of(row(2, good, "minted-" + good + "@acme.example"),
                row(3, failing, MockOnboardingRequestListener.FAILING_EMAIL)));
        var deletedBefore = provisioner.deletedSubs().size();

        var task = runAsTask(admin, checked);

        assertThat(task.state()).isEqualTo(TaskState.FAILED);
        assertThat(outcomeJson(task)).isEqualTo(outcomeJson(new BackgroundTaskFailedResp()));
        assertThat(fixtures.requestCountFor(new IdentifierUri(SCHEME_0106, good))).isZero();
        assertThat(fixtures.requestCountFor(new IdentifierUri(SCHEME_0106, failing))).isZero();
        assertThat(provisioner.deletedSubs()).hasSize(deletedBefore + 2);
    }

    /// The audit records the commit writes on the worker thread name the uploading admin and the role they acted under.
    @Test
    void importWorkbook_auditRecordsOfTheCommitCarryTheAdminAndTheirRole() {
        var admin = UUID.randomUUID();
        identities.setIdentity(QuarkusSecurityIdentity.builder().setPrincipal(new QuarkusPrincipal(admin.toString()))
                .addRole(Roles.ASSOCIATION_ADMIN).build());
        var kvk = OnboardingFixtures.uniqueKvkNumber();
        var sheet = BulkImportWorkbooks.templateShaped(List.of(BulkImportWorkbooks.row("Naam", "Audit " + kvk + " B.V.",
                "KVK", kvk, "Contact e-mail", "audit-" + kvk + "@acme.example", "Contact volledige naam",
                "Ada Audit")));

        var accepted = service.importWorkbook(new ByteArrayInputStream(sheet), "audit.xlsx", admin);
        var task = awaitFinished(admin, accepted.taskId());

        assertThat(task.state()).isEqualTo(TaskState.SUCCEEDED);
        var outcome = json.convertValue(task.outcome(), BulkImportSucceededResp.class);
        assertThat(outcome.created()).singleElement().satisfies(created -> {
            var byAdmin = AuditFixtures.actorsOf("OnboardingRequest", created.toString()).stream()
                    .filter(actor -> admin.toString().equals(actor.performedBy())).toList();
            assertThat(byAdmin).isNotEmpty()
                    .allSatisfy(actor -> assertThat(actor.actorRole()).isEqualTo(Roles.ASSOCIATION_ADMIN));
        });
    }

    /// The outcome as its owner's task list sends it, key included.
    private String outcomeJson(BackgroundTaskResp task) {
        return outcomeJson(Objects.requireNonNull(task.outcome()));
    }

    private String outcomeJson(TaskOutcomeResp outcome) {
        return json.valueToTree(outcome).toString();
    }

    private BackgroundTaskResp runAsTask(UUID admin, BulkImportService.CheckedImport checked) {
        var id = backgroundTasks.start(TaskKind.BULK_IMPORT, "task.xlsx", checked.total(), admin,
                () -> service.commitAsTask(checked, admin));
        return awaitFinished(admin, id);
    }

    private BackgroundTaskResp awaitFinished(UUID owner, UUID id) {
        return await().atMost(Duration.ofSeconds(30)).until(
                () -> backgroundTasks.visibleTo(owner).stream().filter(task -> task.id().equals(id)).findFirst()
                        .filter(task -> task.state() != TaskState.RUNNING).orElse(null),
                task -> task != null);
    }

    private static ImportRow row(int number, String kvk, String email) {
        return new ImportRow(number, Map.of("naam", "Acme " + kvk + " B.V.", "kvk", kvk, "contact e-mail", email,
                "contact volledige naam", "Alice Applicant"));
    }
}
