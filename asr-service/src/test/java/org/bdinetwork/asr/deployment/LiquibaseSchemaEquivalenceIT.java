package org.bdinetwork.asr.deployment;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.bdinetwork.asr.testsupport.LiquibaseTestResources;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.startupcheck.StartupCheckStrategy;
import org.testcontainers.containers.wait.strategy.Wait;

import com.github.dockerjava.api.DockerClient;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

/// Compares fresh databases built from the preserved legacy changelog and the modular classpath aggregate.
@Tag("requires-database")
class LiquibaseSchemaEquivalenceIT {

    private static final String LIQUIBASE_CLI_IMAGE = "liquibase/liquibase:4.33";
    private static final String POSTGRES_IMAGE = "postgres:17";
    private static final String LEGACY_DATABASE = "asr";
    private static final String MODULAR_DATABASE = "asr_modular";
    private static final String CORE_DATABASE = "asr_core";
    private static final String PASSWORD = "schema-equivalence-it";
    private static final String SEARCH_PATH = "/liquibase/changelog";
    /// Tables a marketplace plugin owns. The document tables are Core's: its own entities map them.
    private static final Set<String> PLUGIN_TABLES = Set.of("eherkenning_evidence");

    private Network network;
    private GenericContainer<?> postgres;
    private LiquibaseTestResources resources;

