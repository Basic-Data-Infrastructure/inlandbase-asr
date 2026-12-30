package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.LinkedHashMap;
import java.util.Map;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;

import static org.assertj.core.api.Assertions.assertThat;

/// The local copies of the Participant Realm and the Admin Realm carry the account lockout values decided in COMP-2107:
/// the fifth wrong password locks the account for 15 minutes, and no number of failures locks it permanently.
///
/// `maxDeltaTimeSeconds` is 899 on purpose, one second under the 900 of the lock. Keycloak rounds the end of a lock down
/// to a whole second, so with equal values a failure just after a lock could still count towards the old total and lock
/// the account again.
///
/// @implNote The deployed environments' realm files live in another repository, which checks its own copies.
class AccountLockoutRealmFilesTest {

    private static final Map<String, String> LOCKOUT = Map.ofEntries(
            Map.entry("bruteForceProtected", "true"),
            Map.entry("permanentLockout", "false"),
            Map.entry("maxTemporaryLockouts", "0"),
            Map.entry("bruteForceStrategy", "MULTIPLE"),
            Map.entry("failureFactor", "5"),
            Map.entry("waitIncrementSeconds", "900"),
            Map.entry("maxFailureWaitSeconds", "900"),
            Map.entry("maxDeltaTimeSeconds", "899"),
            Map.entry("quickLoginCheckMilliSeconds", "1000"),
            Map.entry("minimumQuickLoginWaitSeconds", "60"),
            Map.entry("maxSecondaryAuthFailures", "0"));

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final ObjectMapper YAML = new ObjectMapper(new YAMLFactory());

    @ParameterizedTest
    @ValueSource(strings = {
            "src/dev-services/keycloak/asr-participant-realm.json",
            "src/dev-services/keycloak/asr-admin-realm.json",
            "../keycloak/realms/asr-participant.yaml",
            "../keycloak/realms/asr-admin.yaml" })
    void theRealm_locksAnAccountForFifteenMinutesAfterFiveFailures(String file) {
        var realm = read(file);

        var actual = new LinkedHashMap<String, String>();
        LOCKOUT.keySet().forEach(setting -> actual.put(setting, realm.path(setting).asText("absent")));

        assertThat(actual).as("account lockout in %s", file).containsExactlyInAnyOrderEntriesOf(LOCKOUT);
    }

    private static JsonNode read(String file) {
        try {
            return (file.endsWith(".yaml") ? YAML : JSON).readTree(ModuleFiles.at(file).toFile());
        } catch (IOException unreadable) {
            throw new UncheckedIOException("Cannot read " + file, unreadable);
        }
    }
}
