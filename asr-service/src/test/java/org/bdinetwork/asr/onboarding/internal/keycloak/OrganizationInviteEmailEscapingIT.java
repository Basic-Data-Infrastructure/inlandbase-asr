package org.bdinetwork.asr.onboarding.internal.keycloak;

import java.util.UUID;
import java.util.function.Consumer;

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
import org.keycloak.representations.idm.OrganizationRepresentation;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Keycloak's HTML organisation invite renders the organisation name and the invitee's names as text, never as markup,
/// while its own join link stays a working link. The message passes through `kcSanitize(...)?no_esc`, which keeps safe
/// HTML such as `<a href>`, so only a real Keycloak rendering the theme shows whether a name reaches the inbox as
/// a link.
@QuarkusTest
@Tag("requires-database")
@TestProfile(AdminRealmIssuerTestProfile.class)
class OrganizationInviteEmailEscapingIT {

    private static final String REALM = "asr-participant";
    private static final String EVIL_LINK = "https://evil.example";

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

    /// Puts the shared realm's SMTP settings back after each test.
    private MailpitInbox.@Nullable SmtpRestore smtpRestore;

    @BeforeEach
    void pointKeycloakAtMailpit() {
        smtpRestore = MailpitInbox.pointRealmSmtpAtMailpit(keycloak, mailpitSmtpHost, mailpitSmtpPort);
    }

    @AfterEach
    void restoreRealmSmtp() {
        if (smtpRestore != null) {
            smtpRestore.close();
        }
    }

    @Test
    void personalisedInvite_rendersOrganisationAndInviteeNamesAsText_andKeepsTheJoinLink() {
        var suffix = uniqueSuffix();
        // The name carries the first-name placeholder's text, which a later placeholder replacement must not reach.
        var organizationName = "<a href=\"" + EVIL_LINK + "\">Org " + suffix + " ASR-FIRST-NAME-SLOT</a>";
        var firstName = "<a href=\"" + EVIL_LINK + "\">x</a>";
        var lastName = "<b>Doe</b>";
        var email = "invite-" + suffix + "@invitee.example";

        withOrganization(organizationName, suffix, organizationId -> {
            try (var invited = keycloak.realm(REALM).organizations().get(organizationId).members()
                    .inviteUser(email, firstName, lastName)) {
                assertThat(invited.getStatus()).as("Keycloak accepted the invitation").isEqualTo(204);
            }

            var mail = deliveredHtmlFor(email);

            assertThat(mail.select("a[href^=" + EVIL_LINK + "]")).as("no supplied name became a link").isEmpty();
            assertThat(mail.select("b")).as("no supplied name became markup").isEmpty();
            assertThat(mail.body().text()).contains(organizationName, firstName, lastName);
            assertJoinLinkIntoTheRealm(mail);
        });
    }

    @Test
    void invite_withoutInviteeNames_rendersTheOrganisationNameAsText_andKeepsTheJoinLink() {
        var suffix = uniqueSuffix();
        var organizationName = "<a href=\"" + EVIL_LINK + "\">Org " + suffix + "</a>";
        var email = "invite-" + suffix + "@invitee.example";

        withOrganization(organizationName, suffix, organizationId -> {
            try (var invited = keycloak.realm(REALM).organizations().get(organizationId).members()
                    .inviteUser(email, null, null)) {
                assertThat(invited.getStatus()).as("Keycloak accepted the invitation").isEqualTo(204);
            }

            var mail = deliveredHtmlFor(email);

            assertThat(mail.select("a[href^=" + EVIL_LINK + "]")).as("the organisation name did not become a link")
                    .isEmpty();
            assertThat(mail.body().text()).contains(organizationName);
            assertJoinLinkIntoTheRealm(mail);
        });
    }

    /// The message's own `<a href="{0}">` survives sanitizing as a working link into the realm.
    private static void assertJoinLinkIntoTheRealm(Document mail) {
        var joinLinks = mail.select("a:containsOwn(Link to join the organization)");
        assertThat(joinLinks).as("the invite's own join link").hasSize(1);
        assertThat(joinLinks.attr("href")).as("the join link's target").startsWith("http")
                .contains("/realms/" + REALM + "/");
    }

    private Document deliveredHtmlFor(String email) {
        return Jsoup.parse(new MailpitInbox(mailpitApiHost, mailpitApiPort).awaitHtmlFor(email));
    }

    private void withOrganization(String name, String suffix, Consumer<String> body) {
        var representation = new OrganizationRepresentation();
        representation.setName(name);
        representation.setAlias("invite_" + suffix);
        representation.setEnabled(true);
        String organizationId;
        try (var created = keycloak.realm(REALM).organizations().create(representation)) {
            assertThat(created.getStatus()).as("Keycloak accepted the organization").isEqualTo(201);
            var location = created.getLocation().getPath();
            organizationId = location.substring(location.lastIndexOf('/') + 1);
        }
        try {
            body.accept(organizationId);
        } finally {
            keycloak.realm(REALM).organizations().get(organizationId).delete().close();
        }
    }

    private static String uniqueSuffix() {
        return UUID.randomUUID().toString().substring(0, 8);
    }
}
