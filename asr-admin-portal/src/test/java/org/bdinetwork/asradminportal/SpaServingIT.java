package org.bdinetwork.asradminportal;

import java.util.regex.Pattern;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;

import io.quarkus.test.junit.QuarkusIntegrationTest;

/// Proves Quinoa built the admin SPA and the packaged app serves the Vite output — not merely that npm ran. Runs
/// against the built artifact, because Quinoa does not build or serve under `@QuarkusTest`.
@QuarkusIntegrationTest
class SpaServingIT {

    private static final Pattern HASHED_ASSET = Pattern.compile("/assets/[A-Za-z0-9._-]+\\.(?:js|css)");

    @Test
    @DisplayName("GET / serves the built admin SPA")
    void root_servesTheBuiltSpa() {
        var body = given().when().get("/").then().statusCode(200).body(containsString("<div id=\"app\">"))
                .body(containsString("<title>ASR Admin Portal</title>")).extract().asString();

        assertThat(HASHED_ASSET.matcher(body).find()).as("the index references Vite's hashed bundle").isTrue();
    }

    @Test
    @DisplayName("the admin space is never served anonymously, even from the packaged app")
    void adminSpace_isChallenged() {
        given().redirects().follow(false).when().get("/admin").then().statusCode(401);
    }
}
