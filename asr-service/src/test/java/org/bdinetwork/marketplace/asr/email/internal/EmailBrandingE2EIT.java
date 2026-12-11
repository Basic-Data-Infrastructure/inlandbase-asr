package org.bdinetwork.marketplace.asr.email.internal;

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
class EmailBrandingE2EIT {

    @Inject
    SmtpEmailProvider emailProvider;

    @ConfigProperty(name = MailpitTestResource.API_HOST_PROPERTY)
    String mailpitApiHost = "";

    @ConfigProperty(name = MailpitTestResource.API_PORT_PROPERTY)
    int mailpitApiPort;

    @Test
    void sendBrandedEmail_rendersCorrectlyInMailpit_EN() throws InterruptedException {
        assertThat(emailProvider).isNotNull();
        verifyBranding(Locale.ENGLISH, "en", "Association register", "Dear John Doe,",
                "You received this email because you submitted an application for Acme Corp.");
    }

    @Test
    void sendBrandedEmail_rendersCorrectlyInMailpit_NL() throws InterruptedException {
        assertThat(emailProvider).isNotNull();
        verifyBranding(new Locale("nl"), "nl", "Associatieregister", "Beste John Doe,",
                "U ontvangt deze e-mail omdat u een aanvraag voor Acme Corp heeft ingediend.");
    }

    private void verifyBranding(
            Locale locale,
            String expectedLang,
            String expectedBrand,
            String expectedGreeting,
            String expectedFooter)
            throws InterruptedException {
        var recipient = "test-" + locale.getLanguage() + "-" + UUID.randomUUID() + "@example.com";
        Map<String, Object> data = Map.of(
                "applicantName", "John Doe",
                "legalName", "Acme Corp",
                "status", "Approved");

        emailProvider.send(new EmailRequest(
                recipient,
                "email.onboarding.subject.approved",
                "onboarding-approved.html",
                data,
                locale));

        var body = awaitMailFor(recipient);
        assertThat(body).as("The email body for " + recipient + " should be present").isNotNull();

        // Check for layout elements and correct locale rendering
        assertThat(body).contains("<html lang=\"" + expectedLang + "\">");
        assertThat(body).contains(expectedBrand);
        assertThat(body).contains("<p>" + expectedGreeting + "</p>");
        assertThat(body).contains("Acme Corp");
        assertThat(body).contains("background-color:#eef0f5"); // Layout background from layout.html
        assertThat(body).contains(expectedFooter); // Footer message
    }

    private String awaitMailFor(String recipient) throws InterruptedException {
        long deadline = System.currentTimeMillis() + 30_000;
        while (System.currentTimeMillis() < deadline) {
            String body = mailFor(recipient);
            if (body != null) {
                return body;
            }
            Thread.sleep(500);
        }
        throw new AssertionError("No mail captured for " + recipient);
    }

    @Nullable
    private String mailFor(String recipient) {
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
                        .jsonPath().getString("HTML");
            }
        }
        return null;
    }
}
