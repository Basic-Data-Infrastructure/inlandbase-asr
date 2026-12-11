package org.bdinetwork.asr.attribute.internal;

import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import org.bdinetwork.asr.attribute.DeclaredEvidenceTypes;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import nl.ctn.asr.onboarding.be.CtnBeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.de.CtnDeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.nl.CtnNlEvidenceTypeCatalogue;

/// The evidence-type list this test checks is [DeclaredEvidenceTypes], derived reflectively from [EvidenceTypes] and
/// the marketplace `EVIDENCE_TYPE` constants — never copied from a ticket or a TDR, so this test still catches a type
/// nobody wrote down.
///
/// @apiNote The close-out for TDR-CORE-0067 records a red-then-green here: removing one country's declaration for a type
///          this test asserts must fail, naming that (country, type) pair, before the declaration is restored.
class EvidenceTypeCatalogueCoverageTest {

    private static final List<String> COUNTRIES = List.of("NL", "BE", "DE");

    // Composed exactly as the CDI resolver is (EvidenceTypeCatalogues, @All-injected in production): this test
    // proves coverage through the same resolution path the resolver test proves resolution through, rather than
    // re-implementing the union by hand.
    private static final EvidenceTypeCatalogues RESOLVER = new EvidenceTypeCatalogues(
            List.of(new DefaultEvidenceTypeCatalogue(), new CtnNlEvidenceTypeCatalogue(),
                    new CtnBeEvidenceTypeCatalogue(), new CtnDeEvidenceTypeCatalogue()));

    /// The evidence types the core default declares, written out rather than read from it: where no country catalogue
    /// applies, these and only these resolve.
    private static final Set<String> CORE_DEFAULT_TYPES = Set.of(EvidenceTypes.ADMIN_JUDGEMENT,
            EvidenceTypes.TERMS_AND_CONDITIONS_SIGNATURE, "LeiCheck", EvidenceTypes.VAT_VALIDATION, "VatDerivation",
            "EuidDerivation", "EHerkenning", "Mandate", EvidenceTypes.KVK_CHECK, EvidenceTypes.VAT_CHECK,
            EvidenceTypes.DNS_VERIFICATION, EvidenceTypes.EMAIL_VERIFICATION, EvidenceTypes.ONBOARDING_APPROVAL);

    /// The evidence types only some countries admit, with those countries: every other country's catalogues must leave
    /// them undeclared, so that an upload of that type is refused there.
    private static final Map<String, Set<String>> COUNTRY_SCOPED_TYPES = Map
            .of(DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT, Set.of("BE"));

    @Test
    void derivedEvidenceTypeListIsNonEmpty() {
        assertThat(derivedEvidenceTypes()).isNotEmpty();
    }

    @ParameterizedTest(name = "{0} in {1}")
    @MethodSource("evidenceTypesTimesCountries")
    void everyEvidenceTypeHasACatalogueEntryForEveryCountry(String evidenceType, String country) {
        var declarations = RESOLVER.declarationsFor(evidenceType, country);
        assertThat(declarations)
                .as("no EvidenceTypeCatalogue declares an attestation for evidence type \"%s\" in country \"%s\""
                        + " (core default + %s's own catalogue, composed as EvidenceTypeCatalogues does)", evidenceType,
                        country, country)
                .isNotEmpty();
    }

    @ParameterizedTest(name = "{0} outside {1}")
    @MethodSource("countryScopedTypesTimesOtherCountries")
    void aCountryScopedEvidenceType_isUndeclaredElsewhere(String evidenceType, String country) {
        assertThat(RESOLVER.declarationsFor(evidenceType, country))
                .as("evidence type \"%s\" is admitted only in %s, yet \"%s\" declares it", evidenceType,
                        COUNTRY_SCOPED_TYPES.get(evidenceType), country)
                .isEmpty();
    }

    @Test
    void everyCountryScopedEvidenceType_isAPublishedType() {
        assertThat(derivedEvidenceTypes()).containsAll(COUNTRY_SCOPED_TYPES.keySet());
    }

    /// An unstamped request and one whose country no catalogue claims both fall back to the core default alone.
    @ParameterizedTest(name = "Intake Country {0}")
    @NullSource
    @ValueSource(strings = "FR")
    void withoutACountryCatalogue_onlyTheCoreDefaultTypesResolve(@Nullable String country) {
        var resolving = derivedEvidenceTypes().stream()
                .filter(type -> !RESOLVER.declarationsFor(type, country).isEmpty()).collect(Collectors.toSet());

        assertThat(resolving).isEqualTo(CORE_DEFAULT_TYPES);
    }

    @ParameterizedTest(name = "Intake Country {0}")
    @NullSource
    @ValueSource(strings = "FR")
    void withoutACountryCatalogue_aRegisterExtractIsRefused(@Nullable String country) {
        var kvkNumber = new LegalEntityIdentifier();
        kvkNumber.identifierUri = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "12345678");

        assertThatThrownBy(() -> RESOLVER.attestationTypes(EvidenceTypes.REGISTER_EXTRACT, country, kvkNumber))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining(EvidenceTypes.REGISTER_EXTRACT);
    }

    static List<org.junit.jupiter.params.provider.Arguments> evidenceTypesTimesCountries() {
        return derivedEvidenceTypes().stream()
                .flatMap(type -> COUNTRIES.stream().filter(country -> admits(country, type))
                        .map(country -> org.junit.jupiter.params.provider.Arguments.of(type, country)))
                .toList();
    }

    static List<org.junit.jupiter.params.provider.Arguments> countryScopedTypesTimesOtherCountries() {
        return COUNTRY_SCOPED_TYPES.keySet().stream()
                .flatMap(type -> COUNTRIES.stream().filter(country -> !admits(country, type))
                        .map(country -> org.junit.jupiter.params.provider.Arguments.of(type, country)))
                .toList();
    }

    private static boolean admits(String country, String evidenceType) {
        return COUNTRY_SCOPED_TYPES.getOrDefault(evidenceType, Set.copyOf(COUNTRIES)).contains(country);
    }

    private static Set<String> derivedEvidenceTypes() {
        return DeclaredEvidenceTypes.all();
    }
}
