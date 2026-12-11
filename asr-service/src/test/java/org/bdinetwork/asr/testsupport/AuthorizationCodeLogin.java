package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.net.URI;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Collectors;

import org.keycloak.admin.client.Keycloak;

import com.fasterxml.jackson.databind.ObjectMapper;

/// A seeded user's access token from a realm's authorization code flow, without a browser: the master-realm
/// administrator impersonates the user, which opens a Keycloak session for them, so the authorization endpoint answers
/// with a code at once (the browser flow's cookie step) instead of a login form. The code is then exchanged as any
/// confidential client does, with PKCE.
///
/// This is how a test obtains a real, signed user token now that no client of the Participant Realm offers the
/// password grant.
public final class AuthorizationCodeLogin {

    /// Accepted by `quarkus-app` (`*`) and `asr-frontend` (`http://localhost:*`). A client registered on a fixed port
    /// only takes the overload that names its redirect URI.
    private static final String REDIRECT_URI = "http://localhost:1/callback";

    private static final ObjectMapper JSON = new ObjectMapper();
    private static final SecureRandom RANDOM = new SecureRandom();

    private AuthorizationCodeLogin() {
    }

    /// The id of the seeded user, found by its `<username>@inlandbase.com` address, which holds both before and after a
    /// profile write has rewritten the stored username to the email; the short username is the fallback.
    private static String userIdOf(Keycloak admin, String realm, String username) {
        var users = admin.realm(realm).users();
        var byEmail = users.searchByEmail(SeededUsers.emailOf(username), true);
        return (byEmail.isEmpty() ? users.searchByUsername(username, true) : byEmail).getFirst().getId();
    }

    /// Signs a seeded user in through the authorization-code flow and returns the access token Keycloak issues.
    ///
    /// @param admin        a client of the master-realm administrator, which may impersonate any realm's users
    /// @param keycloakUrl  the Keycloak base URL, without `/realms`
    /// @param realm        the realm the user signs in to, e.g. `asr-participant`
    /// @param clientId     the confidential client the code is issued to and exchanged by
    /// @param clientSecret that client's secret
    /// @param username     the seeded user to sign in, looked up by exact username, or by its
    ///                     `<username>@inlandbase.com` address once a profile write has rewritten the stored username to
    ///                     the email
    /// @param scope        the space-separated scopes to request, e.g. `openid`
    /// @return the access token as a compact JWT
    public static String accessToken(
            Keycloak admin,
            String keycloakUrl,
            String realm,
            String clientId,
            String clientSecret,
            String username,
            String scope) {
        return accessToken(admin, keycloakUrl, realm, clientId, clientSecret, username, scope, REDIRECT_URI);
    }

    /// As the overload above, for a client that accepts only its own registered redirect URIs. Nothing is ever sent
    /// there: the code is read off Keycloak's redirect.
    ///
    /// @param redirectUri a redirect URI the client is registered with, e.g. `http://localhost:8082/callback`
    public static String accessToken(
            Keycloak admin,
            String keycloakUrl,
            String realm,
            String clientId,
            String clientSecret,
            String username,
            String scope,
            String redirectUri) {
        var userId = userIdOf(admin, realm, username);
        try (var http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).build()) {
            var cookies = impersonate(http, admin, keycloakUrl, realm, userId);
            var verifier = randomUrlSafe();
            var code = authorizationCode(http, cookies, keycloakUrl, realm, clientId, scope, challenge(verifier),
                    redirectUri);
            return exchange(http, keycloakUrl, realm, clientId, clientSecret, code, verifier, redirectUri);
        } catch (IOException cannotReach) {
            throw new IllegalStateException("Cannot reach Keycloak at " + keycloakUrl, cannotReach);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while signing " + username + " in", interrupted);
        }
    }

    /// The session cookies Keycloak sets for the impersonated user, as a `Cookie` header value.
    private static String impersonate(HttpClient http, Keycloak admin, String keycloakUrl, String realm, String userId)
            throws IOException, InterruptedException {
        var response = http.send(HttpRequest
                .newBuilder(URI.create(keycloakUrl + "/admin/realms/" + realm + "/users/" + userId + "/impersonation"))
                .header("Authorization", "Bearer " + admin.tokenManager().getAccessTokenString())
                .POST(HttpRequest.BodyPublishers.noBody()).build(), HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IllegalStateException(
                    "Keycloak refused to impersonate " + userId + ": HTTP " + response.statusCode() + " "
                            + response.body());
        }
        return response.headers().allValues("Set-Cookie").stream().map(cookie -> cookie.split(";", 2)[0])
                .collect(Collectors.joining("; "));
    }

    private static String authorizationCode(
            HttpClient http,
            String cookies,
            String keycloakUrl,
            String realm,
            String clientId,
            String scope,
            String challenge,
            String redirectUri) throws IOException, InterruptedException {
        var query = new LinkedHashMap<String, String>();
        query.put("client_id", clientId);
        query.put("redirect_uri", redirectUri);
        query.put("response_type", "code");
        query.put("scope", scope);
        query.put("code_challenge", challenge);
        query.put("code_challenge_method", "S256");
        var response = http.send(HttpRequest
                .newBuilder(URI.create(
                        keycloakUrl + "/realms/" + realm + "/protocol/openid-connect/auth?" + form(query)))
                .header("Cookie", cookies).GET().build(), HttpResponse.BodyHandlers.ofString());
        var location = response.headers().firstValue("Location").orElse("");
        if (response.statusCode() != 302 || !location.startsWith(redirectUri)) {
            throw new IllegalStateException("Keycloak answered the authorization request for " + clientId
                    + " without a code: HTTP " + response.statusCode() + " Location=" + location);
        }
        for (var parameter : URI.create(location).getRawQuery().split("&")) {
            if (parameter.startsWith("code=")) {
                return URLDecoder.decode(parameter.substring("code=".length()), StandardCharsets.UTF_8);
            }
        }
        throw new IllegalStateException("Keycloak redirected without a code: " + location);
    }

    private static String exchange(
            HttpClient http,
            String keycloakUrl,
            String realm,
            String clientId,
            String clientSecret,
            String code,
            String verifier,
            String redirectUri) throws IOException, InterruptedException {
        var response = http.send(HttpRequest
                .newBuilder(URI.create(keycloakUrl + "/realms/" + realm + "/protocol/openid-connect/token"))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form(Map.of("grant_type", "authorization_code",
                        "client_id", clientId, "client_secret", clientSecret, "code", code, "redirect_uri",
                        redirectUri, "code_verifier", verifier))))
                .build(), HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() != 200) {
            throw new IllegalStateException("Keycloak refused the code exchange for " + clientId + ": HTTP "
                    + response.statusCode() + " " + response.body());
        }
        return JSON.readTree(response.body()).get("access_token").asText();
    }

    private static String form(Map<String, String> parameters) {
        return parameters.entrySet().stream()
                .map(entry -> entry.getKey() + "=" + URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));
    }

    private static String randomUrlSafe() {
        var bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String challenge(String verifier) {
        try {
            var digest = MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.US_ASCII));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException absent) {
            throw new IllegalStateException("Every JVM ships SHA-256", absent);
        }
    }
}
