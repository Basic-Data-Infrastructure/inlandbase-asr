package org.bdinetwork.asr.config;

import java.util.List;

import jakarta.inject.Inject;

import org.bdinetwork.asr.testsupport.AuthorizationCodeLogin;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.RoleRepresentation;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.bdinetwork.asr.testsupport.AccessTokens.claims;
import static org.bdinetwork.asr.testsupport.AccessTokens.realmRoles;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.SecurityAttribute;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// The real-stack half of the Admin Realm binding (ADR-00033): tokens that Keycloak actually minted, from each realm,
/// against a live `asr-service` with both OIDC tenants resolved by issuer. `AdminRealmAuthorizationTest` proves the
/// binding given a tenant; only this can prove the tenant a real token is routed to. Every token comes from a portal
/// BFF's client, the ones that name asr-service as their audience (`AsrServiceAudienceEnforcementIT`).
///
/// @implNote 401 versus 403 is the signal throughout: 401 means no tenant accepted the token, 403 that one did and the
///           caller still lacks the role.
@QuarkusTest
@Tag("requires-database")
@TestProfile(AdminRealmIssuerTestProfile.class)
class AdminRealmIssuerIT {

    private static final String ADMIN_ENDPOINT = "/v1/onboarding/settings";

    /// The realm export's fixed id for `anneke`'s Admin Realm account — her only account; admins have none in the
    /// Participant Realm.
    private static final String ANNEKE_ADMIN_SUB = "3b9e6d21-7f4a-4c85-a0d2-6e1f9b7c4a58";

    @Inject
    AdminRealmUsers adminRealmUsers;

    @Inject
    Keycloak keycloak;

    @SuppressWarnings("NullAway.Init") // Quarkus injects the config value before each test
    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    /// Builds, on this profile's own Keycloak, the token the binding exists to refuse: a Participant Realm token that
    /// carries `association-admin`. The realm export grants that role to nobody and does not even define it (ADR-00033),
    /// so a misconfiguration that did is reproduced here.
    @BeforeEach
    void mintableParticipantRealmAdminToken() {
        var realm = keycloak.realm("asr-participant");
        if (realm.roles().list().stream().noneMatch(role -> Roles.ASSOCIATION_ADMIN.equals(role.getName()))) {
            realm.roles().create(new RoleRepresentation(Roles.ASSOCIATION_ADMIN, "test-only stray grant", false));
        }
        var mira = realm.users().get(realm.users().search("mira", true).getFirst().getId());
        mira.roles().realmLevel().add(List.of(realm.roles().get(Roles.ASSOCIATION_ADMIN).toRepresentation()));
    }

    @Test
    void anAdminRealmToken_withTheAdminRole_reachesAnAdminEndpoint() throws Exception {
        var token = adminPortalToken();

        assertThat(realmRoles(token)).contains(Roles.ASSOCIATION_ADMIN);
        given().auth().oauth2(token).when().get(ADMIN_ENDPOINT).then().statusCode(200);
    }

    /// The Admin Realm's built-in `profile` scope puts `preferred_username` in the token, which Quarkus takes as the
    /// principal unless told otherwise, and a principal that is a username records the caller under an id synthesised
    /// from it. The locale write looks the caller's own account up by that id, so it only lands when the id is
    /// the `sub`.
    @Test
    void anAdminRealmToken_namesItsCallerBySub_soTheirOwnAccountIsFound() throws Exception {
        var token = adminPortalToken();
        var account = adminRealmUsers.users().get(ANNEKE_ADMIN_SUB);
        var before = account.toRepresentation().firstAttribute("locale");

        assertThat(claims(token).path("preferred_username")
                .asText())
                .as("precondition: the token offers a username the principal could wrongly be taken from; it is the short one until a profile write rewrites it to the email (ADR-00039)")
                .isIn("anneke", "anneke@inlandbase.com");
        try {
            given().auth().oauth2(token).contentType(ContentType.TEXT).body("en").when().put("/v1/me/locale").then()
                    .statusCode(204);
        } finally {
            var restored = account.toRepresentation();
            restored.singleAttribute("locale", before);
            account.update(restored);
        }
    }

    /// An administrator's locale lands on their Admin Realm account, and — Keycloak reading an update as the whole
    /// profile — leaves the rest of that account as it was.
    @Test
    @TestSecurity(user = ANNEKE_ADMIN_SUB, roles = Roles.ASSOCIATION_ADMIN, attributes = @SecurityAttribute(key = AdminRealm.TENANT_ID_ATTRIBUTE, value = AdminRealm.TENANT_ID))
    void updateLocale_asAnAdmin_landsOnTheAdminRealmAccount_andKeepsTheRestOfIt() {
        var account = adminRealmUsers.users().get(ANNEKE_ADMIN_SUB);
        var before = account.toRepresentation();
        try {
            given().contentType(ContentType.TEXT).body("en").when().put("/v1/me/locale").then().statusCode(204);

            var after = account.toRepresentation();
            assertThat(after.firstAttribute("locale")).isEqualTo("en");
            assertThat(after.getFirstName()).isEqualTo(before.getFirstName());
            assertThat(after.getLastName()).isEqualTo(before.getLastName());
            assertThat(after.getEmail()).isEqualTo(before.getEmail());
            assertThat(after.getRequiredActions()).isEqualTo(before.getRequiredActions());
        } finally {
            var restored = account.toRepresentation();
            restored.singleAttribute("locale", before.firstAttribute("locale"));
            account.update(restored);
        }
    }

    @Test
    void aParticipantRealmToken_withTheAdminRole_isAuthenticatedButRefused() throws Exception {
        var token = AuthorizationCodeLogin.accessToken(keycloak, keycloakServerUrl, "asr-participant", "asr-frontend",
                "asr-frontend-dev-secret-do-not-use-in-prod", "mira", "openid");

        assertThat(realmRoles(token)).as("precondition: the refusal below is only meaningful if the role is there")
                .contains(Roles.ASSOCIATION_ADMIN);
        given().auth().oauth2(token).when().get(ADMIN_ENDPOINT).then().statusCode(403);
    }

    /// `anneke` signed in through the admin portal BFF's client: the one Admin Realm token asr-service accepts.
    private String adminPortalToken() {
        return AuthorizationCodeLogin.accessToken(keycloak, keycloakServerUrl, "asr-admin", "asr-admin-portal",
                "asr-admin-portal-dev-secret-do-not-use-in-prod", "anneke", "openid", "http://localhost:8082/callback");
    }
}
