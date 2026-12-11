package org.bdinetwork.marketplace.asr.onboarding;

import java.time.Duration;
import java.util.Optional;

import org.bdinetwork.asr.attribute.EvidenceTypes;
import org.bdinetwork.marketplace.asr.onboarding.gleif.GleifEnricher;
import org.bdinetwork.marketplace.asr.onboarding.kbo.BeKboEnricher;
import org.bdinetwork.marketplace.asr.onboarding.kvk.NlKvkEnricher;
import org.bdinetwork.marketplace.asr.vies.ViesEnricher;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the evidence type each enrichment step declares it writes. The literals are the values the steps record,
/// written out so a renamed constant fails here.
///
/// @implNote The steps are built without collaborators: declaring a type reaches none of them.
@SuppressWarnings("NullAway")
class ProducedEvidenceTypesTest {

    @Test
    @DisplayName("KvK step writes a register extract")
    void nlKvk_writesRegisterExtract() {
        assertThat(new NlKvkEnricher(null, null, null, null).producedEvidenceTypes())
                .containsExactly(EvidenceTypes.REGISTER_EXTRACT);
    }

    @Test
    @DisplayName("KBO step writes a register extract")
    void beKbo_writesRegisterExtract() {
        assertThat(new BeKboEnricher(null, null, null, null).producedEvidenceTypes())
                .containsExactly(EvidenceTypes.REGISTER_EXTRACT);
    }

    @Test
    @DisplayName("VIES step writes a VAT validation")
    void vies_writesVatValidation() {
        assertThat(new ViesEnricher(null, Optional.empty(), Optional.empty(), 1, Duration.ZERO, null, null)
                .producedEvidenceTypes())
                .containsExactly(EvidenceTypes.VAT_VALIDATION);
    }

    @Test
    @DisplayName("GLEIF step writes an LEI check")
    void gleif_writesLeiCheck() {
        assertThat(new GleifEnricher(null, null).producedEvidenceTypes()).containsExactly("LeiCheck");
    }

    @Test
    @DisplayName("both EUID steps write an EUID derivation")
    void euidSteps_writeEuidDerivation() {
        assertThat(new NlEuidEnricher(null).producedEvidenceTypes()).containsExactly("EuidDerivation");
        assertThat(new BeEuidEnricher(null).producedEvidenceTypes()).containsExactly("EuidDerivation");
    }

    @Test
    @DisplayName("BE VAT step writes a VAT derivation")
    void beVat_writesVatDerivation() {
        assertThat(new BeVatEnricher(null).producedEvidenceTypes()).containsExactly("VatDerivation");
    }
}
