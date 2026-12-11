package org.bdinetwork.asr.onboarding;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import org.bdinetwork.asr.testsupport.CoreUiPackage;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain-JUnit (no Quarkus, no database) proof that every CTN [OnboardingEnricher] (including its
/// [SubmissionEnricher] and [ReviewEnricher] sub-interfaces) in the application source tree has a display name the admin
/// review screen can show, instead of the raw `getName()` value the enrichment-failure banner would otherwise render.
/// The names are read from the installed `@basic-data-infrastructure/core-ui` package's catalog with the admin portal's
/// CTN overlay (`ctn-<locale>.json`) merged over it, as the portal merges them; the library steps are checked where they
/// live (bdi-marketplace-checks), and 4 + 7 is today's 11.
///
/// @apiNote The implementing-class list is derived from the source tree itself, never hardcoded here — a new enricher or
///          step earns this test's coverage automatically the moment it exists, and a renamed one fails here rather than
///          silently showing its raw name in production.
class EnrichmentNameLocaleKeysTest {

    private static final List<String> LOCALES = List.of("en-GB", "nl-NL", "de-DE");

    /// The current, known implementing-class count (the 4 CTN [OnboardingEnricher]s via
    /// [SubmissionEnricher]/[ReviewEnricher]; the 7 library [EnrichmentStep]s are pinned in bdi-marketplace-checks) —
    /// pinned here so a scan that silently drops an implementer (for example because a sub-interface stopped matching)
    /// fails loudly instead of passing on a shrunk list.
    private static final int EXPECTED_IMPLEMENTING_CLASSES = 4;

    /// Matches a class or record declaration line naming one of the enrichment SPIs or their sub-interfaces —
    /// deliberately loose (no generic-argument parsing) since only the *presence* of the interface on the line is
    /// needed, not its shape.
    private static final Pattern IMPLEMENTS_SPI = Pattern.compile(
            "implements\\s+.*\\b(OnboardingEnricher|SubmissionEnricher|ReviewEnricher|EnrichmentStep)\\b");

    /// Matches the fixed-value `getName()` body every implementation carries per its `@implSpec`: `return "<name>";`.
    private static final Pattern GET_NAME_LITERAL = Pattern
            .compile("String\\s+getName\\(\\)\\s*\\{\\s*return\\s*\"([^\"]+)\"\\s*;");

    @Test
    void implementingClasses_discoveredFromSource_matchesKnownCount() {
        // Guards the vacuous-pass trap this test exists to avoid: a scan that silently matched nothing (or dropped a
        // sub-interface implementer) would make every assertion below pass on a shrunk list, exactly as `@All` over a
        // raw `EnrichmentStep<?>` does at runtime. Pinning the exact count, not just non-empty, catches that shrinkage.
        assertThat(matchedImplementationFiles())
                .as("the source scan must find exactly the known enricher/step implementations")
                .hasSize(EXPECTED_IMPLEMENTING_CLASSES);
    }

    @Test
    void everyMatchedClass_hasExactlyOneExtractedName() {
        var names = namesDeclaredInSource();

        assertThat(names).as("every matched class must yield its own getName() literal, none dropped or merged")
                .hasSize(EXPECTED_IMPLEMENTING_CLASSES);
        assertThat(names).as("every matched class must have a distinct name").doesNotHaveDuplicates();
    }

    @Test
    void everyDiscoveredName_hasADisplayNameInEveryLocale() {
        var names = namesDeclaredInSource();

        for (var locale : LOCALES) {
            var localeNames = enrichmentNamesIn(locale);
            for (var name : names) {
                assertThat(localeNames.has(name)).as("locale %s is missing enrichment.names.%s", locale, name)
                        .isTrue();
            }
            assertThat(localeNames.has("unknown")).as("locale %s is missing the enrichment.names.unknown fallback",
                    locale).isTrue();
        }
    }

    /// Every `.java` file under the CTN application source root whose declaration line names one of the enrichment SPIs
    /// or their sub-interfaces.
    private static List<Path> matchedImplementationFiles() {
        var matches = new ArrayList<Path>();
        for (var root : List.of(ModuleFiles.at("src/main/java"))) {
            try (Stream<Path> files = Files.walk(root)) {
                matches.addAll(files.filter(path -> path.toString().endsWith(".java"))
                        .filter(path -> IMPLEMENTS_SPI.matcher(readFile(path)).find()).toList());
            } catch (IOException e) {
                throw new UncheckedIOException("Could not walk " + root + " to discover enrichment implementations", e);
            }
        }
        return matches;
    }

    /// Every concrete `getName()` literal returned by a class or record implementing [OnboardingEnricher] (directly or
    /// via [SubmissionEnricher]/[ReviewEnricher]) or [EnrichmentStep] in the CTN application sources. One entry per
    /// matched class — a class with no extractable literal fails loudly rather than being silently dropped.
    private static List<String> namesDeclaredInSource() {
        return matchedImplementationFiles().stream()
                .map(path -> extractGetNameLiteral(readFile(path))
                        .orElseThrow(() -> new AssertionError("Could not extract a getName() literal from " + path)))
                .toList();
    }

    private static Optional<String> extractGetNameLiteral(String source) {
        Matcher matcher = GET_NAME_LITERAL.matcher(source);
        return matcher.find() ? Optional.of(matcher.group(1)) : Optional.empty();
    }

    private static String readFile(Path path) {
        try {
            return Files.readString(path);
        } catch (IOException e) {
            throw new UncheckedIOException("Could not read " + path, e);
        }
    }

    private static JsonNode enrichmentNamesIn(String locale) {
        var names = (ObjectNode) readNames(CoreUiPackage.locale(locale)).deepCopy();
        readNames(ModuleFiles.at("../asr-admin-portal/src/main/webui/src/i18n/locales/ctn-" + locale + ".json"))
                .properties().forEach(entry -> names.set(entry.getKey(), entry.getValue()));
        return names;
    }

    private static JsonNode readNames(Path path) {
        try {
            var names = new ObjectMapper().readTree(path.toFile()).at("/enrichment/names");
            return names.isMissingNode() ? new ObjectMapper().createObjectNode() : names;
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read the frontend locale " + path
                    + "; this asr-service test reads the locales the admin portal merges, so an enrichment step's"
                    + " admin-facing name has a single definition.", e);
        }
    }
}
