package org.bdinetwork.asr.config;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerProfile;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.CreatedResponseUtil;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.CredentialRepresentation;
import org.keycloak.representations.idm.UserRepresentation;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// The Participant Realm Keycloak actually serves locks an account at the fifth wrong password, and its login page does
/// not reveal the lock. [AccountLockoutRealmFilesTest] pins the values in the realm files; only a real login shows what
/// Keycloak and the login theme do with them, for example after a Keycloak upgrade.
///
/// Locks a user of its own, so no seeded user another test signs in with is affected.
///
/// @implNote The test does not wait out the 15 minutes; it reads the end of the lock from the admin API.
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class AccountLockoutIT {

    private static final String REALM = "asr-participant";
    private static final String REDIRECT_URI = "http://localhost:1/callback";
    private static final String WRONG_PASSWORD_TEXT = "Invalid username or password.";

    private static final int FAILURES_UNTIL_LOCK = 5;
    private static final long LOCK_SECONDS = 900;
    /// Room between the lock being set and this test reading it.
    private static final long READ_DELAY_SECONDS = 30;

    /// Two failures within `quickLoginCheckMilliSeconds` (1000) cause a one-minute lock of their own, so the attempts
    /// are spaced further apart than that.
    private static final Duration BETWEEN_ATTEMPTS = Duration.ofMillis(1_200);

    /// The address the login form posts to, a JSON string in the page: the theme renders the form in the browser.
    private static final Pattern LOGIN_ACTION = Pattern.compile("\"loginAction\"\\s*:\\s*(\"(?:[^\"\\\\]|\\\\.)*\")");

    private static final ObjectMapper JSON = new ObjectMapper();

    @Inject
    Keycloak keycloak;

    @SuppressWarnings("NullAway.Init") // Quarkus injects the config value before each test
    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    @Test
    void theFifthWrongPassword_locksTheAccount_andTheLoginPageDoesNotRevealIt() throws Exception {
        var email = "lockout-" + UUID.randomUUID() + "@example.org";
        var password = "Right-" + UUID.randomUUID();
        var userId = createUser(email, password);
        var attackDetection = keycloak.realm(REALM).attackDetection();
        try {
            for (var failure = 1; failure <= FAILURES_UNTIL_LOCK; failure++) {
                assertThat(attackDetection.bruteForceUserStatus(userId)).as("before wrong password %d", failure)
                        .containsEntry("disabled", false);

                assertThat(signIn(email, "wrong").body()).as("page after wrong password %d", failure)
                        .contains(WRONG_PASSWORD_TEXT);
                Thread.sleep(BETWEEN_ATTEMPTS);
            }

            var status = attackDetection.bruteForceUserStatus(userId);
            assertThat(status).as("after the fifth wrong password").containsEntry("disabled", true)
                    .containsEntry("numFailures", FAILURES_UNTIL_LOCK);
            var lockedUntil = JSON.valueToTree(status).path("failedLoginNotBefore").asLong();
            assertThat(lockedUntil - Instant.now().getEpochSecond())
                    .as("seconds until the lock ends").isBetween(LOCK_SECONDS - READ_DELAY_SECONDS, LOCK_SECONDS);

            var locked = signIn(email, password);
            assertThat(locked.statusCode()).as("the right password during the lock").isEqualTo(200);
            assertThat(locked.body()).as("the page a locked user gets").contains(WRONG_PASSWORD_TEXT);

            // The same password works once the lock is cleared, so the refusal above was the lock.
            attackDetection.clearBruteForceForUser(userId);
            var unlocked = signIn(email, password);
            assertThat(unlocked.statusCode()).as("the right password without a lock: %s", unlocked.body())
                    .isEqualTo(302);
            assertThat(unlocked.headers().firstValue("Location")).hasValueSatisfying(
                    location -> assertThat(location).startsWith(REDIRECT_URI).contains("code="));
        } finally {
            keycloak.realm(REALM).users().get(userId).remove();
        }
    }

    private String createUser(String email, String password) {
        var credential = new CredentialRepresentation();
        credential.setType(CredentialRepresentation.PASSWORD);
        credential.setValue(password);
        var user = new UserRepresentation();
        user.setUsername(email);
        user.setEmail(email);
        user.setEmailVerified(true);
        user.setFirstName("Lock");
        user.setLastName("Out");
        user.setEnabled(true);
        user.setCredentials(List.of(credential));
        try (var created = keycloak.realm(REALM).users().create(user)) {
            return CreatedResponseUtil.getCreatedId(created);
        }
    }

    /// Signs in on a fresh login page, as a browser without cookies does. The realm has organizations, so its login
    /// flow asks for the username first and for the password on a second page.
    ///
    /// @return Keycloak's answer to the password
    private HttpResponse<String> signIn(String username, String password) throws IOException, InterruptedException {
        // By hand, because the JDK's cookie handler withholds Keycloak's Secure cookies over plain HTTP.
        var cookies = new LinkedHashMap<String, String>();
        try (var http = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).build()) {
            var usernamePage = send(http, cookies, HttpRequest.newBuilder(URI.create(keycloakServerUrl + "/realms/"
                    + REALM + "/protocol/openid-connect/auth?" + form(Map.of("client_id", "quarkus-app",
                            "redirect_uri", REDIRECT_URI, "response_type", "code", "scope", "openid", "kc_locale",
                            "en")))));
            var passwordPage = submit(http, cookies, usernamePage, Map.of("username", username));
            assertThat(passwordPage.body()).as("the password page before a password is entered")
                    .doesNotContain(WRONG_PASSWORD_TEXT);
            return submit(http, cookies, passwordPage, Map.of("username", username, "password", password));
        }
    }

    private static HttpResponse<String> submit(
            HttpClient http,
            Map<String, String> cookies,
            HttpResponse<String> page,
            Map<String, String> fields) throws IOException, InterruptedException {
        var action = LOGIN_ACTION.matcher(page.body());
        assertThat(action.find()).as("the login page names its form address: %s", page.body()).isTrue();
        return send(http, cookies, HttpRequest.newBuilder(URI.create(JSON.readValue(action.group(1), String.class)))
                .header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form(fields))));
    }

    private static HttpResponse<String> send(HttpClient http, Map<String, String> cookies, HttpRequest.Builder request)
            throws IOException, InterruptedException {
        if (!cookies.isEmpty()) {
            request.header("Cookie", cookies.entrySet().stream().map(cookie -> cookie.getKey() + "="
                    + cookie.getValue()).collect(Collectors.joining("; ")));
        }
        var response = http.send(request.build(), HttpResponse.BodyHandlers.ofString());
        for (var cookie : response.headers().allValues("Set-Cookie")) {
            var nameAndValue = cookie.split(";", 2)[0].split("=", 2);
            cookies.put(nameAndValue[0], nameAndValue[1]);
        }
        return response;
    }

    private static String form(Map<String, String> parameters) {
        return parameters.entrySet().stream()
                .map(entry -> entry.getKey() + "=" + URLEncoder.encode(entry.getValue(), StandardCharsets.UTF_8))
                .collect(Collectors.joining("&"));
    }
}
