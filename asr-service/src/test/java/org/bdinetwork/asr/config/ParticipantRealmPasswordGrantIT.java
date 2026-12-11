package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerProfile;
import org.bdinetwork.asr.testsupport.AuthorizationCodeLogin;
import org.bdinetwork.asr.testsupport.KeycloakScripts;
import org.bdinetwork.asr.testsupport.KeycloakScripts.ScriptRun;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.admin.client.resource.ClientResource;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// The Participant Realm Keycloak actually serves refuses the password grant on every client that used to offer it,
/// while the authorization code flow its users sign in through still works. A static check of the realm file cannot show
/// this: only the token endpoint shows what Keycloak does with the setting.
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class ParticipantRealmPasswordGrantIT {

    private static final String REALM = "asr-participant";

    /// A seeded user; seeded users' passwords equal their usernames in the dev realm.
    private static final String ARDA = "arda";

    private static final String DISABLE_SCRIPT = "../scripts/keycloak/disable-participant-realm-password-grants.sh";

    @Inject
    Keycloak keycloak;

    @SuppressWarnings("NullAway.Init") // Quarkus injects the config value before each test
    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    @ParameterizedTest
    @ValueSource(strings = { "admin-cli", "quarkus-app", "asr-service-admin",
            "system-00000000-0000-4000-8000-000000000e01", "system-00000000-0000-4000-8000-000000000e02" })
    void thePasswordGrant_isRefused(String clientId) throws Exception {
        var response = passwordGrant(clientId);

        assertThat(response.statusCode()).as("password grant on %s: %s", clientId, response.body()).isEqualTo(400);
        assertThat(response.body()).contains("unauthorized_client");
    }

    /// The flow that replaces the password grant still signs a seeded user in, through the same client.
    @Test
    void theAuthorizationCodeFlow_stillSignsTheUserIn() {
        var token = AuthorizationCodeLogin.accessToken(keycloak, keycloakServerUrl, REALM, "quarkus-app", "secret",
                ARDA,
                "openid");

        assertThat(token.split("\\.")).hasSize(3);
    }

    /// A live realm predates the realm-file change and a realm import never updates it, so the script is what reaches
    /// it: it turns the grant off wherever it is on, and a second run changes nothing.
    ///
    /// The realm is shared with the other tests of this class, so this one leaves it as it found it: the two clients it
    /// reopens go back to their earlier setting, and the script must have touched no other client. Otherwise a realm
    /// file that offers the grant would be repaired here and pass [#thePasswordGrant_isRefused] whenever it ran later.
    @Test
    void theDisableScript_turnsTheGrantOffOnALiveRealm_andIsIdempotent() throws Exception {
        var reopened = List.of("quarkus-app", "admin-cli");
        var before = new LinkedHashMap<String, Boolean>();
        reopened.forEach(clientId -> before.put(clientId,
                Boolean.TRUE.equals(client(clientId).toRepresentation().isDirectAccessGrantsEnabled())));
        try {
            reopened.forEach(clientId -> setPasswordGrant(clientId, true));

            var check = runDisableScript("--check");
            assertThat(check.exitCode()).as(check.output()).isEqualTo(3);
            assertThat(check.output()).contains("OFFERS   asr-participant/quarkus-app",
                    "OFFERS   asr-participant/admin-cli");
            assertThat(client("quarkus-app").toRepresentation().isDirectAccessGrantsEnabled())
                    .as("--check writes nothing").isTrue();

            var apply = runDisableScript();
            assertThat(apply.exitCode()).as(apply.output()).isZero();
            assertThat(apply.output().lines().filter(line -> line.startsWith("disabled ")))
                    .as("the script touches only the clients this test reopened")
                    .containsExactlyInAnyOrder(
                            "disabled asr-participant/quarkus-app no longer offers the password grant",
                            "disabled asr-participant/admin-cli no longer offers the password grant");
            for (var clientId : reopened) {
                assertThat(passwordGrant(clientId).statusCode()).as("password grant on %s after the script", clientId)
                        .isEqualTo(400);
            }

            var again = runDisableScript();
            assertThat(again.exitCode()).as(again.output()).isZero();
            assertThat(again.output()).doesNotContain("disabled");
            assertThat(runDisableScript("--check").exitCode()).isZero();
        } finally {
            before.forEach(this::setPasswordGrant);
        }
    }

    private HttpResponse<String> passwordGrant(String clientId) throws IOException, InterruptedException {
        var form = "grant_type=password&client_id=" + URLEncoder.encode(clientId, StandardCharsets.UTF_8)
                + "&client_secret=secret&username=" + ARDA + "&password=" + ARDA;
        try (var http = HttpClient.newHttpClient()) {
            return http.send(HttpRequest
                    .newBuilder(URI.create(keycloakServerUrl + "/realms/" + REALM + "/protocol/openid-connect/token"))
                    .header("Content-Type", "application/x-www-form-urlencoded")
                    .POST(HttpRequest.BodyPublishers.ofString(form)).build(), HttpResponse.BodyHandlers.ofString());
        }
    }

    private void setPasswordGrant(String clientId, boolean enabled) {
        var client = client(clientId);
        var representation = client.toRepresentation();
        representation.setDirectAccessGrantsEnabled(enabled);
        client.update(representation);
    }

    private ClientResource client(String clientId) {
        var clients = keycloak.realm(REALM).clients();
        return clients.get(clients.findByClientId(clientId).getFirst().getId());
    }

    private ScriptRun runDisableScript(String... arguments) throws IOException, InterruptedException {
        return KeycloakScripts.run(DISABLE_SCRIPT, Map.of("KEYCLOAK_URL", keycloakServerUrl, "KC_ADMIN_TOKEN",
                keycloak.tokenManager().getAccessTokenString()), List.of(arguments));
    }
}
