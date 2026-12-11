package org.bdinetwork.asr.onboarding;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeLifecycleAction;
import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.bdinetwork.asr.onboarding.exceptions.ApprovalBlockedException;
import org.bdinetwork.asr.onboarding.exceptions.OnboardingNotEditableException;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.awaitility.Awaitility.await;
import static org.bdinetwork.asr.onboarding.RowLocks.aBackendIsBlockedBy;
import static org.bdinetwork.asr.onboarding.RowLocks.backendPid;
import static org.bdinetwork.asr.onboarding.RowLocks.lockRequest;

import io.quarkus.test.junit.QuarkusTest;

/// An admin's No on a declared decision racing the approve that fills the unanswered decisions to Yes. Both verbs lock
/// the onboarding request before they read its decision rows, so they run one after the other: whichever commits first,
/// a No that was answered never ends as Verified.
///
/// A raw JDBC transaction plays the verb that commits first. It holds the request's row lock, writes that verb's effect
/// uncommitted, and commits only once the application verb is seen waiting on it.
///
/// @implNote `dataSource` is an `Instance<...>` for the reason [LegalEntityIdentifierOnboardingRequestFkTest] gives.
@QuarkusTest
@Tag("requires-database")
class DecisionAnswerApproveRaceIT {

    private static final String COMPANY = "valid-registered-company";

    @Inject
    Instance<DataSource> dataSource;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingTransitions transitions;

    @Inject
    AttributeTransitions attributes;

    private final UUID applicant = UUID.randomUUID();

    private final Actor answeringAdmin = new Actor(UUID.randomUUID());

    private final Actor approvingAdmin = new Actor(UUID.randomUUID());

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    /// The No commits first. The approve, waiting on the request, then reads the answered row and is refused over it
    /// (TDR-CORE-0071), leaving the No standing.
    @Test
    void approve_waitingOnACommittingNo_isRefused_andLeavesTheNoStanding() throws Exception {
        var requestId = fixtures.aRequest().ownedBy(applicant).in(Status.NeedsReview).id;

        // The executor is declared first so it closes last: closing the holder first ends its transaction, which
        // releases a verb still blocked on it when an assertion fails, and the executor's close can then finish.
        try (var verbThread = Executors.newSingleThreadExecutor();
                var holder = dataSource.get().getConnection();
                var observer = dataSource.get().getConnection()) {
            holder.setAutoCommit(false);
            var holderPid = backendPid(holder);
            lockRequest(holder, requestId);
            answerNo(holder, requestId, COMPANY, answeringAdmin);

            var approve = CompletableFuture.runAsync(
                    () -> transitions.approve(requestId, approvingAdmin, OnboardingFixtures.APPROVE_WITH_REASON),
                    verbThread);
            await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(50))
                    .until(() -> aBackendIsBlockedBy(observer, holderPid));
            holder.commit();

            assertThatThrownBy(() -> approve.get(20, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class).cause()
                    .isInstanceOf(ApprovalBlockedException.class);
        }

        assertThat(fixtures.reload(requestId).status()).isEqualTo(Status.NeedsReview);
        assertThat(attributes.decisionAnswers(requestId)).containsEntry(COMPANY,
                AttributeWithEvidence.Status.Rejected);
        assertThat(fixtures.decisionAnswerAttribution(requestId, COMPANY).updatedBy())
                .isEqualTo(answeringAdmin.sub());
    }

    /// The approve commits first. The No, waiting on the request, then finds it Approved and is refused, so the filled
    /// Yes stays and the refused No is visible to its caller.
    @Test
    void no_waitingOnACommittingApprove_isRefused() throws Exception {
        var requestId = fixtures.aRequest().ownedBy(applicant).in(Status.NeedsReview).id;

        try (var verbThread = Executors.newSingleThreadExecutor();
                var holder = dataSource.get().getConnection();
                var observer = dataSource.get().getConnection()) {
            holder.setAutoCommit(false);
            var holderPid = backendPid(holder);
            lockRequest(holder, requestId);
            approveAndFill(holder, requestId, approvingAdmin);

            var answer = CompletableFuture.runAsync(() -> attributes.transitionDecision(requestId, COMPANY,
                    AttributeLifecycleAction.reject, null, answeringAdmin), verbThread);
            await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(50))
                    .until(() -> aBackendIsBlockedBy(observer, holderPid));
            holder.commit();

            assertThatThrownBy(() -> answer.get(20, TimeUnit.SECONDS)).isInstanceOf(ExecutionException.class).cause()
                    .isInstanceOf(OnboardingNotEditableException.class);
        }

        assertThat(attributes.decisionAnswers(requestId)).containsEntry(COMPANY,
                AttributeWithEvidence.Status.Verified);
        assertThat(fixtures.decisionAnswerAttribution(requestId, COMPANY).updatedBy())
                .isEqualTo(approvingAdmin.sub());
    }

    /// Writes what a committed No answer leaves: the decision's live row Rejected, attributed to `admin`.
    private static void answerNo(Connection holder, UUID requestId, String decisionId, Actor admin)
            throws SQLException {
        try (var update = holder.prepareStatement("""
                update onboarding_decision_attribute set validation_status = 'Rejected', updated_by = ?
                where onboarding_decision_attribute_id = (
                    select onboarding_decision_attribute_id from onboarding_request_decision_attribute
                    where onboarding_request_id = ? and type = ? and live and not is_judgement)""")) {
            update.setObject(1, admin.sub());
            update.setObject(2, requestId);
            update.setString(3, decisionId);
            assertThat(update.executeUpdate()).as("the decision's live row").isEqualTo(1);
        }
    }

    /// Writes what a committed approve leaves on the request and its decision rows: the request Approved and every
    /// still-Pending decision row Verified, attributed to `admin`.
    private static void approveAndFill(Connection holder, UUID requestId, Actor admin) throws SQLException {
        try (var approve = holder
                .prepareStatement("update onboarding_request set status = 'Approved' where request_id = ?");
                var fill = holder.prepareStatement("""
                        update onboarding_decision_attribute set validation_status = 'Verified', updated_by = ?
                        where validation_status = 'Pending' and onboarding_decision_attribute_id in (
                            select onboarding_decision_attribute_id from onboarding_request_decision_attribute
                            where onboarding_request_id = ? and live and not is_judgement)""")) {
            approve.setObject(1, requestId);
            approve.executeUpdate();
            fill.setObject(1, admin.sub());
            fill.setObject(2, requestId);
            assertThat(fill.executeUpdate()).as("the Pending rows submit opened").isPositive();
        }
    }
}
