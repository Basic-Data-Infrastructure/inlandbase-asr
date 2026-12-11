package org.bdinetwork.asr.attribute.internal;

import java.util.List;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.EvidenceTypeCatalogue;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.ConsumedAttestation;
import org.bdinetwork.marketplace.asr.checks.IdentifierEuidVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierKboVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierKvkVerifiedCheck;
import org.bdinetwork.marketplace.asr.checks.IdentifierLeiVerifiedCheck;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import nl.ctn.asr.onboarding.be.CtnBeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.de.CtnDeEvidenceTypeCatalogue;
import nl.ctn.asr.onboarding.nl.CtnNlEvidenceTypeCatalogue;

/// Pins the pairs each identifier-scheme verification check derives from its evidence types through the real
/// catalogues, composed as CDI injects them.
///
/// @apiNote Lives in this internal zone because [DefaultEvidenceTypeCatalogue] declares the VIES, GLEIF and EUID
///          derivation types these checks read.
class SchemeCheckConsumedAttestationsTest {

    static final List<EvidenceTypeCatalogue> CATALOGUES = List.of(new DefaultEvidenceTypeCatalogue(),
            new CtnNlEvidenceTypeCatalogue(), new CtnBeEvidenceTypeCatalogue(), new CtnDeEvidenceTypeCatalogue());

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final SchemeUri LEI = new SchemeUri("urn:iso6523:0199");

    @Test
    @DisplayName("KvK check consumes the extract's presence and activity on KvK only")
    void kvk_consumesExtractOnKvkScheme() {
        assertThat(new IdentifierKvkVerifiedCheck(CATALOGUES).consumedAttestations()).containsExactlyInAnyOrder(
                new ConsumedAttestation(KVK, AttestationType.PRESENT),
                new ConsumedAttestation(KVK, AttestationType.ACTIVE));
    }

    @Test
    @DisplayName("KBO check consumes the extract's presence and activity on KBO only")
    void kbo_consumesExtractOnKboScheme() {
        assertThat(new IdentifierKboVerifiedCheck(CATALOGUES).consumedAttestations()).containsExactlyInAnyOrder(
                new ConsumedAttestation(KBO, AttestationType.PRESENT),
                new ConsumedAttestation(KBO, AttestationType.ACTIVE));
    }

    @Test
    @DisplayName("EUID check consumes the derivation, not the DE register extract")
    void euid_consumesDerivationOnly() {
        assertThat(new IdentifierEuidVerifiedCheck(CATALOGUES).consumedAttestations())
                .containsExactly(new ConsumedAttestation(EUID, AttestationType.DERIVED));
    }

    @Test
    @DisplayName("LEI check consumes the GLEIF derivation")
    void lei_consumesGleifDerivation() {
        assertThat(new IdentifierLeiVerifiedCheck(CATALOGUES).consumedAttestations())
                .containsExactly(new ConsumedAttestation(LEI, AttestationType.DERIVED));
    }

    @Test
    @DisplayName("no catalogue, nothing consumed")
    void withoutCatalogues_consumesNothing() {
        assertThat(new IdentifierKvkVerifiedCheck(List.of()).consumedAttestations()).isEmpty();
    }
}
