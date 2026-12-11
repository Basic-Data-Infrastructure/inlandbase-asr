package org.bdinetwork.marketplace.asr.email.internal;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.ResourceBundle;
import java.util.stream.Stream;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.EmailRequest;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.mailer.MockMailbox;
import io.quarkus.test.junit.QuarkusTest;

/// The subject half of the no-name sweep over every mail: a resolved subject never doubles the locale's organisation
/// fallback, opens a sentence with it in lower case, or leaks `null`, whether the legal name is absent or blank. Each
/// subject is read from a mail sent through the provider into the test profile's mock mailbox.
@QuarkusTest
class SubjectNoNameSweepTest {

    private static final String RECIPIENT = "subject-sweep@test.example";

    /// Injected by class: the test profile replaces the `EmailProvider` bean with a fake that sends nothing.
    @Inject
    SmtpEmailProvider provider;

    @Inject
    MockMailbox mailbox;

    @BeforeEach
    void emptyMailbox() {
        mailbox.clear();
    }

    /// The subject of one mail sent through the provider, as its recipient reads it.
    private String sentSubject(String subject, Locale locale, Map<String, Object> legalName) {
        Map<String, Object> data = new HashMap<>(legalName);
        data.put("name", "Tester");
        data.put("data_value", "x");
        provider.send(new EmailRequest(RECIPIENT, subject, "test-template", data, locale));
        var sent = mailbox.getMailsSentTo(RECIPIENT);
        return sent.get(sent.size() - 1).getSubject();
    }

    static Stream<Arguments> noNameSubjects() throws IOException {
        Properties english = new Properties();
        try (InputStream in = SubjectNoNameSweepTest.class.getClassLoader()
                .getResourceAsStream("messages/msg.properties")) {
            english.load(new java.io.InputStreamReader(in, java.nio.charset.StandardCharsets.UTF_8));
        }
        return english.stringPropertyNames().stream()
                .filter(k -> k.startsWith("email_onboarding_subject_") || k.startsWith("email_participant_subject_"))
                .filter(k -> !k.endsWith("_noname")).sorted()
                .flatMap(k -> Stream.of("en", "nl", "de").flatMap(tag -> Stream.of("", "   ", "ABSENT")
                        .map(name -> Arguments.of(k, tag, name))));
    }

    @ParameterizedTest(name = "{0} {1} legalName=[{2}]")
    @MethodSource("noNameSubjects")
    void everySubject_withoutALegalName_readsAsPlainProse(String subjectKey, String tag, String legalName) {
        Locale locale = Locale.forLanguageTag(tag);
        Map<String, Object> data = new HashMap<>();
        if (!legalName.equals("ABSENT")) {
            data.put("legalName", legalName);
        }
        String subject = sentSubject(subjectKey, locale, data);

        String fallback = ResourceBundle.getBundle("messages.msg", locale).getString("emailOrganisationFallback");
        String lowerStart = Character.toLowerCase(fallback.charAt(0)) + fallback.substring(1);
        assertThat(subject).isEqualTo(subject.strip()).doesNotContain("  ");
        assertThat(subject).isNotEqualTo(subjectKey).doesNotContain("null").doesNotStartWith(lowerStart)
                .doesNotContain(". " + lowerStart);
        String lowered = subject.toLowerCase(locale);
        String needle = fallback.toLowerCase(locale);
        assertThat(lowered.split(java.util.regex.Pattern.quote(needle), -1).length - 1)
                .as("fallback occurrences in [%s]", subject).isLessThanOrEqualTo(1);
    }

    @Test
    void subject_withPaddedLegalName_isStrippedBeforeItFillsTheSubject() {
        Map<String, Object> data = new HashMap<>();
        data.put("legalName", " Rotterdam Cargo Solutions B.V. ");

        String subject = sentSubject("email_participant_subject_suspended", Locale.ENGLISH, data);

        assertThat(subject).isEqualTo("Rotterdam Cargo Solutions B.V. has been suspended");
    }

    @Test
    void repeatedSubjectResolution_forOneKeyAndLocale_followsEachCallsLegalName() {
        String first = sentSubject("email_participant_subject_suspended", Locale.ENGLISH,
                Map.of("legalName", "Acme Logistics B.V."));
        String second = sentSubject("email_participant_subject_suspended", Locale.ENGLISH,
                Map.of("legalName", "Rotterdam Cargo Solutions B.V."));

        assertThat(first).isEqualTo("Acme Logistics B.V. has been suspended");
        assertThat(second).isEqualTo("Rotterdam Cargo Solutions B.V. has been suspended");
    }

    @Test
    void sweepCoversEverySubjectKey() throws IOException {
        assertThat(noNameSubjects().count()).isGreaterThan(0);
    }
}
