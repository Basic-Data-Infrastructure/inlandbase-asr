package org.bdinetwork.asr.deployment;

import java.io.IOException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.testsupport.LiquibaseTestResources;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.startupcheck.StartupCheckStrategy;
import org.testcontainers.containers.wait.strategy.Wait;

import com.github.dockerjava.api.DockerClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/// Proves the backend image applies the schema on its own: started in Quarkus init-and-exit mode with the prod context,
/// it migrates an empty database, exits, and leaves no dev demo seed behind. A database migrated by `liquibase update`
/// over the same changelog tree is recognised by the backend image. Its one transitional `runAlways` LEI rewrite is
/// re-evaluated; all other changesets remain recorded under the same logical filenames.
///
/// Needs the Jib-built image, so the dedicated `verify-backend-image-migration` failsafe execution is active only under
/// `-Pimages`, the profile that builds it. When enabled the class FAILS if the image is absent — it never skips. Plain
/// JUnit with Testcontainers: no Quarkus boot.
class BackendImageMigrationIT {

    private static final String BACKEND_IMAGE = requiredProperty("asr.backend.image");
    private static final String LIQUIBASE_CLI_IMAGE = "liquibase/liquibase:4.33";
    private static final String POSTGRES_IMAGE = "postgres:17";
    private static final String DATABASE = "asr";
    private static final String PASSWORD = "migration-it";
    private static final String CHANGELOG_FILE = "db/changelog/changelog-master.yaml";
    private static final String RUN_ALWAYS_LEI_CHANGESET = "Running Changeset: "
            + "db/changelog/bdi-core/024-lei-scheme-rewrite.yaml::core-024-lei-scheme-iso6523-0199::COMP-2339"; // ticket-tag-ok: Liquibase author
    private static final String DEV_SEED_CHANGESET_ID = "dev-demo-seed";

    private Network network;
    private GenericContainer<?> postgres;
    private LiquibaseTestResources resources;

