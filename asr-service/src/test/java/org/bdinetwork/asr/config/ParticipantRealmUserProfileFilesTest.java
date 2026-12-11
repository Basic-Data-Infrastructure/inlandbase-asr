package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.StreamSupport;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// No Participant Realm export requires a first name, so an account without one signs in without stopping on the
/// "Update account information" screen.
///
/// @implNote A realm import never updates a realm that already exists, so these files only reach a fresh realm; an
///           existing realm takes the change when it is redeployed.
class ParticipantRealmUserProfileFilesTest {

    private static final String PARTICIPANT_REALM = "asr-participant-realm.json";

    private static final ObjectMapper MAPPER = new ObjectMapper();

    static List<Path> participantRealmExports() throws IOException {
        var exports = new ArrayList<Path>();
        for (var directory : AdminRealmFilesTest.realmDirectories()) {
            exports.add(ModuleFiles.at(directory).resolve(PARTICIPANT_REALM));
        }
        return exports;
    }

    @ParameterizedTest
    @MethodSource("participantRealmExports")
    void noExport_requiresAFirstName(Path file) throws IOException {
        var profile = read(file).path("components").path("org.keycloak.userprofile.UserProfileProvider").path(0)
                .path("config").path("kc.user.profile.config").path(0).asText();
        var firstName = StreamSupport.stream(MAPPER.readTree(profile).path("attributes").spliterator(), false)
                .filter(attribute -> "firstName".equals(attribute.path("name").asText())).findFirst().orElseThrow();

        assertThat(firstName.has("required")).as("firstName required in %s", file).isFalse();
    }

    private static JsonNode read(Path file) {
        try {
            return MAPPER.readTree(file.toFile());
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
