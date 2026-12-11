package org.bdinetwork.asr.attribute.internal;

import org.bdinetwork.asr.attribute.AttestationTarget;
import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue.AttestationDeclaration;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.marketplace.asr.document.DocumentEvidenceTypes;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import nl.ctn.asr.onboarding.be.CtnBeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.de.CtnDeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.nl.CtnNlEvidenceTypeCatalogue;

/// Pins where an uploaded register extract may be recorded: Belgium alone declares it, and only as the KBO entry
/// being present.
class RegisterExtractDocumentCatalogueTest {

    private static final String REGISTER_EXTRACT_DOCUMENT = DocumentEvidenceTypes.REGISTER_EXTRACT_DOCUMENT;

    @Test
    @DisplayName("BE declares the uploaded register extract as present on KBO, nothing else")
    void beCatalogue_declaresPresentOnTheKboSchemeOnly() {
        assertThat(new CtnBeEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT_DOCUMENT))
                .containsExactly(new AttestationDeclaration(
                        AttestationTarget.identifierScheme(new SchemeUri("urn:iso6523:0208")),
                        AttestationType.PRESENT));
    }

    @Test
    @DisplayName("NL, DE and the core default do not declare the uploaded register extract")
    void otherCatalogues_doNotDeclareIt() {
        assertThat(new CtnNlEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT_DOCUMENT)).isEmpty();
        assertThat(new CtnDeEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT_DOCUMENT)).isEmpty();
        assertThat(new DefaultEvidenceTypeCatalogue().declarationsFor(REGISTER_EXTRACT_DOCUMENT)).isEmpty();
    }
}
