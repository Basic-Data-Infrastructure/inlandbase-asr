package org.bdinetwork.marketplace.asr.email.internal;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.EmailRequest;
import org.bdinetwork.asr.onboarding.keycloak.MailpitTestResource;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

@QuarkusTest
@Tag("requires-database")
@TestProfile(SmtpEmailProviderProfile.class)
class SmtpEmailProviderIT {

    @Inject
    SmtpEmailProvider emailProvider;

    @ConfigProperty(name = MailpitTestResource.API_HOST_PROPERTY)
    String mailpitApiHost = "";

    @ConfigProperty(name = MailpitTestResource.API_PORT_PROPERTY)
    int mailpitApiPort;

    @Test
    void send_validTemplate_dispatchesEmail() throws InterruptedException {
        String recipient = "test-" + UUID.randomUUID() + "@example.com";
        String name = "Junie";
        String dataValue = "Some important data";
        String subject = "Verification Subject";

        EmailRequest request = new EmailRequest(recipient, subject, "test-template",
                Map.of("name", name, "data_value", dataValue, "subject", subject), Locale.ENGLISH);

        emailProvider.send(request);

        String mailBody = awaitMailFor(recipient);
        assertThat(mailBody).contains("Dear " + name + ",");
        assertThat(mailBody).contains(dataValue);
        assertThat(mailBody).contains(subject);
    }

    /// COMP-1399: the participant subjects carry the organisation name as a `{legalName}` placeholder that the provider
    /// fills in at send time, in the recipient's language; the sender shows the network's display name.
    @Test
    void send_participantSubject_namesTheOrganisationAndTheSenderIsTheNetwork() throws InterruptedException {
        var data = new HashMap<String, Object>();
        data.put("legalName", "Acme Corp");
        data.put("reason", null);
        data.put("motivation", null);
        String english = "suspended-" + UUID.randomUUID() + "@example.com";
        String dutch = "reactivated-" + UUID.randomUUID() + "@example.com";

        emailProvider.send(new EmailRequest(english, "email_participant_subject_suspended",
                "participant-suspended.html", data, Locale.ENGLISH));
        emailProvider.send(new EmailRequest(dutch, "email_participant_subject_reactivated",
                "participant-reactivated.html", data, Locale.forLanguageTag("nl")));

        awaitMailFor(english);
        awaitMailFor(dutch);
        assertThat(headerFor(english, "Subject")).isEqualTo("Acme Corp has been suspended");
        assertThat(headerFor(dutch, "Subject")).isEqualTo("Acme Corp is geheractiveerd");
        assertThat(headerFor(english, "From.Name")).isEqualTo("Connected Trade Network");
    }

    /// The suspend and reactivate mails render subject and body in German for a German recipient.
    @Test
    void send_participantMails_renderInGerman() throws InterruptedException {
        var data = new HashMap<String, Object>();
        data.put("legalName", "Acme Corp");
        data.put("reason", null);
        data.put("motivation", null);
        String suspended = "de-suspended-" + UUID.randomUUID() + "@example.com";
        String reactivated = "de-reactivated-" + UUID.randomUUID() + "@example.com";

        emailProvider.send(new EmailRequest(suspended, "email_participant_subject_suspended",
                "participant-suspended.html", data, Locale.GERMAN));
        emailProvider.send(new EmailRequest(reactivated, "email_participant_subject_reactivated",
                "participant-reactivated.html", data, Locale.GERMAN));

        String suspendedBody = awaitMailFor(suspended);
        String reactivatedBody = awaitMailFor(reactivated);
        assertThat(headerFor(suspended, "Subject")).isEqualTo("Acme Corp wurde gesperrt");
        assertThat(headerFor(reactivated, "Subject")).isEqualTo("Acme Corp wurde reaktiviert");
        assertThat(suspendedBody).contains("Registeradministrator");
        assertThat(reactivatedBody).contains("Registeradministrator");
    }

