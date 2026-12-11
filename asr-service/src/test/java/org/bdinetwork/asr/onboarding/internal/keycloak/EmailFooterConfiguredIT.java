package org.bdinetwork.asr.onboarding.internal.keycloak;

import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import jakarta.inject.Inject;

import org.bdinetwork.asr.config.AdminRealmIssuerTestProfile;
import org.bdinetwork.asr.onboarding.keycloak.MailpitInbox;
import org.bdinetwork.asr.onboarding.keycloak.MailpitTestResource;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// With the footer items set in the Keycloak container environment, the delivered mail shows each of them: the links as
/// anchors to the configured targets and the address as text. Only a real Keycloak shows that the theme property
/// resolves from the environment at send time.
@QuarkusTest
@Tag("requires-database")
@TestProfile(AdminRealmIssuerTestProfile.class)
class EmailFooterConfiguredIT {

    /// The concrete adapter, because the test-wide fake of the seam shadows the seam type and only the real adapter
    /// makes Keycloak send mail; KeycloakApplicantAccountProvisionerIT injects it the same way.
    @Inject
    KeycloakApplicantAccountProvisioner provisioner;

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

    /// The theme's footer frames every mail Keycloak sends; an `executeActionsEmail` asked of the admin API directly is
    /// the cheapest one to trigger, as ASR sends the applicant's invitation itself (TDR-CORE-0076).
    @Test
    void keycloakMail_withFooterSettings_showsEachItem() {
        var email = "footer-" + UUID.randomUUID() + "@applicant.example";
        var account = provisioner.ensureAccount(email, "en", null);
        String html;
        try (var _ = MailpitInbox.pointRealmSmtpAtMailpit(keycloak, mailpitSmtpHost, mailpitSmtpPort)) {
            keycloak.realm("asr-participant").users().get(account.sub().toString())
                    .executeActionsEmail(List.of("UPDATE_PASSWORD"));
            html = new MailpitInbox(mailpitApiHost, mailpitApiPort).awaitHtmlFor(email);
        }

        assertThat(html)
                .containsPattern("<a[^>]+href=\"" + Pattern.quote(AdminRealmIssuerTestProfile.FOOTER_PRIVACY_URL)
                        + "\"[^>]*>\\s*Privacy statement");
        assertThat(html)
                .containsPattern("<a[^>]+href=\"" + Pattern.quote(AdminRealmIssuerTestProfile.FOOTER_CONTACT_URL)
                        + "\"[^>]*>\\s*Contact the register team");
        assertThat(html).contains("Connected Trade Network &middot; " + AdminRealmIssuerTestProfile.FOOTER_ADDRESS);
    }
}
