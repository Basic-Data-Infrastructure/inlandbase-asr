package org.bdinetwork.asr;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins how the `database-integration-tests` failsafe execution selects tests: wildcard `<include>`s filtered by
/// `<groups>requires-database</groups>`, never a hand-maintained class list. A class list reopens the masking hole where
/// a tagged class missing from it runs nowhere while `verify` stays green (it did, three times, before the list was
/// removed). It also pins the exclusion of the opt-in `keycloak-config-cli-spike` group, on the execution and in the
/// `ci-skip-browser-e2e` profile, whose `<excludedGroups>` replaces the base value. Tag placement itself is guarded by
/// the ArchUnit rules in [TestConventionTest].
class DatabaseTierSelectionTest {

    private static final Path POM = ModuleFiles.at("pom.xml");

    /// An `<include>` entry inside the execution; group 1 is the pattern.
    private static final Pattern INCLUDE_ENTRY = Pattern.compile("<include>([^<]+)</include>");

    @Test
    @DisplayName("db failsafe execution selects by wildcard include + requires-database group, not a class list")
    void databaseExecution_selectsByTagAlone() {
        String execution = databaseIntegrationTestsExecution();

        assertThat(includeEntries(execution))
                .as("The database-integration-tests execution must offer every test class via the two wildcards "
                        + "and let <groups> select by tag. A concrete class name here is the return of the "
                        + "hand-maintained list that silently masked unlisted @Tag(\"requires-database\") tests.")
                .containsExactlyInAnyOrder("**/*Test.java", "**/*IT.java");

        assertThat(execution)
                .as("Without <groups>requires-database</groups> the wildcards would boot every test class "
                        + "in this execution, DB-tagged or not, doubling the surefire tier under Docker.")
                .contains("<groups>requires-database</groups>");
    }

    @Test
    @DisplayName("db failsafe execution excludes the opt-in keycloak-config-cli-spike group")
    void databaseExecution_excludesTheOptInSpike() {
        assertThat(databaseIntegrationTestsExecution())
                .as("KeycloakConfigCliSpikeIT is opt-in (-Pkeycloak-config-cli-spike); without this exclusion a "
                        + "plain verify runs it and pulls a third-party image.")
                .contains("<excludedGroups>keycloak-config-cli-spike</excludedGroups>");
    }

    @Test
    @DisplayName("ci-skip-browser-e2e keeps the spike exclusion its <excludedGroups> override would otherwise drop")
    void ciSkipBrowserProfile_repeatsTheSpikeExclusion() {
        String pom = readPom();
        int profile = pom.indexOf("<id>ci-skip-browser-e2e</id>");
        assertThat(profile).as("pom.xml no longer has a `ci-skip-browser-e2e` profile.").isNotNegative();
        String override = pom.substring(profile, pom.indexOf("</profile>", profile));

        assertThat(override)
                .as("A profile's <excludedGroups> replaces the base value, so the CI build job would run the "
                        + "opt-in spike again unless the profile repeats its tag next to browser-e2e.")
                .contains("<excludedGroups>browser-e2e,keycloak-config-cli-spike</excludedGroups>");
    }

    private static List<String> includeEntries(String execution) {
        Matcher matcher = INCLUDE_ENTRY.matcher(execution);
        var entries = new ArrayList<String>();
        while (matcher.find()) {
            entries.add(matcher.group(1));
        }
        return List.copyOf(entries);
    }

    private static String databaseIntegrationTestsExecution() {
        String pom = readPom();
        int start = pom.indexOf("<id>database-integration-tests</id>");
        assertThat(start).as("pom.xml no longer has a `database-integration-tests` failsafe execution — this guard's "
                + "assumption about how DB tests run is stale and must be revisited.").isNotNegative();
        return pom.substring(start, pom.indexOf("</execution>", start));
    }

    private static String readPom() {
        try {
            return Files.readString(POM);
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read " + POM.toAbsolutePath()
                    + " — the DB-tier-selection guard reads it from the module directory, "
                    + "which ModuleFiles resolves independently of the working directory.", e);
        }
    }
}
