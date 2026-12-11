package org.bdinetwork.asr.config;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import jakarta.inject.Inject;

import org.bdinetwork.asr.testsupport.AccessTokens;
import org.bdinetwork.asr.testsupport.AuthorizationCodeLogin;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.ClientRepresentation;
import org.keycloak.representations.idm.ProtocolMapperRepresentation;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.testsupport.AccessTokens.audience;
import static org.bdinetwork.asr.testsupport.AccessTokens.realmRoles;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// asr-service accepts a bearer token only when it names `asr-service` as its audience, on both OIDC tenants. A token
/// either realm issued to some other client is refused, even when it carries the role the endpoint asks for; the three
/// callers' tokens are still accepted. Every token here is one Keycloak actually minted.
///
/// @implNote 401 versus 403 is the signal: a refused token carries the endpoint's role, so a 401 can only be the tenant
///           turning the token down, never a missing role.
@QuarkusTest
@Tag("requires-database")
@TestProfile(AdminRealmIssuerTestProfile.class)
class AsrServiceAudienceEnforcementIT {

    private static final String AUDIENCE = "asr-service";
    private static final String REQUESTOR_ENDPOINT = "/v1/onboarding-requests/mine";
    private static final String ADMIN_ENDPOINT = "/v1/onboarding/settings";
    private static final String CLAIMS_ENDPOINT = "/v1/participantinfo";

    /// The second audience the Participant Realm tenant accepts, and only that tenant.
    private static final String CLAIMS_MAPPER = "external-claims-mapper";
    /// A test-only Admin Realm client, created on this profile's Keycloak; never in a realm file.
    private static final String CLAIMS_MAPPER_AUDIENCE_PROBE = "claims-mapper-audience-probe";
    private static final String PROBE_SECRET = "probe-secret";

    /// A seeded Participant Realm user holding `requestor`; seeded passwords are never used, the user is impersonated.
    private static final String ARDA = "arda";
    /// The seeded administrator, holding `association-admin` in the Admin Realm.
    private static final String ANNEKE = "anneke";

    @Inject
    Keycloak keycloak;

    @SuppressWarnings("NullAway.Init") // Quarkus injects the config value before each test
    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    /// `quarkus-app` is offered the `roles` scope, so the token it is refused with carries `requestor`.
    @BeforeEach
    void quarkusAppTokensCarryRealmRoles() {
        var realm = keycloak.realm("asr-participant");
        var app = realm.clients().get(realm.clients().findByClientId("quarkus-app").getFirst().getId());
        if (app.getOptionalClientScopes().stream().noneMatch(scope -> "roles".equals(scope.getName()))) {
            var roles = realm.clientScopes().findAll().stream().filter(scope -> "roles".equals(scope.getName()))
                    .findFirst().orElseThrow();
            app.addOptionalClientScope(roles.getId());
        }
    }

    /// An Admin Realm service account holding `association-admin` whose tokens name `external-claims-mapper` as their
    /// audience. A client of its own, so no token another test mints changes.
    @BeforeEach
    void adminRealmClientForTheClaimsMappersAudience() {
        var realm = keycloak.realm("asr-admin");
        if (!realm.clients().findByClientId(CLAIMS_MAPPER_AUDIENCE_PROBE).isEmpty()) {
            return;
        }
        var audienceMapper = new ProtocolMapperRepresentation();
        audienceMapper.setName("claims mapper audience");
        audienceMapper.setProtocol("openid-connect");
        audienceMapper.setProtocolMapper("oidc-audience-mapper");
        audienceMapper.setConfig(Map.of("included.custom.audience", CLAIMS_MAPPER, "access.token.claim", "true"));
        var probe = new ClientRepresentation();
        probe.setClientId(CLAIMS_MAPPER_AUDIENCE_PROBE);
        probe.setSecret(PROBE_SECRET);
        probe.setPublicClient(false);
        probe.setServiceAccountsEnabled(true);
        probe.setStandardFlowEnabled(false);
        probe.setDirectAccessGrantsEnabled(false);
        probe.setProtocolMappers(List.of(audienceMapper));
        try (var created = realm.clients().create(probe)) {
            assertThat(created.getStatus()).as("creating %s", CLAIMS_MAPPER_AUDIENCE_PROBE).isEqualTo(201);
        }
        var serviceAccount = realm.clients()
                .get(realm.clients().findByClientId(CLAIMS_MAPPER_AUDIENCE_PROBE).getFirst().getId())
                .getServiceAccountUser();
        realm.users().get(serviceAccount.getId()).roles().realmLevel()
                .add(List.of(realm.roles().get(Roles.ASSOCIATION_ADMIN).toRepresentation()));
    }

