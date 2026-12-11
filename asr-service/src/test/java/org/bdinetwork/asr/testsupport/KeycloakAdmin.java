package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.util.Properties;

import org.jspecify.annotations.Nullable;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// The Keycloak admin REST API over plain HTTP, for integration tests that run a Keycloak container of their own, and
/// the pinned dev Keycloak image such a container starts from.
///
/// @apiNote Every call takes the Keycloak base URL, so one helper serves each test's own container. A master-realm admin
///          token lives about a minute; [#admin(String, String, String)] and its four-argument form fetch a fresh one
///          per call.
public final class KeycloakAdmin {

    private static final String KEYCLOAK_IMAGE_PROPERTY = "quarkus.keycloak.devservices.image-name";
    private static final ObjectMapper JSON = new ObjectMapper();

    private KeycloakAdmin() {
    }

    /// The Keycloak image `application.properties` pins for Dev Services.
    ///
    /// @return the image reference, stripped
    /// @throws IllegalStateException when `application.properties` sets no image
    public static String keycloakImage() throws IOException {
        var properties = new Properties();
        try (var reader = Files.newBufferedReader(ModuleFiles.at("src/main/resources/application.properties"))) {
            properties.load(reader);
        }
        var image = properties.getProperty(KEYCLOAK_IMAGE_PROPERTY);
        if (image == null || image.isBlank()) {
            throw new IllegalStateException("application.properties sets no " + KEYCLOAK_IMAGE_PROPERTY);
        }
        return image.strip();
    }

    /// A fresh master-realm admin token from the `admin-cli` client, password grant, `admin`/`admin`.
    public static String adminToken(String keycloakUrl) throws IOException, InterruptedException {
        return send(HttpRequest.newBuilder(URI.create(keycloakUrl + "/realms/master/protocol/openid-connect/token"))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers
                        .ofString("grant_type=password&client_id=admin-cli&username=admin&password=admin")))
                .get("access_token").asText();
    }

    /// An admin API call without a body, authorised by a fresh admin token.
    public static JsonNode admin(String keycloakUrl, String method, String path)
            throws IOException, InterruptedException {
        return admin(keycloakUrl, method, path, null);
    }

    /// An admin API call with an optional JSON body, authorised by a fresh admin token.
    public static JsonNode admin(String keycloakUrl, String method, String path, @Nullable String json)
            throws IOException, InterruptedException {
        return adminWithToken(keycloakUrl, adminToken(keycloakUrl), method, path, json);
    }

    /// An admin API call with an optional JSON body, authorised by the given token.
    public static JsonNode adminWithToken(
            String keycloakUrl,
            String token,
            String method,
            String path,
            @Nullable String json) throws IOException, InterruptedException {
        var request = HttpRequest.newBuilder(URI.create(keycloakUrl + path)).header("Authorization", "Bearer " + token);
        if (json == null) {
            return send(request.method(method, HttpRequest.BodyPublishers.noBody()));
        }
        return send(request.header("Content-Type", "application/json")
                .method(method, HttpRequest.BodyPublishers.ofString(json)));
    }

    /// Sends the request and returns its JSON body, or the null node for an empty one.
    ///
    /// @throws AssertionError when the status is outside 200 to 204
    private static JsonNode send(HttpRequest.Builder request) throws IOException, InterruptedException {
        try (var client = HttpClient.newHttpClient()) {
            var response = client.send(request.build(), HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).as("%s: %s", response.uri(), response.body()).isBetween(200, 204);
            return response.body().isEmpty() ? JSON.nullNode() : JSON.readTree(response.body());
        }
    }
}
