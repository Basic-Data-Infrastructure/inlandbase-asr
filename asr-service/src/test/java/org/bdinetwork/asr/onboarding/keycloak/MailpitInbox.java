package org.bdinetwork.asr.onboarding.keycloak;

import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import org.jspecify.annotations.Nullable;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.admin.client.resource.RealmResource;

import static io.restassured.RestAssured.given;
import static org.awaitility.Awaitility.await;

/// Read side of the [MailpitTestResource] sink for the tests that assert on mail Keycloak dispatched: it points the
/// `asr-participant` realm's SMTP at the sink and looks a delivered message up by recipient. It lives in the module's
/// public test zone so classes inside and outside the onboarding internal zone share one copy.
public final class MailpitInbox {

    /// The parts of a delivered message the tests assert on.
    public record Mail(String subject, String text, String html, String fromName) {
    }

    private final String apiHost;
    private final int apiPort;

    public MailpitInbox(String apiHost, int apiPort) {
        this.apiHost = apiHost;
        this.apiPort = apiPort;
    }

    /// Merges the sink's address into the realm's exported `smtpServer`, so the sender settings (`from`,
    /// `fromDisplayName`) stay the realm file's own rather than a copy a test supplies. The realm is shared across test
    /// classes, so the returned [SmtpRestore] puts the settings found here back; close it when the test ends.
    public static SmtpRestore pointRealmSmtpAtMailpit(Keycloak keycloak, String smtpHost, int smtpPort) {
        var realm = keycloak.realm("asr-participant");
        var rep = realm.toRepresentation();
        var found = smtpOf(rep.getSmtpServer());
        var smtp = new HashMap<>(found);
        smtp.putAll(Map.of("host", smtpHost, "port", String.valueOf(smtpPort), "ssl", "false", "starttls", "false",
                "auth", "false"));
        rep.setSmtpServer(smtp);
        realm.update(rep);
        return new SmtpRestore(realm, found);
    }

    /// The realm's SMTP settings as a read-only copy that tolerates the null values Keycloak may hold for an unset
    /// entry, which `Map.copyOf` would reject.
    public static Map<String, String> smtpOf(@Nullable Map<String, String> smtpServer) {
        return smtpServer == null ? Map.of() : Collections.unmodifiableMap(new HashMap<>(smtpServer));
    }

    /// Puts back the SMTP settings the realm had before [#pointRealmSmtpAtMailpit] changed them.
    public static final class SmtpRestore implements AutoCloseable {

        private final RealmResource realm;
        private final Map<String, String> smtp;

        private SmtpRestore(RealmResource realm, Map<String, String> smtp) {
            this.realm = realm;
            this.smtp = smtp;
        }

        @Override
        public void close() {
            var rep = realm.toRepresentation();
            rep.setSmtpServer(new HashMap<>(smtp));
            realm.update(rep);
        }
    }

    /// The HTML body of the newest message to the recipient, waiting up to 30 seconds for Keycloak to deliver it.
    public String awaitHtmlFor(String recipient) {
        return await().atMost(30, TimeUnit.SECONDS).until(() -> {
            var mail = partsFor(recipient);
            return mail == null ? null : mail.html();
        }, html -> html != null);
    }

    /// The newest message to the recipient (Mailpit lists newest first) as parsed parts, or null when none has
    /// arrived yet.
    public Mail partsFor(String recipient) {
        var id = idFor(recipient);
        if (id == null) {
            return null;
        }
        var message = given().baseUri("http://" + apiHost).port(apiPort).when().get("/api/v1/message/" + id).then()
                .statusCode(200).extract().jsonPath();
        return new Mail(message.getString("Subject"), message.getString("Text"), message.getString("HTML"),
                message.getString("From.Name"));
    }

    /// The newest message to the recipient (Mailpit lists newest first) as the raw API body, or null when none has
    /// arrived yet.
    public String mailFor(String recipient) {
        var id = idFor(recipient);
        if (id == null) {
            return null;
        }
        return given().baseUri("http://" + apiHost).port(apiPort).when().get("/api/v1/message/" + id).then()
                .statusCode(200).extract().asString();
    }

    private String idFor(String recipient) {
        var list = given().baseUri("http://" + apiHost).port(apiPort).when().get("/api/v1/messages").then()
                .statusCode(200).extract().jsonPath();
        // Read per message: in GPath `messages.To[0]` is the first message's recipient list, not each message's first
        // recipient, so a flat path would not line up with `messages.ID`.
        List<Map<String, Object>> messages = list.getList("messages");
        for (var message : messages) {
            if (addressedTo(message, recipient)) {
                return (String) message.get("ID");
            }
        }
        return null;
    }

    private static boolean addressedTo(Map<String, Object> message, String recipient) {
        var to = message.get("To");
        if (!(to instanceof List<?> addresses)) {
            return false;
        }
        return addresses.stream().filter(Map.class::isInstance).map(address -> ((Map<?, ?>) address).get("Address"))
                .anyMatch(address -> address instanceof String text && recipient.equalsIgnoreCase(text));
    }
}