    @Test
    void aParticipantRealmToken_issuedToAnotherClient_isRefused() throws Exception {
        var token = AuthorizationCodeLogin.accessToken(keycloak, keycloakServerUrl, "asr-participant", "quarkus-app",
                "secret",
                ARDA, "openid roles");

        assertThat(realmRoles(token)).as("precondition: the caller holds the endpoint's role")
                .contains(Roles.REQUESTOR);
        assertThat(audience(token)).as("precondition: the token is not for asr-service").doesNotContain(AUDIENCE);
        given().auth().oauth2(token).when().get(REQUESTOR_ENDPOINT).then().statusCode(401);
    }

    @Test
    void anAdminRealmToken_issuedToAnotherClient_isRefused() throws Exception {
        var token = clientCredentials("asr-admin", "asr-service-admin", "secret");

        assertThat(realmRoles(token)).as("precondition: the caller holds the endpoint's role")
                .contains(Roles.ASSOCIATION_ADMIN);
        assertThat(audience(token)).as("precondition: the token is not for asr-service").doesNotContain(AUDIENCE);
        given().auth().oauth2(token).when().get(ADMIN_ENDPOINT).then().statusCode(401);
    }

    /// The Participant Realm tenant also accepts `external-claims-mapper` as an audience; the Admin Realm tenant does
    /// not. The token is minted for a test-only client whose only audience is the claims mapper.
    @Test
    void anAdminRealmToken_forTheClaimsMappersAudience_isRefused() throws Exception {
        var token = clientCredentials("asr-admin", CLAIMS_MAPPER_AUDIENCE_PROBE, PROBE_SECRET);

        assertThat(realmRoles(token)).as("precondition: the caller holds the endpoint's role")
                .contains(Roles.ASSOCIATION_ADMIN);
        assertThat(audience(token)).as("precondition: the token is for the claims mapper only")
                .contains(CLAIMS_MAPPER).doesNotContain(AUDIENCE);
        given().auth().oauth2(token).when().get(ADMIN_ENDPOINT).then().statusCode(401);
    }

    @Test
    void aParticipantPortalToken_isAccepted() throws Exception {
        var token = AuthorizationCodeLogin.accessToken(keycloak, keycloakServerUrl, "asr-participant", "asr-frontend",
                "asr-frontend-dev-secret-do-not-use-in-prod", ARDA, "openid");

        assertThat(audience(token)).contains(AUDIENCE);
        given().auth().oauth2(token).when().get(REQUESTOR_ENDPOINT).then().statusCode(200);
    }

    @Test
    void anAdminPortalToken_isAccepted() throws Exception {
        var token = AuthorizationCodeLogin.accessToken(keycloak, keycloakServerUrl, "asr-admin", "asr-admin-portal",
                "asr-admin-portal-dev-secret-do-not-use-in-prod", ANNEKE, "openid",
                "http://localhost:8082/callback");

        assertThat(audience(token)).contains(AUDIENCE);
        given().auth().oauth2(token).when().get(ADMIN_ENDPOINT).then().statusCode(200);
    }

    /// The claims mapper's service-account token. The token its callback actually sends is built inside Keycloak with
    /// `external-claims-mapper` as audience; `KeycloakSystemProvisionerIT` proves that one lands, since a minted
    /// `legal_identifiers` claim is the callback's answer.
    @Test
    void theClaimsMappersToken_isAccepted() throws Exception {
        var token = clientCredentials("asr-participant", "external-claims-mapper", "secret");

        assertThat(audience(token)).contains(AUDIENCE);
        given().auth().oauth2(token).header("X-Account-Id", "00000000-0000-4000-8000-0000000000a1")
                .header("X-Client-Id", "system-00000000-0000-4000-8000-000000000e01").when().get(CLAIMS_ENDPOINT)
                .then().statusCode(200);
    }

    private String clientCredentials(String realm, String clientId, String secret)
            throws IOException, InterruptedException {
        return AccessTokens.clientCredentials(keycloakServerUrl, realm, clientId, secret);
    }
}
