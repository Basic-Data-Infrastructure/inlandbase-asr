package org.bdinetwork.asr.onboarding.internal.keycloak;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.regex.Pattern;

import jakarta.inject.Inject;

import org.bdinetwork.asr.config.AdminRealmIssuerTestProfile;
import org.bdinetwork.asr.onboarding.keycloak.MailpitInbox;
import org.bdinetwork.asr.onboarding.keycloak.MailpitTestResource;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.admin.client.resource.RealmResource;
import org.keycloak.representations.idm.RequiredActionProviderRepresentation;
import org.keycloak.representations.idm.UserRepresentation;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Keycloak's HTML email-update confirmation renders the new email address as text, never as markup, while its own
/// confirmation link stays a working link. The address is the one value in that mail a user types, and the message
/// passes through `kcSanitize(...)?no_esc`, which keeps safe HTML such as `<a href>` — so only a real Keycloak rendering
/// the theme shows that the address lands in its own slot and the link in the link's.
///
/// The mail is triggered the way a user triggers it: the `UPDATE_EMAIL` action, reached here through an execute-actions
/// link rather than a password login, and a new address submitted on its form while the realm verifies email.
///
/// The realm is shared with other tests, so the test restores what it changes. The SMTP settings go back as the test
/// body ends; the verify-email flag and the `UPDATE_EMAIL` registration go back after it, where a restore that does not
/// stick fails apart from the escaping assertions. The restored state is compared field by field with the one captured
/// before the test.
@QuarkusTest
@Tag("requires-database")
@TestProfile(AdminRealmIssuerTestProfile.class)
class EmailUpdateConfirmationEscapingIT {

    private static final String REALM = "asr-participant";
    private static final String UPDATE_EMAIL = "UPDATE_EMAIL";
    private static final int MAX_REDIRECTS = 10;

    @Inject
    Keycloak keycloak;

    @ConfigProperty(name = MailpitTestResource.SMTP_HOST_PROPERTY)
    String mailpitSmtpHost = "";

    @ConfigProperty(name = MailpitTestResource.SMTP_PORT_PROPERTY)
    int mailpitSmtpPort;

    @ConfigProperty(name = MailpitTestResource.API_HOST_PROPERTY)
    String mailpitApiHost = "";

    @ConfigProperty(name = MailpitTestResource.API_PORT_PROPERTY)
    int mailpitApiPort;

    private final HttpClient browser = HttpClient.newBuilder().followRedirects(HttpClient.Redirect.NEVER).build();
    private final Map<String, String> cookies = new LinkedHashMap<>();

    private @Nullable RealmState before;
    private @Nullable String userId;

    @BeforeEach
    void captureRealm() {
        before = RealmState.capture(keycloak.realm(REALM));
    }

    /// Restores the realm before removing the user, so a failing removal never skips the restore; a removal failure
    /// after a failed restore joins it as suppressed.
    @AfterEach
    void restoreRealmThenRemoveUser() throws Exception {
        var realm = keycloak.realm(REALM);
        var createdUserId = userId;
        try (AutoCloseable removeUser = () -> {
            if (createdUserId != null) {
                realm.users().get(createdUserId).remove();
            }
        }) {
            var expected = before;
            if (expected != null) {
                expected.restoreTo(realm);
                assertThat(RealmState.capture(realm)).as("the realm after the restore").usingRecursiveComparison()
                        .isEqualTo(expected);
            }
        }
    }

    @Test
    void emailUpdateConfirmation_rendersTheNewAddressAsText_andKeepsTheConfirmationLink() throws Exception {
        var realm = keycloak.realm(REALM);
        try (var _ = MailpitInbox.pointRealmSmtpAtMailpit(keycloak, mailpitSmtpHost, mailpitSmtpPort)) {
            enableUpdateEmailAction(realm);
            var suffix = UUID.randomUUID().toString().substring(0, 8);
            var currentEmail = "current-" + suffix + "@update.example";
            // A quoted local part is a valid address that carries markup.
            var newEmail = "\"<b>x</b>\"@new-" + suffix + ".example";
            userId = createUser(realm, currentEmail);
            setVerifyEmail(realm, true);

            realm.users().get(userId).executeActionsEmail(List.of(UPDATE_EMAIL));
            var actionLink = deliveredHtmlFor(currentEmail).select("a[href*=action-token]").attr("href");
            submitNewEmail(actionLink, newEmail);

            // Mailpit lists the recipient with the local part's quotes stripped.
            var mail = deliveredHtmlFor(newEmail.replace("\"", ""));

            assertThat(mail.select("b")).as("the new address did not become markup").isEmpty();
            assertThat(mail.body().text()).contains(newEmail);
            var confirmationLinks = mail.select("a[href*=action-token]");
            assertThat(confirmationLinks).as("the mail's own confirmation link").hasSize(1);
            assertThat(confirmationLinks.attr("href")).as("the confirmation link's target").startsWith("http")
                    .contains("/realms/" + REALM + "/");
        }
    }

