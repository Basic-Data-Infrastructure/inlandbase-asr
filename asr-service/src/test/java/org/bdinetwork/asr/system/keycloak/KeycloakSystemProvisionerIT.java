package org.bdinetwork.asr.system.keycloak;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.stream.Collectors;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.DevSeedFixture;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerProfile;
import org.bdinetwork.asr.system.System;
import org.bdinetwork.asr.system.SystemRepository;
import org.bdinetwork.asr.system.internal.keycloak.KeycloakSystemProvisioner;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.ClientRepresentation;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class KeycloakSystemProvisionerIT {

    @Inject
    KeycloakSystemProvisioner provisioner;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    Keycloak keycloak;

    @Inject
    SystemRepository systemRepository;

    @Inject
    @ConfigProperty(name = "asr.system.keycloak.realm", defaultValue = "asr-participant")
    String realm;

    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    private static final ObjectMapper JSON = new ObjectMapper();

    @Test
    void createAndGetSecretAndDelete_worksAgainstLiveKeycloak() {
        var systemId = UUID.randomUUID();
        var name = "IT System";

        // 1. Create
        var keycloakId = provisioner.createClient(systemId, name);
        assertThat(keycloakId).isNotNull();

        try {
            // 2. Get Secret
            var secret = provisioner.getClientSecret(keycloakId);
            assertThat(secret).isNotNull().isNotEmpty();
        } finally {
            // 3. Delete
            provisioner.deleteClient(keycloakId);
        }
    }

    /// A system authenticates as itself with `client_credentials`; its client never mints a user's token by password.
    @Test
    void createClient_refusesThePasswordGrant() {
        var keycloakId = provisioner.createClient(UUID.randomUUID(), "IT No Password Grant");
        try {
            var client = keycloak.realm(realm).clients().get(keycloakId.toString()).toRepresentation();

            assertThat(client.isDirectAccessGrantsEnabled()).as("direct access grants on %s", client.getClientId())
                    .isFalse();
        } finally {
            provisioner.deleteClient(keycloakId);
        }
    }

    /// One bulk read answers enabled and disabled system clients alike, and leaves out a client Keycloak does not have.
    @Test
    void enabledFlags_reportsEnabledAndDisabledClients_andOmitsMissingOnes() {
        var enabledClient = provisioner.createClient(UUID.randomUUID(), "IT Enabled");
        var disabledClient = provisioner.createClient(UUID.randomUUID(), "IT Disabled");
        var missingClient = UUID.randomUUID();
        try {
            provisioner.suspend(disabledClient);

            var flags = provisioner.enabledFlags(List.of(enabledClient, disabledClient, missingClient));

            assertThat(flags).containsExactlyInAnyOrderEntriesOf(Map.of(enabledClient, true, disabledClient, false));
            assertThat(provisioner.enabledFlags(List.of(disabledClient)))
                    .containsExactly(Map.entry(disabledClient, false));
            assertThat(provisioner.enabledFlags(List.of(missingClient))).isEmpty();
        } finally {
            provisioner.deleteClient(enabledClient);
            provisioner.deleteClient(disabledClient);
        }
    }

    /// A client the bulk search does not return (here: one whose clientId lacks the system prefix; in production a page
    /// shifted by a concurrent create or delete) is still read directly, never reported missing and so archived.
    @Test
    void enabledFlags_readsDirectlyAClientTheBulkSearchMissed() {
        var unprefixed = new ClientRepresentation();
        unprefixed.setClientId("it-unprefixed-" + UUID.randomUUID());
        unprefixed.setEnabled(true);
        UUID unprefixedClient;
        try (var response = keycloak.realm(realm).clients().create(unprefixed)) {
            var path = response.getLocation().getPath();
            unprefixedClient = UUID.fromString(path.substring(path.lastIndexOf('/') + 1));
        }
        try {
            // Enough ids that the provisioner takes the bulk-search path rather than reading each one directly.
            var requested = new ArrayList<UUID>(List.of(unprefixedClient));
            for (int i = 0; i < 20; i++) {
                requested.add(UUID.randomUUID());
            }

            assertThat(provisioner.enabledFlags(requested)).containsExactly(Map.entry(unprefixedClient, true));
        } finally {
            provisioner.deleteClient(unprefixedClient);
        }
    }

    @Test
    void clientCredentialsGrant_mintsTokenWithLegalIdentifiersClaim() {
        var name = "M2M System";
        var identifier = "urn:iso6523:0106:98765432";

        // The claim is resolved live from asr-service's own data (COMP-470, ADR-00003) via the System.id embedded
        // in the Keycloak client id, so — unlike createAndGetSecretAndDelete_worksAgainstLiveKeycloak, which only
        // exercises the Keycloak side — this scenario needs a backing System row up front, with a Verified
        // identifier on its participant. Persisted in the same order SystemServiceImpl.create() uses in production
        // (DB row first, generating the id; the Keycloak client follows, keyed off that id); keycloakClientId is
        // left unset since nothing this test reads goes through it.
        var participantId = fixtures.persistParticipantWithVerifiedIdentifier(null, identifier);
        var systemId = QuarkusTransaction.requiringNew().call(() -> {
            var system = new System();
            system.participant = fixtures.reloadParticipant(participantId);
            system.name = name;
            systemRepository.persist(system);
            return system.id;
        });
        var clientId = "system-" + systemId;

        // 1. Provision
        var keycloakId = provisioner.createClient(systemId, name);
        var clientSecret = provisioner.getClientSecret(keycloakId);

        try {
            // 2. Get token via client credentials grant WITH scope
            var accessToken = fetchClientCredentialsToken(clientId, clientSecret, "legal_identifiers");

            // 3. Inspect claims
            var claims = claimsOf(accessToken);
            assertThat(claims).containsKey("legal_identifiers");
            assertOmitsDefaultSessionNoteClaims(claims, clientId);

            var legalIdentifiers = claims.get("legal_identifiers");
            assertThat(legalIdentifiers).isInstanceOf(List.class);
            assertThat((List<String>) legalIdentifiers).containsExactly(identifier);

            // 4. Get token via client credentials grant WITHOUT scope
            var tokenWithoutScope = fetchClientCredentialsToken(clientId, clientSecret, null);
            var claimsWithoutScope = claimsOf(tokenWithoutScope);
            assertThat(claimsWithoutScope).doesNotContainKey("legal_identifiers");
            assertOmitsDefaultSessionNoteClaims(claimsWithoutScope, clientId);
        } finally {
            provisioner.deleteClient(keycloakId);
        }
    }

    @Test
    void staticClient_mintsTokenWithLegalIdentifiersClaim() {
        var clientId = "system-" + DevSeedFixture.SEED_SYSTEM_ID;
        var clientSecret = "secret";
        var identifier = DevSeedFixture.SEED_SYSTEM_VERIFIED_IDENTIFIER;

        // This client is defined in asr-participant-realm.json, and its legal_identifiers claim is resolved live from
        // asr-service's own data by the external-claims-mapper, not from a Keycloak-stored attribute. The dev seed
        // backs it with a System row of the same id; this stack runs without the seed, so the test writes that row
        // itself. DevSeedAppliedTest pins the seed's side through the same two constants.
        var participantId = fixtures.persistParticipantWithVerifiedIdentifier(null, identifier);
        persistSystemWithFixedId(DevSeedFixture.SEED_SYSTEM_ID, participantId);

        try {
            var accessToken = fetchClientCredentialsToken(clientId, clientSecret, "legal_identifiers");
            var claims = claimsOf(accessToken);

            assertThat(claims).containsKey("legal_identifiers");
            var legalIdentifiers = claims.get("legal_identifiers");
            assertThat(legalIdentifiers).isInstanceOf(List.class);
            assertThat((List<String>) legalIdentifiers).containsExactly(identifier);
        } finally {
            QuarkusTransaction.requiringNew().run(() -> systemRepository.deleteById(DevSeedFixture.SEED_SYSTEM_ID));
        }
    }

    /// TDR-CORE-0093: the caller's host and IP stay out of system tokens, and `client_id` goes because `azp` already
    /// names the client — so `azp` must still be there, or a token would carry no client identity at all.
    private void assertOmitsDefaultSessionNoteClaims(Map<String, Object> claims, String clientId) {
        assertThat(claims).doesNotContainKeys("clientHost", "clientAddress", "client_id");
        assertThat(claims).containsEntry("azp", clientId);
    }

    /// Writes a System row under an id the test chooses. The entity generates its id on persist, and the realm's static
    /// client names a fixed one, so this goes through SQL; the columns are the ones the dev seed fills.
    private void persistSystemWithFixedId(UUID systemId, UUID participantId) {
        QuarkusTransaction.requiringNew().run(() -> systemRepository.getEntityManager()
                .createNativeQuery("insert into system (system_id, participant_id, name, keycloak_client_id, "
                        + "created_at, is_deleted) values (?1, ?2, 'LogiFlow', ?1, now(), false)")
                .setParameter(1, systemId)
                .setParameter(2, participantId)
                .executeUpdate());
    }

    private String fetchClientCredentialsToken(String clientId, String clientSecret, String scope) {
        var form = new java.util.HashMap<String, String>();
        form.put("grant_type", "client_credentials");
        form.put("client_id", clientId);
        form.put("client_secret", clientSecret);
        if (scope != null) {
            form.put("scope", scope);
        }

        var body = form.entrySet().stream()
                .map(e -> URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8) + "="
                        + URLEncoder.encode(e.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));

        var request = HttpRequest
                .newBuilder(URI.create(keycloakServerUrl + "/realms/" + realm + "/protocol/openid-connect/token"))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(body))
                .build();

        try (var http = HttpClient.newHttpClient()) {
            var response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new IllegalStateException("Keycloak refused client credentials grant: " + response.body());
            }
            return JSON.readTree(response.body()).get("access_token").asText();
        } catch (IOException | InterruptedException e) {
            throw new RuntimeException(e);
        }
    }

    private Map<String, Object> claimsOf(String accessToken) {
        var payload = accessToken.split("\\.")[1];
        var json = new String(Base64.getUrlDecoder().decode(payload), StandardCharsets.UTF_8);
        try {
            return JSON.readValue(json, new TypeReference<Map<String, Object>>() {
            });
        } catch (JsonProcessingException e) {
            throw new RuntimeException(e);
        }
    }
}