    @BeforeEach
    void startPostgresAndStageChangelogs() throws Exception {
        network = Network.newNetwork();
        postgres = new GenericContainer<>(POSTGRES_IMAGE).withNetwork(network).withNetworkAliases("postgres")
                .withEnv("POSTGRES_PASSWORD", PASSWORD).withEnv("POSTGRES_DB", LEGACY_DATABASE)
                .withExposedPorts(5432)
                .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n", 2)
                        .withStartupTimeout(Duration.ofMinutes(2)));
        postgres.start();
        resources = LiquibaseTestResources.create();
        createDatabase(MODULAR_DATABASE);
        createDatabase(CORE_DATABASE);
    }

    @AfterEach
    void stopContainersAndRemoveStagedResources() throws Exception {
        if (resources != null) {
            resources.close();
        }
        postgres.stop();
        network.close();
    }

    @Test
    void freshModularAssemblyMatchesLegacySchemaAndKeepsPluginTablesOutOfCore() throws SQLException {
        var legacyMigration = runToCompletion(
                liquibaseCli(LEGACY_DATABASE, "legacy-db-changelog/changelog-master.yaml"));
        assertThat(legacyMigration.exitCode()).as("legacy Liquibase run:%n%s", legacyMigration.logs()).isZero();

        var coreMigration = runToCompletion(liquibaseCli(CORE_DATABASE, "db/changelog/bdi-core/bdi-core-master.yaml"));
        assertThat(coreMigration.exitCode()).as("core-only Liquibase run:%n%s", coreMigration.logs()).isZero();

        var modularMigration = runToCompletion(liquibaseCli(MODULAR_DATABASE, "db/changelog/changelog-master.yaml"));
        assertThat(modularMigration.exitCode()).as("modular Liquibase run:%n%s", modularMigration.logs()).isZero();

        var legacy = schema(LEGACY_DATABASE);
        assertThat(schema(MODULAR_DATABASE)).as("tables, columns, constraints, indexes and triggers match")
                .isEqualTo(legacy);

        var expectedCoreTables = legacy.tables().stream().filter(table -> !PLUGIN_TABLES.contains(table)).toList();
        assertThat(schema(CORE_DATABASE).tables()).as("the core artifact does not create plugin-owned tables")
                .containsExactlyElementsOf(expectedCoreTables);
        assertThat(schema(CORE_DATABASE).tables()).contains("document_blob", "document_evidence");
        assertThat(schema(MODULAR_DATABASE).tables()).contains("document_blob", "document_evidence",
                "eherkenning_evidence");

        assertThat(referenceData(MODULAR_DATABASE)).isEqualTo(referenceData(LEGACY_DATABASE));
        assertThat(referenceData(MODULAR_DATABASE).get("document_type")).hasSize(6);
        assertThat(referenceData(MODULAR_DATABASE).get("document_type_attestation")).hasSize(8);
    }

    private GenericContainer<?> liquibaseCli(String database, String changelogFile) {
        return new GenericContainer<>(LIQUIBASE_CLI_IMAGE).withNetwork(network)
                .withFileSystemBind(resources.root().toString(), SEARCH_PATH)
                .withEnv("LIQUIBASE_SEARCH_PATH", SEARCH_PATH)
                .withCommand("update", "--url=jdbc:postgresql://postgres:5432/" + database, "--username=postgres",
                        "--password=" + PASSWORD, "--changelog-file=" + changelogFile, "--contexts=prod");
    }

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

    private void createDatabase(String database) throws SQLException {
        try (var connection = connect(LEGACY_DATABASE); var statement = connection.createStatement()) {
            statement.execute("CREATE DATABASE " + database);
        }
    }

    private Schema schema(String database) throws SQLException {
        return new Schema(
                rows(database, "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' "
                        + "AND table_type = 'BASE TABLE' AND table_name NOT IN ('databasechangelog', "
                        + "'databasechangeloglock') ORDER BY table_name"),
                rows(database, "SELECT table_name, ordinal_position, column_name, data_type, udt_name, is_nullable, "
                        + "column_default, character_maximum_length, numeric_precision, numeric_scale, datetime_precision "
                        + "FROM information_schema.columns WHERE table_schema = 'public' "
                        + "AND table_name NOT IN ('databasechangelog', 'databasechangeloglock') "
                        + "ORDER BY table_name, ordinal_position"),
                rows(database, "SELECT r.relname, c.conname, c.contype, pg_get_constraintdef(c.oid) "
                        + "FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid "
                        + "JOIN pg_namespace n ON n.oid = r.relnamespace "
                        + "WHERE n.nspname = 'public' AND r.relname NOT IN ('databasechangelog', "
                        + "'databasechangeloglock') ORDER BY r.relname, c.conname"),
                rows(database, "SELECT tablename, indexname, indexdef FROM pg_indexes "
                        + "WHERE schemaname = 'public' AND tablename NOT IN ('databasechangelog', "
                        + "'databasechangeloglock') ORDER BY tablename, indexname"),
                rows(database, "SELECT r.relname, t.tgname, pg_get_triggerdef(t.oid) "
                        + "FROM pg_trigger t JOIN pg_class r ON r.oid = t.tgrelid "
                        + "JOIN pg_namespace n ON n.oid = r.relnamespace "
                        + "WHERE n.nspname = 'public' AND NOT t.tgisinternal ORDER BY r.relname, t.tgname"),
                rows(database, "SELECT p.proname, pg_get_functiondef(p.oid) FROM pg_proc p "
                        + "JOIN pg_namespace n ON n.oid = p.pronamespace "
                        + "WHERE n.nspname = 'public' AND p.proname = 'guard_live_judgement' ORDER BY p.proname"));
    }

    private Map<String, List<String>> referenceData(String database) throws SQLException {
        return Map.of(
                "participant_profile_attribute_schema", rows(database,
                        "SELECT jsonb_build_array(attribute_key, label, value_type, closed, is_deleted)::text "
                                + "FROM participant_profile_attribute_schema ORDER BY attribute_key"),
                "document_type", rows(database,
                        "SELECT jsonb_build_array(document_type_id::text, code, name, expiry_policy, active, sort_order, "
                                + "is_deleted)::text FROM document_type ORDER BY code"),
                "document_type_attestation", rows(database,
                        "SELECT jsonb_build_array(rule_id::text, document_type_code, attestation_type, target_attribute, "
                                + "is_deleted)::text FROM document_type_attestation "
                                + "ORDER BY document_type_code, attestation_type, target_attribute"));
    }

    private List<String> rows(String database, String sql) throws SQLException {
        try (var connection = connect(database);
                var statement = connection.createStatement();
                var result = statement.executeQuery(sql)) {
            var values = new ArrayList<String>();
            var metadata = result.getMetaData();
            while (result.next()) {
                var columns = new ArrayList<String>();
                for (int column = 1; column <= metadata.getColumnCount(); column++) {
                    columns.add(result.getString(column) == null ? "<null>" : result.getString(column));
                }
                values.add(String.join("|", columns));
            }
            return values;
        }
    }

    private Connection connect(String database) throws SQLException {
        return DriverManager.getConnection(
                "jdbc:postgresql://" + postgres.getHost() + ":" + postgres.getMappedPort(5432) + "/" + database,
                "postgres", PASSWORD);
    }

    private record Schema(
            List<String> tables,
            List<String> columns,
            List<String> constraints,
            List<String> indexes,
            List<String> triggers,
            List<String> functions) {
    }

    private record Completed(int exitCode, String logs) {
    }
}