    /// What this test may change in the shared realm: its SMTP settings, the `UPDATE_EMAIL` registration and the
    /// verify-email flag. The SMTP settings are restored by [MailpitInbox.SmtpRestore] and only compared here.
    private record RealmState(
            Map<String, String> smtp,
            boolean verifyEmail,
            @Nullable RequiredActionProviderRepresentation updateEmail) {

        static RealmState capture(RealmResource realm) {
            var representation = realm.toRepresentation();
            var registered = realm.flows().getRequiredActions().stream()
                    .filter(action -> UPDATE_EMAIL.equals(action.getAlias())).findFirst().orElse(null);
            return new RealmState(MailpitInbox.smtpOf(representation.getSmtpServer()), representation.isVerifyEmail(),
                    registered);
        }

        void restoreTo(RealmResource realm) {
            var representation = realm.toRepresentation();
            if (representation.isVerifyEmail() != verifyEmail) {
                representation.setVerifyEmail(verifyEmail);
                realm.update(representation);
            }
            var flows = realm.flows();
            if (updateEmail == null) {
                var registered = flows.getRequiredActions().stream()
                        .anyMatch(action -> UPDATE_EMAIL.equals(action.getAlias()));
                if (registered) {
                    flows.removeRequiredAction(UPDATE_EMAIL);
                }
            } else {
                flows.updateRequiredAction(UPDATE_EMAIL, updateEmail);
            }
        }
    }

    /// Follows the execute-actions link to the update-email form, past Keycloak's "proceed" page when it shows one, and
    /// submits the new address on it.
    private void submitNewEmail(String actionLink, String newEmail) throws IOException, InterruptedException {
        var page = get(actionLink);
        var proceed = kcContextUrl(page, "actionUri");
        if (proceed.isPresent()) {
            page = get(proceed.get());
        }
        var updateEmailPage = page;
        var loginAction = kcContextUrl(page, "loginAction")
                .orElseThrow(() -> new AssertionError("no update-email form action in:\n" + updateEmailPage));
        var form = "email=" + URLEncoder.encode(newEmail, StandardCharsets.UTF_8);
        send(HttpRequest.newBuilder(URI.create(loginAction)).header("Content-Type", "application/x-www-form-urlencoded")
                .POST(HttpRequest.BodyPublishers.ofString(form)));
    }

    private String get(String url) throws IOException, InterruptedException {
        return send(HttpRequest.newBuilder(URI.create(url)).GET());
    }

    /// Sends like a browser on this plain-HTTP stack would: Keycloak marks its session cookies `Secure`, which a
    /// standard cookie store then never returns over `http`, so the cookies are carried by hand.
    private String send(HttpRequest.Builder request) throws IOException, InterruptedException {
        var current = request;
        for (var hop = 0; hop < MAX_REDIRECTS; hop++) {
            if (!cookies.isEmpty()) {
                current.header("Cookie", String.join("; ", cookies.entrySet().stream()
                        .map(cookie -> cookie.getKey() + "=" + cookie.getValue()).toList()));
            }
            var built = current.build();
            var response = browser.send(built, HttpResponse.BodyHandlers.ofString());
            response.headers().allValues("Set-Cookie").forEach(this::keepCookie);
            var location = response.headers().firstValue("Location");
            if (response.statusCode() / 100 != 3 || location.isEmpty()) {
                assertThat(response.statusCode()).as("%s %s", built.method(), built.uri()).isEqualTo(200);
                return response.body();
            }
            current = HttpRequest.newBuilder(built.uri().resolve(location.get())).GET();
        }
        throw new AssertionError("more than " + MAX_REDIRECTS + " redirects");
    }

    private void keepCookie(String setCookie) {
        var pair = setCookie.split(";", 2)[0];
        var separator = pair.indexOf('=');
        if (separator > 0) {
            cookies.put(pair.substring(0, separator).trim(), pair.substring(separator + 1).trim());
        }
    }

    /// The theme renders each page client-side, so a page's URLs are only in the `kcContext` it embeds as a script.
    private static Optional<String> kcContextUrl(String page, String key) {
        var matcher = Pattern.compile("\"" + key + "\"\\s*:\\s*\"((?:[^\"\\\\]|\\\\.)*)\"").matcher(page);
        return matcher.find() ? Optional.of(matcher.group(1).replace("\\/", "/")) : Optional.empty();
    }

    /// The `asr-participant` realm export leaves the action unregistered; Keycloak refuses to mail an action it does
    /// not know.
    private static void enableUpdateEmailAction(RealmResource realm) {
        var flows = realm.flows();
        flows.getUnregisteredRequiredActions().stream().filter(action -> UPDATE_EMAIL.equals(action.getProviderId()))
                .findFirst().ifPresent(flows::registerRequiredAction);
        var action = flows.getRequiredAction(UPDATE_EMAIL);
        if (!action.isEnabled()) {
            action.setEnabled(true);
            flows.updateRequiredAction(UPDATE_EMAIL, action);
        }
    }

    private static String createUser(RealmResource realm, String email) {
        var user = new UserRepresentation();
        user.setUsername(email);
        user.setEmail(email);
        user.setEmailVerified(true);
        user.setFirstName("Update");
        user.setLastName("Email");
        user.setEnabled(true);
        try (var created = realm.users().create(user)) {
            assertThat(created.getStatus()).as("Keycloak accepted the user").isEqualTo(201);
            var location = created.getLocation().getPath();
            return location.substring(location.lastIndexOf('/') + 1);
        }
    }

    private static void setVerifyEmail(RealmResource realm, boolean verifyEmail) {
        var representation = realm.toRepresentation();
        representation.setVerifyEmail(verifyEmail);
        realm.update(representation);
    }

    private Document deliveredHtmlFor(String email) {
        return Jsoup.parse(new MailpitInbox(mailpitApiHost, mailpitApiPort).awaitHtmlFor(email));
    }
}
