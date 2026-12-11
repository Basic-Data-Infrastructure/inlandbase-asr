package org.bdinetwork.asr.onboarding;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Response;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.onboarding.dto.RecordJudgementReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.EnumSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.awaitility.Awaitility.await;

import io.quarkus.test.junit.QuarkusTest;

/// The database's own guard on "at most one live `AdminJudgement` per judgement attribute",
/// `uq_evidence_live_judgement`, proven with plain SQL so no application check stands in front of it, and the
/// application's single retry in `recordJudgement` answering a race lost to that guard with the same 409 a sequential
/// second verdict gets.
///
/// @implNote `dataSource` is an `Instance<...>` for the reason [LegalEntityIdentifierOnboardingRequestFkTest] gives.
@QuarkusTest
@Tag("requires-database")
class LiveJudgementGuardIT {

    private static final UUID ADMIN_SUB = UUID.fromString("8f1a0b2c-3d4e-5f60-8712-93a4b5c6d7e8");

    private static final String CHECK_ID = "register.manual-judgement";

    private static final String UNIQUE_VIOLATION = "23505";

    private static final String GUARD = "uq_evidence_live_judgement";

    @Inject
    Instance<DataSource> dataSource;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingJudgements judgements;

    /// The ways a verdict stops being live, each with the update that retires it and the one that makes it live again.
    enum Retirement {
        EXPIRED("update evidence set validation_status = 'Expired' where evidence_id = ?",
                "update evidence set validation_status = 'Approved' where evidence_id = ?"),
        SUPERSEDED("update evidence set superseded_at = now() where evidence_id = ?",
                "update evidence set superseded_at = null where evidence_id = ?"),
        EVIDENCE_DELETED("update evidence set is_deleted = true where evidence_id = ?",
                "update evidence set is_deleted = false where evidence_id = ?"),
        ATTESTATION_DELETED("update attestation set is_deleted = true where evidence_id = ?",
                "update attestation set is_deleted = false where evidence_id = ?");

        final String retire;
        final String revive;

        Retirement(String retire, String revive) {
            this.retire = retire;
            this.revive = revive;
        }
    }

    /// A first live verdict, recorded through the application, and the judgement attribute it hangs on.
    private record FirstVerdict(UUID requestId, UUID evidenceId, UUID attributeId) {
    }

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @Test
    void aSecondLiveVerdictOnOneAttribute_isRejectedByTheGuard() throws Exception {
        var first = recordFirstVerdict();

        try (var connection = dataSource.get().getConnection()) {
            assertThatThrownBy(() -> insertVerdictAndCommit(connection, first.attributeId()))
                    .satisfies(LiveJudgementGuardIT::isGuardViolation);
        }
    }

    @ParameterizedTest
    @EnumSource(Retirement.class)
    void aSecondVerdict_isAcceptedOnceTheFirstIsRetired(Retirement retirement) throws Exception {
        var first = recordFirstVerdict();

        try (var connection = dataSource.get().getConnection()) {
            execute(connection, retirement.retire, first.evidenceId());
            assertThatCode(() -> insertVerdictAndCommit(connection, first.attributeId())).doesNotThrowAnyException();
        }
    }

    @ParameterizedTest
    @EnumSource(Retirement.class)
    void reviving_aRetiredVerdictBesideALiveOne_isRejectedByTheGuard(Retirement retirement) throws Exception {
        var first = recordFirstVerdict();

        try (var connection = dataSource.get().getConnection()) {
            execute(connection, retirement.retire, first.evidenceId());
            insertVerdictAndCommit(connection, first.attributeId());

            assertThatThrownBy(() -> execute(connection, retirement.revive, first.evidenceId()))
                    .satisfies(LiveJudgementGuardIT::isGuardViolation);
        }
    }

