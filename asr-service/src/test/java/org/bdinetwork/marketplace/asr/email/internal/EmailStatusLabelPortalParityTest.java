package org.bdinetwork.marketplace.asr.email.internal;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.Properties;
import java.util.TreeMap;

import org.bdinetwork.asr.testsupport.CoreUiPackage;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.qute.i18n.Message;

/// Plain-JUnit proof that the status label a notification mail shows for an onboarding state is the label the portal
/// shows for it, in every language: the applicant reads the same word in the mail and on the screen it links to.
///
/// @apiNote The mail keys are discovered from the bundle (`emailOnboardingStatus<State>`), so a new state's mail label
///          earns this check the moment it exists. A state with no portal `status.<State>` label fails; it is
///          never skipped.
class EmailStatusLabelPortalParityTest {

    private static final String MAIL_KEY_PREFIX = "emailOnboardingStatus";
    private static final String BUNDLE_PATH_TEMPLATE = "src/main/resources/messages/%s.properties";
    private static final ObjectMapper MAPPER = new ObjectMapper();

    @ParameterizedTest(name = "{0}")
    @CsvSource({ "en-GB, msg", "nl-NL, msg_nl", "de-DE, msg_de" })
    void mailStatusLabel_equalsPortalStatusLabel(String portalLocale, String bundle) throws IOException {
        var mailLabels = mailStatusLabels(bundle);
        var portalStatus = MAPPER
                .readTree(Files.readString(CoreUiPackage.locale(portalLocale)))
                .path("status");

        assertThat(mailLabels).as("mail status labels found in %s", bundle).isNotEmpty();
        var mismatches = new TreeMap<String, String>();
        mailLabels.forEach((state, mailLabel) -> {
            var portalLabel = portalStatus.path(state);
            assertThat(portalLabel.isTextual()).as("portal %s status.%s exists", portalLocale, state).isTrue();
            if (!portalLabel.asText().equals(mailLabel)) {
                mismatches.put(state, "mail '" + mailLabel + "' != portal '" + portalLabel.asText() + "'");
            }
        });
        assertThat(mismatches).as("mail labels differing from the portal's status.* in %s", portalLocale).isEmpty();
    }

    /// The English mail copy is the `@Message` default on the bundle interface, which is what renders when no
    /// `msg.properties` entry overrides it, so the default is pinned to the portal's English label too.
    @Test
    void englishBundleDefault_equalsPortalStatusLabel() throws IOException {
        var defaults = new TreeMap<String, String>();
        for (var method : Messages.class.getMethods()) {
            var message = method.getAnnotation(Message.class);
            if (message != null && method.getName().startsWith(MAIL_KEY_PREFIX)) {
                defaults.put(method.getName().substring(MAIL_KEY_PREFIX.length()), message.value());
            }
        }
        var portalStatus = MAPPER.readTree(Files.readString(CoreUiPackage.locale("en-GB")))
                .path("status");

        assertThat(defaults).as("@Message defaults found for %s keys", MAIL_KEY_PREFIX).isNotEmpty();
        defaults.forEach((state, label) -> assertThat(label)
                .as("@Message default of %s%s equals portal status.%s", MAIL_KEY_PREFIX, state, state)
                .isEqualTo(portalStatus.path(state).asText()));
    }

    private static TreeMap<String, String> mailStatusLabels(String bundle) throws IOException {
        var properties = new Properties();
        try (var reader = Files.newBufferedReader(ModuleFiles.at(BUNDLE_PATH_TEMPLATE.formatted(bundle)),
                StandardCharsets.UTF_8)) {
            properties.load(reader);
        }
        var labels = new TreeMap<String, String>();
        properties.stringPropertyNames().stream().filter(key -> key.startsWith(MAIL_KEY_PREFIX))
                .forEach(key -> labels.put(key.substring(MAIL_KEY_PREFIX.length()), properties.getProperty(key)));
        return labels;
    }
}
