package org.bdinetwork.asr.onboarding;

import java.sql.SQLException;
import java.time.Duration;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.sql.DataSource;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;

import org.bdinetwork.asr.config.Roles;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.bdinetwork.asr.onboarding.RowLocks.aBackendIsBlockedBy;
import static org.bdinetwork.asr.onboarding.RowLocks.backendPid;
import static org.bdinetwork.asr.onboarding.RowLocks.lockRequest;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;
import io.restassured.response.Response;

/// An admin's evidence verdict racing a close of its request. The verdict locks the request before it checks that the
/// request is open, so a close that commits first is seen and the verdict is refused, rather than landing on a request
/// that is already closed.
///
/// A raw JDBC transaction plays the close. It holds the request's row lock, moves the request to Declined uncommitted,
/// and commits only once the verdict is seen waiting on it.
///
/// @implNote `dataSource` is an `Instance<...>` for the reason [LegalEntityIdentifierOnboardingRequestFkTest] gives.
@QuarkusTest
@Tag("requires-database")
class EvidenceVerdictCloseRaceIT {

    private static final String PATH = "/v1/onboarding-requests";

    @Inject
    Instance<DataSource> dataSource;

    @Inject
    OnboardingFixtures fixtures;

    @BeforeEach
    void wipe() {
        fixtures.deleteAllOnboardingData();
    }

    @ParameterizedTest(name = "{0}")
    @ValueSource(strings = { "approve", "reject" })
    @TestSecurity(user = "anneke", roles = Roles.ASSOCIATION_ADMIN)
    void verdict_waitingOnACommittingDecline_isRefused_andLeavesTheEvidencePending(String verb) throws Exception {
        var seed = fixtures.aRequestWithDocument(UUID.randomUUID(), "extract.pdf", "extract");

        // The executor is declared first so it closes last: closing the holder first ends its transaction, which
        // releases a verdict still blocked on it when an assertion fails, and the executor's close can then finish.
        Response response;
        try (var verdictThread = Executors.newSingleThreadExecutor();
                var holder = dataSource.get().getConnection();
                var observer = dataSource.get().getConnection()) {
            holder.setAutoCommit(false);
            var holderPid = backendPid(holder);
            lockRequest(holder, seed.requestId());
            try (var decline = holder
                    .prepareStatement("update onboarding_request set status = 'Declined' where request_id = ?")) {
                decline.setObject(1, seed.requestId());
                decline.executeUpdate();
            }

            var verdict = CompletableFuture.supplyAsync(() -> given().contentType(ContentType.JSON)
                    .body("{\"reason\":\"Checked by the admin\"}").when()
                    .post(PATH + "/" + seed.requestId() + "/evidence/" + seed.evidenceId() + "/" + verb),
                    verdictThread);
            await().atMost(Duration.ofSeconds(10)).pollInterval(Duration.ofMillis(50))
                    .until(() -> aBackendIsBlockedBy(observer, holderPid));
            holder.commit();

            response = verdict.get(20, TimeUnit.SECONDS);
        }

        response.then().statusCode(409);
        assertThat(response.jsonPath().getString("type")).endsWith("not-editable");
        assertThat(storedEvidenceStatus(seed.evidenceId())).isEqualTo("Pending");
    }

    private String storedEvidenceStatus(UUID evidenceId) throws SQLException {
        try (var connection = dataSource.get().getConnection();
                var query = connection
                        .prepareStatement("select validation_status from evidence where evidence_id = ?")) {
            query.setObject(1, evidenceId);
            try (var rows = query.executeQuery()) {
                assertThat(rows.next()).as("the evidence row").isTrue();
                return rows.getString(1);
            }
        }
    }
}
