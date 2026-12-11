package org.bdinetwork.marketplace.asr.email.internal;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;

import jakarta.inject.Inject;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.qute.Engine;
import io.quarkus.test.junit.QuarkusTest;

/// Pins the rendered HTML of every mail template, per language, byte for byte against stored renderings, so a
/// restructuring of the mail frame (shared style fragments) is provably output-neutral.
///
/// @apiNote Goldens live in `src/test/resources/email-golden/<template>.<locale>.html`. Regenerate deliberately with
///          `-Demail.golden.update=true` and review the diff; a green run never rewrites them.
@QuarkusTest
class EmailRenderingGoldenTest {

    private static final Path TEMPLATES = Path.of("src/main/resources/templates/marketplace/email");
    private static final Path GOLDEN = Path.of("src/test/resources/email-golden");
    private static final List<String> LOCALES = List.of("en", "nl", "de");
    private static final String MONO_FONT_NAME = "IBM Plex Mono";

    /// The `status` each template is sent with in production (`EmailOnboardingRequestListener`: the target status name;
    /// the admin cancellation notice sends `Cancelled`), so a golden shows the eyebrow and tone its recipient sees.
    /// Templates absent here are sent without a status.
    private static final Map<String, String> STATUS_BY_TEMPLATE = Map.of(
            "onboarding-in-progress", "InProgress",
            "onboarding-needs-review", "NeedsReview",
            "onboarding-sent-back", "SentBack",
            "onboarding-approved", "Approved",
            "onboarding-declined", "Declined",
            "onboarding-cancelled", "Cancelled",
            "onboarding-cancelled-admin", "Cancelled");

    @Inject
    Engine qute;

    static Stream<String[]> cases() throws IOException {
        try (Stream<Path> files = Files.list(TEMPLATES)) {
            List<String> names = files.filter(Files::isRegularFile)
                    .map(p -> p.getFileName().toString())
                    .filter(n -> n.endsWith(".html") && !n.equals("layout.html"))
                    .sorted()
                    .map(n -> n.substring(0, n.length() - ".html".length()))
                    .toList();
            return names.stream().flatMap(n -> LOCALES.stream().map(l -> new String[] { n, l }));
        }
    }

    @ParameterizedTest(name = "{0} [{1}]")
    @MethodSource("cases")
    void rendering_equalsGolden(String template, String language) throws IOException {
        var instance = qute.getTemplate("marketplace/email/" + template + ".html").instance();
        String status = STATUS_BY_TEMPLATE.get(template);
        if (status != null) {
            instance.data("status", status);
        }
        String rendered = instance
                .setLocale(Locale.forLanguageTag(language))
                .data("locale_tag", language)
                .data("applicantName", "Jane Applicant")
                .data("legalName", "Acme Logistics B.V.")
                .data("note", "Please attach the signed mandate.")
                .data("reason", "Duplicate of an existing application.")
                .data("motivation", "Issue resolved after review.")
                .data("requestId", "REQ-1234")
                .data("ctaUrl", "https://asr.example/onboarding/REQ-1234")
                .data("name", "Jane")
                .data("data_value", "42")
                .render();

        Path golden = GOLDEN.resolve(template + "." + language + ".html");
        if (Boolean.getBoolean("email.golden.update")) {
            Files.createDirectories(GOLDEN);
            Files.writeString(golden, rendered, StandardCharsets.UTF_8);
        }
        assertThat(rendered).isEqualTo(Files.readString(golden, StandardCharsets.UTF_8));
    }

    @Test
    void monospaceFontName_isDefinedOnlyInTheMonoFontFragment() throws IOException {
        try (Stream<Path> files = Files.walk(TEMPLATES)) {
            List<String> definers = files.filter(Files::isRegularFile)
                    .filter(p -> read(p).contains(MONO_FONT_NAME))
                    .map(p -> TEMPLATES.relativize(p).toString())
                    .toList();
            assertThat(definers).containsExactly("fragments/mono-font.html");
        }
    }

    /// Mail templates interpolate applicant-typed values, so every expression stays escaped: markup belongs in the
    /// template, never in a message rendered with `.raw` or `.safe`. The scan reads only those two suffixes in template
    /// files: a Java template extension returning `io.quarkus.qute.RawString` would bypass escaping unseen by it.
    @Test
    void noMailTemplate_rendersAnExpressionUnescaped() throws IOException {
        try (Stream<Path> files = Files.walk(TEMPLATES)) {
            List<String> unescaped = files.filter(Files::isRegularFile)
                    .filter(p -> read(p).matches("(?s).*\\.(raw|safe)\\b.*"))
                    .map(p -> TEMPLATES.relativize(p).toString())
                    .toList();
            assertThat(unescaped).isEmpty();
        }
    }

    private static String read(Path p) {
        try {
            return Files.readString(p, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