    /// Two writers insert a verdict on one attribute at the same time. The guard locks the attribute before it counts,
    /// so the second writer waits on the first one's open transaction and, once that commits, counts its verdict.
    @Test
    void twoConcurrentVerdictsOnOneAttribute_theSecondWaitsForTheFirstAndIsRejected() throws Exception {
        var first = recordFirstVerdict();
        judgements.expireJudgement(first.requestId(), CHECK_ID, "Superseded by a newer finding", new Actor(ADMIN_SUB));

        try (var writerA = dataSource.get().getConnection();
                var writerB = dataSource.get().getConnection();
                var observer = dataSource.get().getConnection()) {
            writerA.setAutoCommit(false);
            insertVerdict(writerA, first.attributeId());

            int backendB = backendPid(writerB);
            var insertB = CompletableFuture.runAsync(() -> {
                try {
                    insertVerdictAndCommit(writerB, first.attributeId());
                } catch (SQLException rejected) {
                    throw new CompletionException(rejected);
                }
            });

            await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(50))
                    .until(() -> waitsOnALock(observer, backendB));
            writerA.commit();

            assertThatThrownBy(() -> insertB.get(10, TimeUnit.SECONDS))
                    .satisfies(thrown -> isGuardViolation(sqlExceptionIn(thrown)));
        }
    }

    /// The application's insert loses to a verdict committed while it waited on the attribute's lock. Its single retry
    /// finds that verdict and answers with the 409 a sequential second recording gets, and the winner's verdict stays
    /// the only live one.
    @Test
    void recordJudgement_losingToAConcurrentVerdict_retriesIntoTheSequential409() throws Exception {
        var first = recordFirstVerdict();
        judgements.expireJudgement(first.requestId(), CHECK_ID, "Superseded by a newer finding", new Actor(ADMIN_SUB));
        var approve = new RecordJudgementReq(Verdict.Approved, "Verified by phone, again.", null);

        // The executor is declared first so it closes last: closing the winner first ends its transaction, which
        // releases a loser still blocked on it when an assertion fails, and the executor's close can then finish.
        try (var loserThread = Executors.newSingleThreadExecutor();
                var winner = dataSource.get().getConnection();
                var observer = dataSource.get().getConnection()) {
            winner.setAutoCommit(false);
            var winnerEvidenceId = insertVerdict(winner, first.attributeId());
            var winnerPid = backendPid(winner);

            var loser = CompletableFuture.supplyAsync(
                    () -> judgements.recordJudgement(first.requestId(), CHECK_ID, new Actor(ADMIN_SUB), approve),
                    loserThread);

            await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(50))
                    .until(() -> aBackendIsBlockedBy(observer, winnerPid));
            winner.commit();

            var sequential = catchThrowable(
                    () -> judgements.recordJudgement(first.requestId(), CHECK_ID, new Actor(ADMIN_SUB), approve));
            assertThat(sequential).satisfies(LiveJudgementGuardIT::isConflict);

            assertThatThrownBy(() -> loser.get(10, TimeUnit.SECONDS))
                    .isInstanceOf(ExecutionException.class)
                    .cause()
                    .satisfies(LiveJudgementGuardIT::isConflict)
                    .hasMessage(sequential.getMessage());
            assertThat(liveVerdictsOn(observer, first.attributeId())).containsExactly(winnerEvidenceId);
        }
    }

    private FirstVerdict recordFirstVerdict() throws SQLException {
        var requestId = fixtures.aRequest().country("ZZ").in(OnboardingRequest.Status.NeedsReview).id;
        var evidenceId = judgements.recordJudgement(requestId, CHECK_ID, new Actor(ADMIN_SUB),
                new RecordJudgementReq(Verdict.Approved, "Verified by phone.", null))
                .evidenceId();
        try (var connection = dataSource.get().getConnection();
                var query = connection.prepareStatement(
                        "select onboarding_decision_attribute_id from attestation where evidence_id = ?")) {
            query.setObject(1, evidenceId);
            try (var rows = query.executeQuery()) {
                assertThat(rows.next()).as("the recorded verdict attests its judgement attribute").isTrue();
                return new FirstVerdict(requestId, evidenceId, rows.getObject(1, UUID.class));
            }
        }
    }

    private static void insertVerdictAndCommit(Connection connection, UUID attributeId) throws SQLException {
        connection.setAutoCommit(false);
        try {
            insertVerdict(connection, attributeId);
            connection.commit();
        } catch (SQLException rejected) {
            connection.rollback();
            throw rejected;
        } finally {
            connection.setAutoCommit(true);
        }
    }

    private static UUID insertVerdict(Connection connection, UUID attributeId) throws SQLException {
        var evidenceId = UUID.randomUUID();
        try (var evidence = connection.prepareStatement("""
                insert into evidence (evidence_id, validation_status, created_at, is_deleted, source, type, reason)
                values (?, 'Approved', now(), false, 'ByAdmin', 'AdminJudgement', 'A second verdict.')""");
                var attestation = connection.prepareStatement("""
                        insert into attestation (attestation_id, evidence_id, onboarding_decision_attribute_id,
                                                 attestation_type, created_at, is_deleted)
                        values (?, ?, ?, 'judged', now(), false)""")) {
            evidence.setObject(1, evidenceId);
            evidence.executeUpdate();
            attestation.setObject(1, UUID.randomUUID());
            attestation.setObject(2, evidenceId);
            attestation.setObject(3, attributeId);
            attestation.executeUpdate();
        }
        return evidenceId;
    }

    private static void execute(Connection connection, String sql, UUID evidenceId) throws SQLException {
        try (var statement = connection.prepareStatement(sql)) {
            statement.setObject(1, evidenceId);
            statement.executeUpdate();
        }
    }

    private static int backendPid(Connection connection) throws SQLException {
        try (var statement = connection.createStatement();
                var rows = statement.executeQuery("select pg_backend_pid()")) {
            rows.next();
            return rows.getInt(1);
        }
    }

    private static boolean waitsOnALock(Connection observer, int backendPid) throws SQLException {
        try (var query = observer
                .prepareStatement("select wait_event_type from pg_stat_activity where pid = ?")) {
            query.setInt(1, backendPid);
            try (var rows = query.executeQuery()) {
                return rows.next() && "Lock".equals(rows.getString(1));
            }
        }
    }

    /// Returns whether some backend is waiting on a lock that `blockerPid` holds right now.
    private static boolean aBackendIsBlockedBy(Connection observer, int blockerPid) throws SQLException {
        try (var query = observer.prepareStatement(
                "select 1 from pg_stat_activity where ? = any (pg_blocking_pids(pid))")) {
            query.setInt(1, blockerPid);
            try (var rows = query.executeQuery()) {
                return rows.next();
            }
        }
    }

    /// Returns the ids of the live `AdminJudgement` verdicts attesting `attributeId`.
    private static List<UUID> liveVerdictsOn(Connection connection, UUID attributeId) throws SQLException {
        try (var query = connection.prepareStatement("""
                select e.evidence_id from evidence e join attestation a on a.evidence_id = e.evidence_id
                where a.onboarding_decision_attribute_id = ? and e.type = 'AdminJudgement'
                  and e.validation_status <> 'Expired' and e.superseded_at is null
                  and not e.is_deleted and not a.is_deleted""")) {
            query.setObject(1, attributeId);
            try (var rows = query.executeQuery()) {
                var ids = new ArrayList<UUID>();
                while (rows.next()) {
                    ids.add(rows.getObject(1, UUID.class));
                }
                return ids;
            }
        }
    }

    /// Returns the first [SQLException] in `thrown`'s cause chain, or `thrown` itself when there is none.
    private static Throwable sqlExceptionIn(Throwable thrown) {
        for (Throwable cause = thrown; cause != null; cause = cause.getCause()) {
            if (cause instanceof SQLException) {
                return cause;
            }
        }
        return thrown;
    }

    private static void isConflict(Throwable thrown) {
        assertThat(thrown).isInstanceOfSatisfying(WebApplicationException.class, conflict -> assertThat(
                conflict.getResponse().getStatus()).isEqualTo(Response.Status.CONFLICT.getStatusCode()));
    }

    private static void isGuardViolation(Throwable thrown) {
        assertThat(thrown).isInstanceOfSatisfying(SQLException.class, violation -> {
            assertThat(violation.getSQLState()).isEqualTo(UNIQUE_VIOLATION);
            assertThat(violation.getMessage()).contains(GUARD);
        });
    }
}
