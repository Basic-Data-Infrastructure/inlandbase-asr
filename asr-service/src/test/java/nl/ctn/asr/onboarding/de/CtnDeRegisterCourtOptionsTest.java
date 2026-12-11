package nl.ctn.asr.onboarding.de;

import java.lang.reflect.RecordComponent;
import java.text.Collator;
import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;

import org.bdinetwork.asr.onboarding.FieldOption;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import nl.ctn.asr.onboarding.BrisCourtCodes;
import nl.ctn.asr.onboarding.de.dto.CreateDeOnboardingReq;

/// Plain-JUnit (no Quarkus, no database) proof of how the CTN DE wizard turns the CSV-backed register-court table into
/// the option set its intake descriptor serves: the stored German court name is the value the intake accepts back, the
/// `Amtsgericht `-prefixed form is display only, and the list is collated as a German reader expects. Which intake field
/// the set is keyed on is proved at the HTTP seam, in `OnboardingUrlResourceTest`.
class CtnDeRegisterCourtOptionsTest {

    /// Derived, not restated: the option set must offer every court the table holds and no more. The court total's one
    /// authoritative literal lives in `BrisCourtCodesTest`, which is where a truncated or doubled table is caught.
    private static final int EXPECTED_COURT_COUNT = BrisCourtCodes.courtNames().size();

    private static final CtnDeOnboardingProvider PROVIDER = providerWithoutCollaborators();

    /// The option set as the SPI publishes it — the surface the core actually reads, rather than a package-private
    /// accessor kept alive only for this test.
    private static List<FieldOption> registerCourtOptions() {
        return Objects.requireNonNull(PROVIDER.fieldOptions().get(CtnDeOnboardingProvider.REGISTER_COURT_FIELD),
                "the DE provider offers no option set for " + CtnDeOnboardingProvider.REGISTER_COURT_FIELD);
    }

    /// The provider with none of its collaborators: the option set is built at class initialisation from the court
    /// table alone, so [CtnDeOnboardingProvider#fieldOptions()] reaches neither the intake callback, nor the editor, nor
    /// the caller's identity, and a container would add nothing to prove.
    @SuppressWarnings("NullAway") // the three collaborators are unreachable from the method under test
    private static CtnDeOnboardingProvider providerWithoutCollaborators() {
        return new CtnDeOnboardingProvider(null, null, null);
    }

    @Test
    @DisplayName("every court offers its stored name as the value, the Amtsgericht form as the label and its EUID code")
    void registerCourtOptions_valueIsStoredNameLabelIsPrefixedAndCodeIsTheEuidSegment() {
        var options = registerCourtOptions();

        assertThat(options).hasSize(EXPECTED_COURT_COUNT).contains(
                new FieldOption("München", "Amtsgericht München", "D2601V"),
                new FieldOption("Köln", "Amtsgericht Köln", "R3306"),
                new FieldOption("Coesfeld", "Amtsgericht Coesfeld", "R2707"));
        assertThat(options).allSatisfy(option -> {
            assertThat(option.value()).isNotBlank().doesNotStartWith("Amtsgericht ");
            assertThat(option.label()).isEqualTo("Amtsgericht " + option.value());
            assertThat(option.code()).isEqualTo(BrisCourtCodes.codeFor(option.value()).orElseThrow());
        });
    }

    @Test
    @DisplayName("courts sort by label under German collation, not by code point")
    void registerCourtOptions_sortsUmlautsAsTheirBaseLetter() {
        // The independent source of truth is a German reader's ordering, where ö files under o and ü under u. The table's
        // own file order is code-point order, which puts every umlaut name after "z" — so these three pairs would come
        // out reversed if the list were left unsorted or sorted with String.compareTo.
        var labels = registerCourtOptions().stream().map(FieldOption::label).toList();

        assertThat(indexOf(labels, "Amtsgericht Memmingen")).isLessThan(indexOf(labels, "Amtsgericht Mönchengladbach"));
        assertThat(indexOf(labels, "Amtsgericht Mönchengladbach")).isLessThan(indexOf(labels, "Amtsgericht Montabaur"));
        assertThat(indexOf(labels, "Amtsgericht München")).isLessThan(indexOf(labels, "Amtsgericht Münster"));
        assertThat(indexOf(labels, "Amtsgericht Münster")).isLessThan(indexOf(labels, "Amtsgericht Zweibrücken"));
    }

    @Test
    @DisplayName("the option order matches an independently derived German-collated order")
    void registerCourtOptions_matchesIndependentlyDerivedGermanOrder() {
        // Independent of CtnDeOnboardingProvider's own sort: this test builds its own expected order straight from
        // the raw court-name source and a fresh Collator, mirroring BrisCourtCodesTest's own pattern, so a real
        // regression in the provider's collation (e.g. swapping in String::compareTo, or leaving the source
        // unsorted) is caught rather than a self-comparison that can never fail.
        var germanCollation = Collator.getInstance(Locale.GERMAN);
        var expectedLabelOrder = BrisCourtCodes.courtNames().stream().map(court -> "Amtsgericht " + court)
                .sorted(Comparator.comparing(label -> (String) label, germanCollation)).toList();

        var actualLabelOrder = registerCourtOptions().stream().map(FieldOption::label).toList();

        assertThat(actualLabelOrder).containsExactlyElementsOf(expectedLabelOrder);
    }

    /// The frontend binds its court picker to the option set keyed by the intake field's own name, so a rename of the
    /// DTO component that left the key behind would empty the picker with no error anywhere. This assertion is that
    /// mirror's only guard: renaming `registerCourt` in [CreateDeOnboardingReq] turns it red.
    @Test
    @DisplayName("the option-set key names an intake DTO component, so a rename cannot silently empty the picker")
    void registerCourtField_namesAComponentOfTheIntakeDto() {
        var componentNames = Arrays.stream(CreateDeOnboardingReq.class.getRecordComponents())
                .map(RecordComponent::getName).toList();

        assertThat(componentNames).contains(CtnDeOnboardingProvider.REGISTER_COURT_FIELD);
    }

    /// Fails the test loudly rather than silently comparing `-1` when a court the assertion names is absent.
    private static int indexOf(List<String> labels, String label) {
        assertThat(labels).contains(label);
        return labels.indexOf(label);
    }
}
