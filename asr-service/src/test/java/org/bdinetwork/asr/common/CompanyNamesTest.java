package org.bdinetwork.asr.common;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins how company names compare: case, diacritics, punctuation, spacing and a legal form one side leaves out do not
/// tell two names apart; a different legal form, word or word order does, and a name with no letters or digits
/// matches nothing.
class CompanyNamesTest {

    @ParameterizedTest(name = "{0} = {1}")
    @CsvSource(delimiter = '|', value = {
            "Acme Logistics        | Acme Logistics B.V.",
            "Acme Logistics BV     | ACME LOGISTICS B.V.",
            "Acme Logistics        | Acme Logistics B. V.",
            "Acme Logistiek        | Acme Logistiek NV",
            "Acme                  | Acme GmbH",
            "Acme Transport        | Acme Transport BVBA",
            "Café Noord            | Cafe Noord vof",
            "Acme Logistics B.V.   | Acme Logistics B.V. i.o.",
            "Acme Logistics        | Acme Logistics B.V. i.o.",
            "Acme NV               | Acme SA",
            "Acme BV               | Acme SRL",
            "Acme BVBA             | Acme SPRL",
            "Acme VZW              | Acme ASBL",
            "Acme CVBA             | Acme SCRL",
            "Nederlandsche Spoorwegen | N.V. Nederlandsche Spoorwegen",
            "B.V. Acme             | Acme B.V.",
            "AG Insurance          | AG Insurance SA" })
    @DisplayName("same company despite case, accents, punctuation, a left-out legal form or its other language")
    void sameCompanyAs_sameCompany(String intake, String register) {
        assertThat(CompanyNames.of(intake).sameCompanyAs(register)).isTrue();
    }

    @ParameterizedTest(name = "{0} ≠ {1}")
    @CsvSource(delimiter = '|', value = {
            "Acme B.V.             | Acme N.V.",
            "Acme GmbH             | Acme BV",
            "Acme NV               | Acme SRL",
            "N.V. Acme             | B.V. Acme",
            "Acme Logistics        | Acme Logistics Holding B.V.",
            "Acme Logistics        | Logistics Acme B.V.",
            "Studio IO             | Studio",
            "Transport A. G.       | Transport",
            "Acme                  | Other Company BV" })
    @DisplayName("different company when the legal form, a word or the word order differs")
    void sameCompanyAs_differentCompany(String intake, String register) {
        assertThat(CompanyNames.of(intake).sameCompanyAs(register)).isFalse();
    }

    @Test
    @DisplayName("a legal form alone is the name, not stripped to nothing")
    void of_legalFormOnly_keptAsCore() {
        assertThat(CompanyNames.of("B.V.").core()).isEqualTo("bv");
    }

    @Test
    @DisplayName("names without letters or digits match nothing, not each other")
    void sameCompanyAs_punctuationOnly_neverMatches() {
        assertThat(CompanyNames.of("---").sameCompanyAs(".")).isFalse();
    }
}