    @BeforeEach
    void startPostgres() throws IOException {
        network = Network.newNetwork();
        postgres = new GenericContainer<>(POSTGRES_IMAGE).withNetwork(network).withNetworkAliases("postgres")
                .withEnv("POSTGRES_PASSWORD", PASSWORD).withEnv("POSTGRES_DB", DATABASE).withExposedPorts(5432)
                .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2)
                        .withStartupTimeout(Duration.ofMinutes(2)));
        postgres.start();
        resources = LiquibaseTestResources.create();
    }

    @AfterEach
    void stopContainers() throws IOException {
        resources.close();
        postgres.stop();
        network.close();
    }

    @Test
    void backendImage_afterLiquibaseCliMigration_rerunsOnlyTheRunAlwaysLeiRewrite() throws SQLException {
        var cli = runToCompletion(liquibaseCli(CHANGELOG_FILE));
        assertThat(cli.exitCode()).as("liquibase CLI run:%n%s", cli.logs()).isZero();
        var rowsBefore = changelogFilenames();
        assertThat(rowsBefore).as("the CLI run applied the changelog").isNotEmpty();

        var backend = runToCompletion(backendInitAndExit());

        assertThat(backend.exitCode()).as("backend init-and-exit run:%n%s", backend.logs()).isZero();
        assertThat(backend.logs()).as("only the transitional runAlways LEI changeset is re-evaluated")
                .contains(RUN_ALWAYS_LEI_CHANGESET).containsPattern("Run:\\s+1\\b");
        assertThat(changelogFilenames()).as("DATABASECHANGELOG entries keep their logical filenames")
                .containsExactlyInAnyOrderElementsOf(rowsBefore);
    }

    @Test
    void backendImage_onEmptyDatabase_appliesFullChangelogUnderProdContextWithoutDevSeed() throws SQLException {
        var backend = runToCompletion(backendInitAndExit());

        assertThat(backend.exitCode()).as("backend init-and-exit run:%n%s", backend.logs()).isZero();
        assertThat(changelogFilenames()).as("the full changelog was applied").hasSizeGreaterThan(50);
        assertThat(scalar("SELECT count(*) FROM databasechangelog WHERE id = '" + DEV_SEED_CHANGESET_ID + "'"))
                .as("the dev demo seed changeset was not applied").isZero();
        assertThat(scalar("SELECT (SELECT count(*) FROM participant) + (SELECT count(*) FROM system)"
                + " + (SELECT count(*) FROM onboarding_request)")).as("no dev demo seed rows").isZero();
    }

    private GenericContainer<?> liquibaseCli(String changelogFile) {
        return new GenericContainer<>(LIQUIBASE_CLI_IMAGE).withNetwork(network)
                .withFileSystemBind(resources.root().toString(), "/liquibase/changelog")
                .withEnv("LIQUIBASE_SEARCH_PATH", "/liquibase/changelog")
                .withCommand("update", "--url=jdbc:postgresql://postgres:5432/" + DATABASE, "--username=postgres",
                        "--password=" + PASSWORD, "--changelog-file=" + changelogFile, "--contexts=prod");
    }

    private GenericContainer<?> backendInitAndExit() {
        // The prod configuration has no default for these two; they are inert during a migration.
        return new GenericContainer<>(BACKEND_IMAGE).withNetwork(network).withEnv("QUARKUS_INIT_AND_EXIT", "true")
                .withEnv("QUARKUS_LIQUIBASE_MIGRATE_AT_START", "true")
                .withEnv("QUARKUS_DATASOURCE_JDBC_URL", "jdbc:postgresql://postgres:5432/" + DATABASE)
                .withEnv("QUARKUS_DATASOURCE_USERNAME", "postgres").withEnv("QUARKUS_DATASOURCE_PASSWORD", PASSWORD)
                .withEnv("ASR_ADMIN_REALM_ADMIN_CLIENT_CLIENT_SECRET", "unused-during-migration")
                .withEnv("ASR_ONBOARDING_PARTICIPANT_PORTAL_BASE_URI", "http://unused-during-migration.invalid");
    }

    /// Reads a required system property, failing with the profile to activate when it is absent.
    private static String requiredProperty(String name) {
        var value = System.getProperty(name);
        if (value == null || value.isBlank()) {
            throw new IllegalStateException("System property " + name + " is not set; run under -Pimages");
        }
        return value;
    }

    /// Runs a one-shot container to its exit and returns the exit code with the full log. A missing image makes the
    /// start fail with the pull error, which fails the test — the IT never skips. The startup check accepts any state so
    /// that a fast non-zero exit reaches the assertions with its log instead of surfacing as a launch failure.
    private static Completed runToCompletion(GenericContainer<?> container) {
        container.withStartupCheckStrategy(new StartupCheckStrategy() {
            @Override
            public StartupStatus checkStartupState(DockerClient dockerClient, String containerId) {
                return StartupStatus.SUCCESSFUL;
            }
        });
        container.start();
        try {
            await().atMost(Duration.ofMinutes(5)).until(() -> !container.isRunning());
            var exitCode = container.getDockerClient().inspectContainerCmd(container.getContainerId()).exec().getState()
                    .getExitCodeLong();
            return new Completed(exitCode == null ? -1 : exitCode.intValue(), container.getLogs());
        } finally {
            container.stop();
        }
    }

    private List<String> changelogFilenames() throws SQLException {
        try (var connection = connect();
                var statement = connection.createStatement();
                var rows = statement.executeQuery("SELECT filename FROM databasechangelog")) {
            var filenames = new ArrayList<String>();
            while (rows.next()) {
                filenames.add(rows.getString(1));
            }
            return filenames;
        }
    }

    private long scalar(String sql) throws SQLException {
        try (var connection = connect();
                var statement = connection.createStatement();
                var rows = statement.executeQuery(sql)) {
            rows.next();
            return rows.getLong(1);
        }
    }

    private Connection connect() throws SQLException {
        return DriverManager.getConnection(
                "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/" + DATABASE,
                "postgres", PASSWORD);
    }

    private record Completed(int exitCode, String logs) {
    }
}
