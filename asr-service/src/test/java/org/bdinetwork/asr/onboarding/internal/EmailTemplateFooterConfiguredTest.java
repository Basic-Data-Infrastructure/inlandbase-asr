package org.bdinetwork.asr.onboarding.internal;

import java.util.Locale;
import java.util.Map;

import jakarta.inject.Inject;

import org.jsoup.Jsoup;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.qute.Engine;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;

/// The footer with all three operator settings configured: each link wraps its label in an anchor to the configured
/// target and the address is plain text after the network name.
@QuarkusTest
@TestProfile(EmailTemplateFooterConfiguredTest.FooterSettings.class)
class EmailTemplateFooterConfiguredTest {

    public static class FooterSettings implements QuarkusTestProfile {
        @Override
        public Map<String, String> getConfigOverrides() {
            return Map.of("asr.mail.footer.privacy-url", "https://privacy.example/statement",
                    "asr.mail.footer.contact-url", "mailto:team@example.org",
                    "asr.mail.footer.address", "Example Street 1, 1000 AA Example");
        }
    }

    @Inject
    Engine qute;

    @Test
    void frame_footerWithSettingsShowsEachItem() {
        String html = qute.getTemplate("marketplace/email/onboarding-sent-back.html").instance()
                .setLocale(Locale.ENGLISH).data("locale_tag", "en").data("applicantName", "John Doe")
                .data("legalName", "Acme Corp").data("status", "SentBack").data("note", "A note.").render();

        var document = Jsoup.parse(html);
        assertThat(document.select("a[href=\"https://privacy.example/statement\"]").eachText())
                .containsExactly("Privacy statement");
        assertThat(document.select("a[href=\"mailto:team@example.org\"]").eachText())
                .containsExactly("Contact the register team");
        assertThat(document.text()).contains("Connected Trade Network · Example Street 1, 1000 AA Example");
    }
}
