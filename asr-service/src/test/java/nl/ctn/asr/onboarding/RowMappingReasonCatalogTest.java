package nl.ctn.asr.onboarding;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain-JUnit proof that every [RowMappingReason] a bulk-import row error can carry has a sentence in every portal
/// locale, so a reason added without one fails the build rather than reaching an admin as the backend's English.
class RowMappingReasonCatalogTest {

    private static final List<String> LOCALES = List.of("en-GB", "nl-NL", "de-DE");
    private static final String LOCALE_PATH_TEMPLATE = "../asr-admin-portal/src/main/webui/src/i18n/locales/ctn-%s.json";

    @Test
    @DisplayName("every row mapping reason has sentence in every locale")
    void everyReason_hasASentenceInEveryLocale() {
        for (var locale : LOCALES) {
            var catalog = catalogOf(locale);
            for (var reason : RowMappingReason.values()) {
                var sentence = catalog.at("/" + reason.key().replace('.', '/'));
                assertThat(sentence.isTextual() && !sentence.asText().isBlank())
                        .as("locale %s has no sentence for %s", locale, reason.key()).isTrue();
            }
        }
    }

    @Test
    @DisplayName("no import row sentence still says HRB, since a German row may name any of the six register types")
    void importRowSentences_doNotNameHrb() {
        for (var locale : LOCALES) {
            var sentences = catalogOf(locale).at("/import/row");
            assertThat(sentences.isObject()).as("locale %s has an import.row group", locale).isTrue();
            sentences.forEach(sentence -> assertThat(sentence.asText()).as("locale %s", locale).doesNotContain("HRB"));
        }
    }

    private static JsonNode catalogOf(String locale) {
        var path = ModuleFiles.at(LOCALE_PATH_TEMPLATE.formatted(locale));
        try {
            return new ObjectMapper().readTree(path.toFile());
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read the frontend locale " + path
                    + "; this asr-service test reads the CTN admin-portal locale so a row error's admin-facing text has"
                    + " a single definition. Is the asr-admin-portal module checked out?", e);
        }
    }
}
