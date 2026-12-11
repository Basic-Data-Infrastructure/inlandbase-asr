package org.bdinetwork.asr.attribute.internal;

import java.util.List;

import org.bdinetwork.asr.attribute.AttestationTarget;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue;
import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.asr.attribute.entity.OnboardingDecisionAttribute;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.assertj.core.api.Assertions.assertThat;

import nl.ctn.asr.onboarding.be.CtnBeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.de.CtnDeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.nl.CtnNlEvidenceTypeCatalogue;

/// [EvidenceTypeCatalogue] is resolved by Intake Country the same way as
/// [org.bdinetwork.asr.onboarding.OnboardingEvaluator]: [EvidenceTypeCatalogues] is `@ApplicationScoped` and
/// package-private, but this test lives in the same package (`org.bdinetwork.asr.attribute.internal`), so it constructs
/// the resolver directly — through its own [EvidenceTypeCatalogues#declarationsFor(String, String)] — rather than only
/// against the country catalogues it composes.
class EvidenceTypeCatalogueResolutionTest {

    private static final String REGISTER_EXTRACT = EvidenceTypes.REGISTER_EXTRACT;

    @Test
    void eachCountryCatalogueSupportsOnlyItsOwnCountry() {
        var nl = new CtnNlEvidenceTypeCatalogue();
        var be = new CtnBeEvidenceTypeCatalogue();
        var de = new CtnDeEvidenceTypeCatalogue();

        assertThat(nl.supports("NL")).isTrue();
        assertThat(nl.supports("BE")).isFalse();
        assertThat(nl.supports("DE")).isFalse();

        assertThat(be.supports("BE")).isTrue();
        assertThat(be.supports("NL")).isFalse();

        assertThat(de.supports("DE")).isTrue();
        assertThat(de.supports("NL")).isFalse();
    }

    @Test
    void coreDefaultSupportsEveryCountry() {
        var core = new DefaultEvidenceTypeCatalogue();

        assertThat(core.supports("NL")).isTrue();
        assertThat(core.supports("BE")).isTrue();
        assertThat(core.supports("DE")).isTrue();
        assertThat(core.supports("")).isTrue();
    }

    @Test
    void nlBeAndDeDeclareDistinguishableRegisterExtractTargets() {
        var nlTargets = new CtnNlEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT).stream()
                .map(EvidenceTypeCatalogue.AttestationDeclaration::target).toList();
        var beTargets = new CtnBeEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT).stream()
                .map(EvidenceTypeCatalogue.AttestationDeclaration::target).toList();
        var deTargets = new CtnDeEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT).stream()
                .map(EvidenceTypeCatalogue.AttestationDeclaration::target).toList();

        assertThat(nlTargets).isNotEmpty().doesNotContainAnyElementsOf(beTargets)
                .doesNotContainAnyElementsOf(deTargets);
        assertThat(beTargets).isNotEmpty().doesNotContainAnyElementsOf(deTargets);
    }

    /// TDR-INLANDBASE-0081: the CTN use case no longer derives an RSIN, so the NL Register Extract attests none.
    @Test
    void nlRegisterExtract_declaresNoRsinDerivation() {
        var rsinScheme = new org.bdinetwork.asr.common.SchemeUri("urn:bdi:legal-id:rsin");

        assertThat(new CtnNlEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT))
                .extracting(EvidenceTypeCatalogue.AttestationDeclaration::target)
                .doesNotContain(org.bdinetwork.asr.attribute.AttestationTarget.identifierScheme(rsinScheme));
    }

    @Test
    void resolverReturnsEachCountrysOwnRegisterExtractDeclarations() {
        var core = new DefaultEvidenceTypeCatalogue();
        var nl = new CtnNlEvidenceTypeCatalogue();
        var be = new CtnBeEvidenceTypeCatalogue();
        var de = new CtnDeEvidenceTypeCatalogue();
        var resolver = new EvidenceTypeCatalogues(List.of(core, nl, be, de));

        // The core default declares nothing for REGISTER_EXTRACT, so the resolved set for each country is exactly
        // that country's own declaration — proving the resolver reaches the country catalogue, not just that the
        // catalogues themselves differ (which the test above already shows).
        assertThat(resolver.declarationsFor(REGISTER_EXTRACT, "nl")).isEqualTo(nl.declarationsFor(REGISTER_EXTRACT));
        assertThat(resolver.declarationsFor(REGISTER_EXTRACT, "BE")).isEqualTo(be.declarationsFor(REGISTER_EXTRACT));
        assertThat(resolver.declarationsFor(REGISTER_EXTRACT, "DE")).isEqualTo(de.declarationsFor(REGISTER_EXTRACT));
    }

    /// A mandate and an eHerkenning step-up prove who signs, not who the person is (ADR-00032 §3): they declare
    /// `signatory` only, on the signed Terms and Conditions and on any identifier, for every Intake Country.
    @ParameterizedTest
    @CsvSource(nullValues = "null", textBlock = """
            Mandate, NL
            Mandate, BE
            Mandate, DE
            Mandate, null
            EHerkenning, NL
            EHerkenning, BE
            EHerkenning, DE
            EHerkenning, null
            """)
    void signatoryEvidence_declaresSignatoryOnly(String evidenceType, String intakeCountry) {
        var resolver = new EvidenceTypeCatalogues(List.of(new DefaultEvidenceTypeCatalogue(),
                new CtnNlEvidenceTypeCatalogue(), new CtnBeEvidenceTypeCatalogue(), new CtnDeEvidenceTypeCatalogue()));

        var declarations = resolver.declarationsFor(evidenceType, intakeCountry);

        assertThat(declarations).extracting(EvidenceTypeCatalogue.AttestationDeclaration::attestationType)
                .doesNotContain(AttestationType.IDENTITY);
        assertThat(declarations).contains(
                new EvidenceTypeCatalogue.AttestationDeclaration(
                        AttestationTarget.decisionAttribute(OnboardingDecisionAttribute.TERMS_AND_CONDITIONS_ACCEPTED),
                        AttestationType.SIGNATORY),
                new EvidenceTypeCatalogue.AttestationDeclaration(AttestationTarget.anyIdentifierScheme(),
                        AttestationType.SIGNATORY));
    }
}