    /// A subject whose name is missing or null falls back to the bundle's organisation wording, never to the text
    /// `null` or a leading space.
    @Test
    void send_participantSubject_withoutAName_usesTheOrganisationFallback() throws InterruptedException {
        var missing = new HashMap<String, Object>();
        missing.put("reason", null);
        missing.put("motivation", null);
        var explicitNull = new HashMap<>(missing);
        explicitNull.put("legalName", null);
        String absent = "absent-" + UUID.randomUUID() + "@example.com";
        String nulled = "nulled-" + UUID.randomUUID() + "@example.com";
        String dutch = "dutch-" + UUID.randomUUID() + "@example.com";

        emailProvider.send(new EmailRequest(absent, "email_participant_subject_suspended",
                "participant-suspended.html", missing, Locale.ENGLISH));
        emailProvider.send(new EmailRequest(nulled, "email_participant_subject_suspended",
                "participant-suspended.html", explicitNull, Locale.ENGLISH));
        emailProvider.send(new EmailRequest(dutch, "email_participant_subject_suspended",
                "participant-suspended.html", explicitNull, Locale.forLanguageTag("nl")));

        awaitMailFor(absent);
        awaitMailFor(nulled);
        awaitMailFor(dutch);
        assertThat(headerFor(absent, "Subject")).isEqualTo("Your organisation has been suspended");
        assertThat(headerFor(nulled, "Subject")).isEqualTo("Your organisation has been suspended");
        assertThat(headerFor(dutch, "Subject")).isEqualTo("Uw organisatie is geschorst");
    }

    /// The reactivated subject without a name selects the capitalised no-name variant, never the doubled fallback.
    @Test
    void send_reactivatedSubject_withoutAName_usesTheNoNameVariant() throws InterruptedException {
        var data = new HashMap<String, Object>();
        data.put("legalName", null);
        data.put("reason", null);
        data.put("motivation", null);
        String english = "react-en-" + UUID.randomUUID() + "@example.com";
        String german = "react-de-" + UUID.randomUUID() + "@example.com";

        emailProvider.send(new EmailRequest(english, "email_participant_subject_reactivated",
                "participant-reactivated.html", data, Locale.ENGLISH));
        emailProvider.send(new EmailRequest(german, "email_participant_subject_reactivated",
                "participant-reactivated.html", data, Locale.GERMAN));

        awaitMailFor(english);
        awaitMailFor(german);
        assertThat(headerFor(english, "Subject")).isEqualTo("Your organisation has been reactivated");
        assertThat(headerFor(german, "Subject")).isNotBlank().doesNotContain("null");
    }

    /// A name of only whitespace is no name, in the subject as in the body.
    @Test
    void send_whitespaceOnlyName_takesTheNoNameSubjectAndBody() throws InterruptedException {
        var data = new HashMap<String, Object>();
        data.put("legalName", "   ");
        data.put("reason", null);
        data.put("motivation", null);
        String recipient = "blank-" + UUID.randomUUID() + "@example.com";

        emailProvider.send(new EmailRequest(recipient, "email_participant_subject_reactivated",
                "participant-reactivated.html", data, Locale.ENGLISH));

        String body = awaitMailFor(recipient);
        assertThat(headerFor(recipient, "Subject")).isEqualTo("Your organisation has been reactivated");
        assertThat(body).contains("Your organisation has been reactivated")
                .contains("lifted the suspension of your organisation.")
                .contains(
                        "You received this email because you are the contact for your organisation in the association register.")
                .doesNotContain("null").doesNotContain("of  ").doesNotContain("  has");
    }

    private @Nullable String headerFor(String recipient, String field) {
        var list = given().baseUri("http://" + mailpitApiHost).port(mailpitApiPort).when().get("/api/v1/messages")
                .then().statusCode(200).extract().jsonPath();
        var messages = list.getList("messages");
        for (int i = 0; i < messages.size(); i++) {
            if (recipient.equalsIgnoreCase(list.getString("messages[" + i + "].To[0].Address"))) {
                return list.getString("messages[" + i + "]." + field);
            }
        }
        return null;
    }

    private String awaitMailFor(String recipient) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 10_000;
        while (System.currentTimeMillis() < deadline) {
            String body = mailFor(recipient);
            if (body != null) {
                return body;
            }
            Thread.sleep(500);
        }
        throw new AssertionError("No mail captured for " + recipient);
    }

    private @Nullable String mailFor(String recipient) {
        var list = given().baseUri("http://" + mailpitApiHost).port(mailpitApiPort).when().get("/api/v1/messages")
                .then().statusCode(200).extract()
                .jsonPath();
        var messages = list.getList("messages");
        for (int i = 0; i < messages.size(); i++) {
            String to = list.getString("messages[" + i + "].To[0].Address");
            if (recipient.equalsIgnoreCase(to)) {
                String id = list.getString("messages[" + i + "].ID");
                return given().baseUri("http://" + mailpitApiHost).port(mailpitApiPort).when()
                        .get("/api/v1/message/" + id).then().statusCode(200).extract()
                        .asString();
            }
        }
        return null;
    }
}
