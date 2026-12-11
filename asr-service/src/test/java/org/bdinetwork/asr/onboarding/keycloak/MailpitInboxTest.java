package org.bdinetwork.asr.onboarding.keycloak;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.github.tomakehurst.wiremock.WireMockServer;
import com.github.tomakehurst.wiremock.client.ResponseDefinitionBuilder;
import com.github.tomakehurst.wiremock.core.WireMockConfiguration;

import static com.github.tomakehurst.wiremock.client.WireMock.aResponse;
import static com.github.tomakehurst.wiremock.client.WireMock.get;
import static com.github.tomakehurst.wiremock.client.WireMock.urlEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

/// Looks a message up in a stubbed Mailpit listing, so the recipient match is proven without a container.
class MailpitInboxTest {

    /// Mailpit lists newest first; the newest message is for someone else, and the wanted recipient is the second
    /// address of the older message.
    private static final String LISTING = """
            {"messages": [
              {"ID": "newest", "To": [{"Name": "", "Address": "someone-else@applicant.example"}]},
              {"ID": "older", "To": [{"Name": "", "Address": "cc@applicant.example"},
                                     {"Name": "", "Address": "Wanted@Applicant.example"}]}
            ]}
            """;

    private WireMockServer mailpit;
    private MailpitInbox inbox;

    @BeforeEach
    void startStubbedMailpit() {
        mailpit = new WireMockServer(WireMockConfiguration.options().dynamicPort());
        mailpit.start();
        mailpit.stubFor(get(urlEqualTo("/api/v1/messages")).willReturn(json(LISTING)));
        mailpit.stubFor(get(urlEqualTo("/api/v1/message/older")).willReturn(json("{\"ID\": \"older\"}")));
        inbox = new MailpitInbox("localhost", mailpit.port());
    }

    @AfterEach
    void stopStubbedMailpit() {
        mailpit.stop();
    }

    @Test
    void mailFor_findsTheRecipientAtAnyPositionInAnOlderMessage() {
        assertThat(inbox.mailFor("wanted@applicant.example")).contains("\"older\"");
    }

    @Test
    void mailFor_isNullWhenNoMessageNamesTheRecipient() {
        assertThat(inbox.mailFor("nobody@applicant.example")).isNull();
    }

    private static ResponseDefinitionBuilder json(String body) {
        return aResponse().withStatus(200).withHeader("Content-Type", "application/json").withBody(body);
    }
}
