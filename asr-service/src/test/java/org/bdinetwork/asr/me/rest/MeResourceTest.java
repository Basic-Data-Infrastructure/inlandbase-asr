package org.bdinetwork.asr.me.rest;

import jakarta.inject.Inject;

import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerProfile;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.keycloak.OAuth2Constants;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.admin.client.KeycloakBuilder;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// Proves the current-user locale endpoint against the dev-services Keycloak: the write really lands on the calling
/// user's own Keycloak account (ADR-00027 — asr-service is the only component holding an admin client), and a caller
/// carrying neither the requestor nor the association-admin role is refused before any account is touched.
///
/// @implNote The acting principal is the realm export's fixed id for the seeded user `arda`, because
///           [MeResource] patches the account named by the principal and `@TestSecurity` needs that name at compile
///           time. Keycloak preserves user ids on realm import but assigns its own on account creation, so a seeded user
///           is the only account whose id a test can know up front.
///
///           Runs on the shared Keycloak stack of [EHerkenningStepUpBrokerProfile], Mailpit included, so it boots no
///           Keycloak of its own. That stack's admin client logs in to `master`, and [MeResource] patches the
///           application realm, which it reads from `asr.onboarding.keycloak.realm`. The master admin may do anything,
///           so the grant production relies on is proven separately, by logging in as `asr-service-admin`.
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class MeResourceTest {

    private static final String PATH = "/v1/me/locale";
    private static final String REALM = "asr-participant";

    /// The realm export's fixed id for the seeded requestor `arda`, whose locale these tests move.
    private static final String ARDA_SUB = "d25d8f6b-9686-446c-b9dc-1de63581c868";

    /// The locale `arda` carries in the realm export; restored after every test so neighbours see the seeded realm.
    private static final String SEEDED_LOCALE = "nl";

    @Inject
    Keycloak keycloak;

    @Inject
    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    @AfterEach
    void restoreSeededLocale() {
        var account = keycloak.realm(REALM).users().get(ARDA_SUB);
        var user = account.toRepresentation();
        user.singleAttribute("locale", SEEDED_LOCALE);
        account.update(user);
    }

    @Test
    @TestSecurity(user = ARDA_SUB, roles = Roles.REQUESTOR)
    void updateLocale_asRequestor_returns204_andPersistsInKeycloak() {
        given().contentType(ContentType.TEXT).body("en").when().put(PATH).then().statusCode(204);

        assertThat(readLocale()).as("the endpoint patched the calling user's own Keycloak account").isEqualTo("en");
    }

    @Test
    @TestSecurity(user = ARDA_SUB, roles = Roles.REQUESTOR)
    void updateLocale_leavesTheRestOfTheAccountUntouched() {
        var before = keycloak.realm(REALM).users().get(ARDA_SUB).toRepresentation();

        given().contentType(ContentType.TEXT).body("en").when().put(PATH).then().statusCode(204);

        var after = keycloak.realm(REALM).users().get(ARDA_SUB).toRepresentation();
        assertThat(after.getFirstName()).isEqualTo(before.getFirstName());
        assertThat(after.getLastName()).isEqualTo(before.getLastName());
        assertThat(after.getEmail()).isEqualTo(before.getEmail());
        assertThat(after.firstAttribute("birthdate")).isEqualTo(before.firstAttribute("birthdate"));
        assertThat(after.getRequiredActions()).isEqualTo(before.getRequiredActions());
    }

    /// Every tag the portals send — the full ones their locale switch uses and the bare languages — is accepted.
    @ParameterizedTest
    @ValueSource(strings = { "en-GB", "nl-NL", "de-DE", "en", "nl", "de" })
    @TestSecurity(user = ARDA_SUB, roles = Roles.REQUESTOR)
    void updateLocale_supportedTag_returns204_andPersistsIt(String locale) {
        given().contentType(ContentType.TEXT).body(locale).when().put(PATH).then().statusCode(204);

        assertThat(readLocale()).isEqualTo(locale);
    }

    /// A locale the portals do not offer is refused (400) and never reaches the Keycloak account.
    @ParameterizedTest
    @ValueSource(strings = { "fr", "en-US", "<script>", "" })
    @TestSecurity(user = ARDA_SUB, roles = Roles.REQUESTOR)
    void updateLocale_unsupportedTag_returns400_andLeavesTheAccountUntouched(String locale) {
        given().contentType(ContentType.TEXT).body(locale).when().put(PATH).then().statusCode(400);

        assertThat(readLocale()).isEqualTo(SEEDED_LOCALE);
    }

    /// Production's admin client is the `asr-service-admin` service account of the application realm, not this stack's
    /// `master` admin, so this proves that account holds the grant [MeResource] needs: writing an application user.
    @Test
    void theProductionServiceAccount_mayUpdateAnApplicationUser() {
        try (var serviceAccount = KeycloakBuilder.builder()
                .serverUrl(keycloakServerUrl)
                .realm(REALM)
                .clientId("asr-service-admin")
                .clientSecret("secret")
                .grantType(OAuth2Constants.CLIENT_CREDENTIALS)
                .build()) {
            var account = serviceAccount.realm(REALM).users().get(ARDA_SUB);
            var user = account.toRepresentation();
            user.singleAttribute("locale", "en");
            account.update(user);
        }

        assertThat(readLocale()).as("the service account wrote the application user").isEqualTo("en");
    }

    @Test
    @TestSecurity(user = "stranger", roles = "other")
    void updateLocale_withoutAKnownRole_returns403_forbidden() {
        given().contentType(ContentType.TEXT).body("en").when().put(PATH).then().statusCode(403);

        assertThat(readLocale()).as("a refused call leaves every account untouched").isEqualTo(SEEDED_LOCALE);
    }

    private String readLocale() {
        return keycloak.realm(REALM).users().get(ARDA_SUB).toRepresentation().firstAttribute("locale");
    }
}
