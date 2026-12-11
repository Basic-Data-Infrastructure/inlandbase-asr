package org.bdinetwork.marketplace.asr.checks;

import java.util.Optional;

import org.bdinetwork.asr.attribute.AttestationType;
import org.bdinetwork.asr.attribute.RegisterExtractsStub;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.ConsumedAttestation;
import org.bdinetwork.marketplace.asr.vies.internal.VatValidationsImpl;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the (target scheme, Attestation Type) pairs each register and VAT check declares it consumes.
class ConsumedAttestationsTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri VAT = new SchemeUri("urn:bdi:legal-id:vat");

    @Test
    @DisplayName("entry-present check consumes the register extract's presence on every register scheme")
    void registerEntryPresent_consumesPresentOnEveryRegisterScheme() {
        assertThat(new RegisterEntryPresentCheck().consumedAttestations())
                .containsExactlyInAnyOrder(new ConsumedAttestation(KVK, AttestationType.PRESENT),
                        new ConsumedAttestation(KBO, AttestationType.PRESENT));
    }

    @Test
    @DisplayName("active check consumes the register extract's activity on every register scheme")
    void registerActive_consumesActiveOnEveryRegisterScheme() {
        assertThat(new RegisterActiveCheck(RegisterExtractsStub.noExtract()).consumedAttestations())
                .containsExactlyInAnyOrder(new ConsumedAttestation(KVK, AttestationType.ACTIVE),
                        new ConsumedAttestation(KBO, AttestationType.ACTIVE));
    }

    @Test
    @DisplayName("name-match check consumes the register extract's presence, not the optional VIES name")
    void registerNameMatch_consumesPresentOnEveryRegisterScheme() {
        assertThat(new RegisterNameMatchCheck(RegisterExtractsStub.noExtract(), new VatValidationsImpl())
                .consumedAttestations())
                .containsExactlyInAnyOrder(new ConsumedAttestation(KVK, AttestationType.PRESENT),
                        new ConsumedAttestation(KBO, AttestationType.PRESENT));
    }

    @Test
    @DisplayName("VAT-valid check consumes the VIES verdict on the VAT scheme")
    void identifierVatValid_consumesActiveOnVatScheme() {
        assertThat(new IdentifierVatValidCheck().consumedAttestations())
                .containsExactly(new ConsumedAttestation(VAT, AttestationType.ACTIVE));
    }

    @Test
    @DisplayName("blocked-writes check reads the enrichment run, so it declares nothing")
    void registerNoBlockedWrites_declaresNothing() {
        assertThat(new RegisterNoBlockedWritesCheck(requestId -> Optional.empty()).consumedAttestations()).isEmpty();
    }

    @Test
    @DisplayName("a check reading no enricher output declares nothing by default")
    void defaultCheck_declaresNothing() {
        assertThat(new IdentifierPresentCheck().consumedAttestations()).isEmpty();
    }
}
