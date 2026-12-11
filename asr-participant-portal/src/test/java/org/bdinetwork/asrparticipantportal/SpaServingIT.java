package org.bdinetwork.asrparticipantportal;

import java.util.List;
import java.util.regex.Pattern;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;

import io.quarkus.test.junit.QuarkusIntegrationTest;
import io.restassured.http.Method;

/**
 * Proves Quinoa actually built the Vue SPA and the packaged Quarkus app serves
 * the Vite output — not merely that npm ran. Runs against the built artifact
 * (failsafe, prod launch mode), because Quinoa does not build/serve under
 * @QuarkusTest. If Quinoa were misconfigured (wrong ui-dir/build-dir, or the
 * Vite build failed), the SPA index would not be bundled and GET / would 404.
 */
@QuarkusIntegrationTest
class SpaServingIT {

    /** A Vite output reference in the served index, e.g. `/assets/index-D3vAbc12.js`. */
    private static final Pattern HASHED_ASSET = Pattern.compile("/assets/[A-Za-z0-9._-]+\\.(?:js|css)");

    /**
     * Paths that must be answered with the SPA document: the root, a deeper routed path
     * because the history fallback serves every route the same way, the document asked for
     * by its file name, and a path whose last segment contains dots — which must not be
     * read as a file extension and demoted to a cacheable asset. All four are public, so
     * the authenticated route space cannot turn a classification failure into a 401.
     */
    private static final List<String> SPA_DOCUMENT_PATHS = List.of("/", "/registration-complete", "/index.html",
            "/register/nl/1.2.3");

    @Test
    @DisplayName("GET / serve built SPA index.html")
    void root_servesBuiltSpaIndexHtml() {
        given()
                .when().get("/")
                .then()
                .statusCode(200)
                .body(containsString("<div id=\"app\">"));
    }

    @Test
    @DisplayName("the public route space is served anonymously — no login redirect (COMP-255, D2)")
    void publicRoutes_areServedAnonymously_withoutLoginRedirect() {
        // Redirects are not followed, so an HTTP-layer auth policy that had caught these paths would surface as the
        // 302 to Keycloak it is instead of silently resolving into a login page.
        for (var path : new String[] { "/", "/register/nl" }) {
            given().redirects().follow(false)
                    .when().get(path)
                    .then()
                    .statusCode(200)
                    .body(containsString("<div id=\"app\">"));
        }
    }

    @Test
    @DisplayName("the routed SPA document is revalidated, never served from a shared or immutable cache")
    void spaDocument_isRevalidatedRatherThanCached() {
        // A routed document answered from browser cache never reaches the BFF, so the
        // quarkus.http.auth.permission block that turns a full-page navigation into a
        // login redirect cannot fire. The SPA then re-navigates to the same cached page
        // forever, and /home renders nothing, so the visitor sees a white page. `public`
        // additionally lets the ingress and any intermediary proxy keep the document, and
        // `immutable` hides a new deployment from returning visitors for its whole max-age.
        for (var path : SPA_DOCUMENT_PATHS) {
            assertThat(cacheControl(Method.GET, path))
                    .as("Cache-Control on the SPA document at %s", path)
                    .isNotNull()
                    .contains("no-store");
        }
    }

    @Test
    @DisplayName("hashed Vite assets keep their long-lived caching")
    void hashedAssets_keepLongLivedCaching() {
        // Holds the revalidation above to the routed document alone: the asset names carry
        // a content hash, so they stay safely cacheable and carry the SPA's byte weight.
        var index = given().when().get("/").then().statusCode(200).extract().asString();
        var asset = HASHED_ASSET.matcher(index);
        assertThat(asset.find()).as("index.html references a hashed Vite asset").isTrue();

        assertThat(cacheControl(Method.GET, asset.group()))
                .as("Cache-Control on %s", asset.group())
                .isNotNull()
                .contains("immutable")
                .containsPattern("max-age=[1-9]\\d*");
    }

    @Test
    @DisplayName("HEAD reports the Cache-Control its GET does, on document and asset alike")
    void headAndGet_agreeOnCacheControl() {
        // `curl -I` is how a deployment gets checked, and HEAD must answer with the headers the
        // GET would, or a correctly cached deployment reads as a regression.
        var index = given().when().get("/").then().statusCode(200).extract().asString();
        var asset = HASHED_ASSET.matcher(index);
        assertThat(asset.find()).as("index.html references a hashed Vite asset").isTrue();

        for (var path : SPA_DOCUMENT_PATHS) {
            assertHeadMatchesGet(path);
        }
        assertHeadMatchesGet(asset.group());
    }

    private static void assertHeadMatchesGet(String path) {
        assertThat(cacheControl(Method.HEAD, path))
                .as("Cache-Control on HEAD %s", path)
                .isEqualTo(cacheControl(Method.GET, path));
    }

    /** Reads Cache-Control off a 200, without following redirects so an auth policy would surface. */
    private static String cacheControl(Method method, String path) {
        return given().redirects().follow(false)
                .when().request(method, path)
                .then().statusCode(200)
                .extract().header("Cache-Control");
    }
}
