package org.bdinetwork.marketplace.asr.vies.internal;

import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.marketplace.asr.vies.VatValidations;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain unit test of [VatValidationsImpl]: the verdict a `VatValidation` evidence row records, read from its status
/// and the VIES metadata the VIES step writes into its `reason`.
class VatValidationsImplTest {

    private final VatValidations vatValidations = new VatValidationsImpl();

    @Test
    void verdictOf_approvedEvidenceWithFullMetadata_extractsAllFields() {
        var verdict = vatValidations.verdictOf(evidence(Evidence.Status.Approved,
                "VIES: valid; name=Acme Corporation BV; consultation=WAPIAAAAX0000001"));

        assertThat(verdict.valid()).isTrue();
        assertThat(verdict.traderName()).isEqualTo("Acme Corporation BV");
        assertThat(verdict.consultationNumber()).isEqualTo("WAPIAAAAX0000001");
    }

    @Test
    void verdictOf_rejectedEvidenceWithMaskedName_extractsValidityAndMaskedName() {
        var verdict = vatValidations.verdictOf(evidence(Evidence.Status.Rejected, "VIES: invalid; name=---"));

        assertThat(verdict.valid()).isFalse();
        assertThat(verdict.traderName()).isEqualTo("---");
        assertThat(verdict.consultationNumber()).isNull();
    }

    @Test
    void verdictOf_evidenceWithNullReason_extractsValidityOnly() {
        var verdict = vatValidations.verdictOf(evidence(Evidence.Status.Approved, null));

        assertThat(verdict.valid()).isTrue();
        assertThat(verdict.traderName()).isNull();
        assertThat(verdict.consultationNumber()).isNull();
    }

    @Test
    void verdictOf_blankFields_treatedAsNull() {
        var verdict = vatValidations.verdictOf(evidence(Evidence.Status.Approved,
                "VIES: valid; name=   ; consultation="));

        assertThat(verdict.valid()).isTrue();
        assertThat(verdict.traderName()).isNull();
        assertThat(verdict.consultationNumber()).isNull();
    }

    private static Evidence evidence(Evidence.Status status, @Nullable String reason) {
        var evidence = new Evidence();
        evidence.validationStatus = status;
        evidence.reason = reason;
        return evidence;
    }
}
