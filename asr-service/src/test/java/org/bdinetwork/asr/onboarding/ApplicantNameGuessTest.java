package org.bdinetwork.asr.onboarding;

import java.util.Optional;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

/// Pure unit tests for [ApplicantNameGuess]: no framework, no Keycloak, one email in and a guessed name out.
class ApplicantNameGuessTest {

    @Test
    void singleLetterSegmentsGuessFirstAndLast() {
        var guess = ApplicantNameGuess.guess("a.b@example.com");

        assertThat(guess.firstName()).contains("A");
        assertThat(guess.lastName()).contains("B");
    }

    @Test
    void firstDotLastGuessesBothNames() {
        var guess = ApplicantNameGuess.guess("hartmut.benz@example.com");

        assertThat(guess.firstName()).contains("Hartmut");
        assertThat(guess.lastName()).contains("Benz");
    }

    @Test
    void noDotGuessesLastNameOnlyNoFirstName() {
        var guess = ApplicantNameGuess.guess("benz@example.com");

        assertThat(guess.firstName()).isEmpty();
        assertThat(guess.lastName()).contains("Benz");
    }

    @Test
    void multipleDotsJoinTrailingSegmentsIntoLastName() {
        var guess = ApplicantNameGuess.guess("jan.van.dam@example.com");

        assertThat(guess.firstName()).contains("Jan");
        assertThat(guess.lastName()).contains("Van Dam");
    }

    @Test
    void plusSuffixIsDroppedBeforeGuessing() {
        var guess = ApplicantNameGuess.guess("hartmut+asr@example.com");

        assertThat(guess.firstName()).isEmpty();
        assertThat(guess.lastName()).contains("Hartmut");
    }

    @Test
    void prohibitedCharactersAreStrippedFromTheGuessedName() {
        var guess = ApplicantNameGuess.guess("ha<rt>mut@example.com");

        assertThat(guess.lastName()).contains("Hartmut");
    }

    @Test
    void aSegmentThatSanitisesToBlankIsReportedAbsentNotBlank() {
        var guess = ApplicantNameGuess.guess("<>@example.com");

        assertThat(guess.firstName()).isEmpty();
        assertThat(guess.lastName()).isEmpty();
        assertThat(guess.lastName()).isNotEqualTo(Optional.of(""));
    }

    @Test
    void addressWithNoAtDoesNotThrow() {
        var guess = ApplicantNameGuess.guess("nodomainlocalpart");

        assertThat(guess.lastName()).contains("Nodomainlocalpart");
    }

    @Test
    void enteredNameKeepsTheParticlesWithTheLastName() {
        var name = ApplicantNameGuess.fromEnteredName("Jan van der Berg", "info@example.com");

        assertThat(name.firstName()).contains("Jan");
        assertThat(name.lastName()).contains("van der Berg");
    }

    @ParameterizedTest
    @CsvSource(delimiter = '|', value = {
            "Petra de Vries|Petra|de Vries",
            "Jan van Dam|Jan|van Dam",
            "Jan van den Berg|Jan|van den Berg",
            "Els ter Horst|Els|ter Horst",
            "Piet ten Cate|Piet|ten Cate",
            "Kees den Hartog|Kees|den Hartog",
            "Joop der Kinderen|Joop|der Kinderen",
            "Hans von Weizsaecker|Hans|von Weizsaecker",
            "Karl zu Guttenberg|Karl|zu Guttenberg",
            "Karl von und zu Guttenberg|Karl|von und zu Guttenberg",
            "Anna Maria Jansen|Anna Maria|Jansen",
            "Anna Maria de Vries|Anna Maria|de Vries",
            "Jan Van Dam|Jan|Van Dam",
            "Jan Van Damme|Jan|Van Damme",
            "Pieter De Smet|Pieter|De Smet",
            "Karl Von Weizsäcker|Karl|Von Weizsäcker" })
    void enteredNameSplitsAtTheFirstParticle(String entered, String first, String last) {
        var name = ApplicantNameGuess.fromEnteredName(entered, "info@example.com");

        assertThat(name.firstName()).contains(first);
        assertThat(name.lastName()).contains(last);
    }

    @Test
    void enteredParticlePlusSurnameOnlyHasNoFirstName() {
        var name = ApplicantNameGuess.fromEnteredName("van Dam", "info@example.com");

        assertThat(name.firstName()).isEmpty();
        assertThat(name.lastName()).contains("van Dam");
    }

    @Test
    void enteredCapitalisedLeadingParticleIsStillNotAFirstName() {
        var name = ApplicantNameGuess.fromEnteredName("Van Dijk", "info@example.com");

        assertThat(name.firstName()).isEmpty();
        assertThat(name.lastName()).contains("Van Dijk");
    }

    @Test
    void onlyOneSeparateNameFallsBackToTheEnteredName() {
        var onlyFirst = ApplicantNameGuess.fromSeparateNames("Jan", null, "Jan van der Berg", "info@example.com");
        var onlyLast = ApplicantNameGuess.fromSeparateNames(" ", "Berg", "Jan van der Berg", "info@example.com");

        for (var name : java.util.List.of(onlyFirst, onlyLast)) {
            assertThat(name.firstName()).contains("Jan");
            assertThat(name.lastName()).contains("van der Berg");
        }
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = { "  ", "jan.van.dam@example.com" })
    void onlyOneSeparateNameWithoutAUsableFullNameFallsBackToTheEmailGuess(String full) {
        var name = ApplicantNameGuess.fromSeparateNames("Jan", null, full, "jan.van.dam@example.com");

        assertThat(name.firstName()).contains("Jan");
        assertThat(name.lastName()).contains("Van Dam");
    }

    @Test
    void enteredSingleTokenIsTheLastName() {
        var name = ApplicantNameGuess.fromEnteredName("  Berg ", "info@example.com");

        assertThat(name.firstName()).isEmpty();
        assertThat(name.lastName()).contains("Berg");
    }

    @Test
    void separateNamesAreSanitisedLikeAnyEnteredName() {
        var name = ApplicantNameGuess.fromSeparateNames("Jan", "Jansen (Sales)", "Jan Jansen (Sales)",
                "info@example.com");

        assertThat(name.firstName()).contains("Jan");
        assertThat(name.lastName()).contains("Jansen Sales");
    }

    @Test
    void separateNamesThatSanitiseToBlankFallBackToTheEnteredName() {
        var name = ApplicantNameGuess.fromSeparateNames("Jan", "<>", "Jan van der Berg", "info@example.com");

        assertThat(name.firstName()).contains("Jan");
        assertThat(name.lastName()).contains("van der Berg");
    }

    @Test
    void separateNamesAreUsedVerbatimWhenClean() {
        var name = ApplicantNameGuess.fromSeparateNames("Anna Maria", "van der Berg", "ignored", "info@example.com");

        assertThat(name.firstName()).contains("Anna Maria");
        assertThat(name.lastName()).contains("van der Berg");
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = { "   ", "jan.van.dam@example.com", "<>" })
    void placeholderEnteredNameFallsBackToTheEmailGuess(String entered) {
        var name = ApplicantNameGuess.fromEnteredName(entered, "jan.van.dam@example.com");

        assertThat(name.firstName()).contains("Jan");
        assertThat(name.lastName()).contains("Van Dam");
    }
}
