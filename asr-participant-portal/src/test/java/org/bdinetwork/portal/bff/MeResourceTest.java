package org.bdinetwork.portal.bff;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.empty;
import static org.hamcrest.Matchers.hasItem;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.is;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.security.TestSecurity;
import io.quarkus.test.security.oidc.Claim;
import io.quarkus.test.security.oidc.ClaimType;
import io.quarkus.test.security.oidc.OidcSecurity;

@QuarkusTest
class MeResourceTest {

    @Test
    @DisplayName("no login, no identity: 204")
    void me_withoutLogin_returnsNoContent() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(204);
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = {
            @Claim(key = "name", value = "Arda Yilmaz"),
            @Claim(key = "email", value = "arda@example.org"),
            @Claim(key = "locale", value = "nl-NL")
    })
    @DisplayName("logged in: full name, email, locale and roles from the OIDC identity")
    void me_withOidcIdentity_returnsNameEmailLocaleRoles() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("name", is("Arda Yilmaz"))
                .body("email", is("arda@example.org"))
                .body("locale", is("nl-NL"))
                .body("roles", hasItem("requestor"));
    }

    @Test
    @TestSecurity(user = "arda", roles = "requestor")
    @OidcSecurity(claims = {
            @Claim(key = "given_name", value = "Arda"),
            @Claim(key = "family_name", value = "Yilmaz")
    })
    @DisplayName("no full-name claim: compose given + family (the dev realm maps only those)")
    void me_withoutNameClaim_composesGivenAndFamilyName() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("name", is("Arda Yilmaz"))
                .body("locale", is((String) null));
    }

    @Test
    @TestSecurity(user = "dam", roles = "requestor")
    @OidcSecurity(claims = {
            @Claim(key = "family_name", value = "Dam")
    })
    @DisplayName("no first name: the family name alone, without a gap")
    void me_withoutAFirstName_isTheFamilyNameAlone() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("name", is("Dam"));
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    @DisplayName("identity without OIDC claims: principal name, no email")
    void me_withoutClaims_fallsBackToPrincipalName() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("name", is("bob"))
                .body("email", is((String) null))
                .body("locale", is((String) null));
    }

    @Test
    @TestSecurity(user = "mira", roles = "user")
    @OidcSecurity(claims = {
            @Claim(key = "organization", value = "{\"participant-76bc0629-463b-4b2b-a7d9-875698b08f79\":{\"id\":\"76bc0629-463b-4b2b-a7d9-875698b08f79\"}}", type = ClaimType.JSON_OBJECT)
    })
    @DisplayName("COMP-673: the organization claim's alias key names the session's selected organization")
    void me_withOrganizationClaim_returnsSelectedOrganizationAlias() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("organizations", hasSize(1))
                .body("organizations", hasItem("participant-76bc0629-463b-4b2b-a7d9-875698b08f79"));
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    @DisplayName("no organization claim: empty organizations, not a failure")
    void me_withoutOrganizationClaim_returnsEmptyOrganizations() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("organizations", empty());
    }

    @Test
    @TestSecurity(user = "bob", roles = "user")
    @DisplayName("quarkus.oidc.auth-server-url unset in the default test profile: no tokenEndpoint")
    void me_withoutAuthServerUrl_returnsNullTokenEndpoint() {
        given()
                .when().get("/api/me")
                .then()
                .statusCode(200)
                .body("tokenEndpoint", is((String) null));
    }

}
