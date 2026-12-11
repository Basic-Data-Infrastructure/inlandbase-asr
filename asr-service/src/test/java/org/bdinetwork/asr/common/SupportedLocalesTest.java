package org.bdinetwork.asr.common;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

/// The backend accepts exactly the full tags of asr-service's own `supported-locales.json` plus their bare languages.
/// That copy is kept in step with the list the portals offer by `supportedLocalesBackendCopy.spec.ts` in the participant
/// portal, against the installed `@basic-data-infrastructure/core-ui` package.
class SupportedLocalesTest {

    private static final String APPLICATION_LOCALES = "src/main/resources/i18n/supported-locales.json";

    @Test
    void tags_areTheListedFullTagsPlusTheirLanguages() throws IOException {
        List<String> listedTags = new ObjectMapper().readValue(ModuleFiles.at(APPLICATION_LOCALES).toFile(),
                new TypeReference<>() {
                });
        Set<String> expected = new HashSet<>(listedTags);
        listedTags.forEach(tag -> expected.add(Locale.forLanguageTag(tag).getLanguage()));

        assertThat(listedTags).isNotEmpty();
        assertThat(SupportedLocales.tags()).containsExactlyInAnyOrderElementsOf(expected);
    }

    /// Pinned literally so a bare-tag derivation bug shared by the loader and the test above cannot pass both.
    @Test
    void tags_areTheThreeLocalesAndTheirLanguages() {
        assertThat(SupportedLocales.tags()).containsExactlyInAnyOrder("en-GB", "nl-NL", "de-DE", "en", "nl", "de");
    }
}
