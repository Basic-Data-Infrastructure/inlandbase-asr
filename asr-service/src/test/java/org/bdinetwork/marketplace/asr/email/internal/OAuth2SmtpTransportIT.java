package org.bdinetwork.marketplace.asr.email.internal;

import java.util.List;
import java.util.Locale;
import java.util.Map;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.EmailRequest;
import org.bdinetwork.marketplace.asr.email.internal.OAuth2SmtpRelayProfile.RelayLifecycle;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static com.github.tomakehurst.wiremock.client.WireMock.containing;
import static com.github.tomakehurst.wiremock.client.WireMock.postRequestedFor;
import static com.github.tomakehurst.wiremock.client.WireMock.urlPathEqualTo;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// With `asr.mail.oauth2.token-url` set, the register's mail goes to the OAuth2 relay: each mail signs in with XOAUTH2
/// as the mailbox, a token near its expiry is replaced, and a valid one is reused.
@QuarkusTest
@Tag("requires-database")
@TestProfile(OAuth2SmtpRelayProfile.class)
class OAuth2SmtpTransportIT {

    /// The XOAUTH2 initial response: user and bearer token, each field closed by a Ctrl-A.
    private static final String SIGN_IN = "user=" + OAuth2SmtpRelayProfile.MAILBOX + "\001auth=Bearer %s\001\001";

    /// The provider itself: the `EmailProvider` bean of the test application is a recording fake.
    @Inject
    SmtpEmailProvider emailProvider;

    @Test
    @DisplayName("three mails: new token when old one expires, valid token reused, all arrive")
    void send_threeMails_replacesAnExpiringTokenAndReusesAValidOne() {
        for (String recipient : List.of("first@example.com", "second@example.com", "third@example.com")) {
            emailProvider.send(new EmailRequest(recipient, "Verification Subject", "test-template",
                    Map.of("name", "Junie", "data_value", "Some data", "subject", "Verification Subject"),
                    Locale.ENGLISH));
        }

        var relay = RelayLifecycle.relay();
        assertThat(relay.signIns()).containsExactly(
                SIGN_IN.formatted(OAuth2SmtpRelayProfile.EXPIRING_TOKEN),
                SIGN_IN.formatted(OAuth2SmtpRelayProfile.LASTING_TOKEN),
                SIGN_IN.formatted(OAuth2SmtpRelayProfile.LASTING_TOKEN));
        assertThat(relay.envelopeSenders()).hasSize(3)
                .allSatisfy(sender -> assertThat(sender).startsWith("<noreply@inlandbase.com>"));
        assertThat(relay.messages()).hasSize(3);
        assertThat(relay.messages().getFirst()).contains("To: first@example.com", "Subject: Verification Subject",
                "From: Connected Trade Network <noreply@inlandbase.com>");

        RelayLifecycle.tokenEndpoint().verify(2, postRequestedFor(urlPathEqualTo(OAuth2SmtpRelayProfile.TOKEN_PATH))
                .withRequestBody(containing("grant_type=client_credentials"))
                .withRequestBody(containing("client_id=" + OAuth2SmtpRelayProfile.CLIENT_ID))
                .withRequestBody(containing("client_secret=" + OAuth2SmtpRelayProfile.CLIENT_SECRET))
                .withRequestBody(containing("scope=https%3A%2F%2Foutlook.office365.com%2F.default")));
    }
}
