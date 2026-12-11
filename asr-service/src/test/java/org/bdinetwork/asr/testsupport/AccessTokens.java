package org.bdinetwork.asr.testsupport;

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
import java.util.stream.Collectors;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/// A Keycloak access token as a test reads it: its decoded claims, its audience and realm roles, and a service
/// account's token from the client credentials grant. [AuthorizationCodeLogin] mints the user tokens.
///
/// @implNote The payload is decoded without verifying the signature: asr-service does the verifying, the test only
///           states what the token carries.
public final class AccessTokens {

    private static final ObjectMapper JSON = new ObjectMapper();

    private AccessTokens() {
    }

    /// The token's decoded payload.
    public static JsonNode claims(String token) throws IOException {
        return JSON.readTree(Base64.getUrlDecoder().decode(token.split("\\.")[1]));
    }

    /// The token's `aud`, whether it holds one audience as a string or several as an array.
    public static List<String> audience(String token) throws IOException {
        return audience(claims(token));
    }

    /// As [#audience(String)], over claims already decoded, such as Keycloak's example access token.
    public static List<String> audience(JsonNode claims) {
        var aud = claims.path("aud");
        var audience = new ArrayList<String>();
        if (aud.isArray()) {
            aud.forEach(value -> audience.add(value.asText()));
        } else if (aud.isTextual()) {
            audience.add(aud.asText());
        }
        return audience;
    }

    /// The token's `realm_access.roles`.
    public static List<String> realmRoles(String token) throws IOException {
        var roles = new ArrayList<String>();
        claims(token).path("realm_access").path("roles").forEach(role -> roles.add(role.asText()));
        return roles;
    }

    /// A service account's access token, from the client credentials grant; a refused grant fails fast with Keycloak's
    /// answer.
    ///
    /// @param keycloakUrl the Keycloak base URL, without `/realms`
    public static String clientCredentials(String keycloakUrl, String realm, String clientId, String clientSecret)
            throws IOException, InterruptedException {
        var form = Map.of("grant_type", "client_credentials", "client_id", clientId, "client_secret", clientSecret)
                .entrySet().stream()
                .map(entry -> entry.getKey() + "=" + URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));
        var request = HttpRequest
                .newBuilder(URI.create(keycloakUrl + "/realms/" + realm + "/protocol/openid-connect/token"))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form)).build();
        try (var client = HttpClient.newHttpClient()) {
            var response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new IllegalStateException("Keycloak refused the client credentials grant for " + realm + "/"
                        + clientId + ": HTTP " + response.statusCode() + " " + response.body());
            }
            return JSON.readTree(response.body()).get("access_token").asText();
        }
    }
}
