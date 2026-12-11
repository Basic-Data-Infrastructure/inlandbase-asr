package org.bdinetwork.marketplace.asr.eherkenning.internal;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// Plain-JUnit proof of the eHerkenning LoA vocabulary: which wire value stands for which assurance level, and that
/// only substantial or higher is accepted.
class EHerkenningAssuranceTest {

    private final EHerkenningAssurance assurance = new EHerkenningAssurance(
            EHerkenningClaimVerificationProvider.DEFAULT_SUBSTANTIAL_LOA,
            EHerkenningClaimVerificationProvider.DEFAULT_HIGH_LOA);

    @ParameterizedTest
    @ValueSource(strings = { "loa3", "EH3", "urn:etoegang:core:assurance-class:loa3" })
    @DisplayName("loa3 forms are substantial")
    void levelOf_loa3Forms_isSubstantial(String loa) {
        assertThat(assurance.levelOf(loa)).isEqualTo(AssuranceLevel.SUBSTANTIAL);
    }

    @ParameterizedTest
    @ValueSource(strings = { "loa4", "EH4", "urn:etoegang:core:assurance-class:loa4" })
    @DisplayName("loa4 forms are high")
    void levelOf_loa4Forms_isHigh(String loa) {
        assertThat(assurance.levelOf(loa)).isEqualTo(AssuranceLevel.HIGH);
    }

    @Test
    @DisplayName("the plain words substantial and high map to their levels and pass")
    void levelOf_plainWords_mapToLevels() {
        assertThat(assurance.levelOf("substantial")).isEqualTo(AssuranceLevel.SUBSTANTIAL);
        assertThat(assurance.levelOf("high")).isEqualTo(AssuranceLevel.HIGH);
        assertThatCode(() -> {
            assurance.requireSubstantial("substantial");
            assurance.requireSubstantial("high");
        }).doesNotThrowAnyException();
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = { "loa2", "EH2", "loa2plus", "", "nonsense", "Substantial", "HIGH" })
    @DisplayName("below loa3, unknown or missing is low")
    void levelOf_belowSubstantialOrUnknown_isLow(String loa) {
        assertThat(assurance.levelOf(loa)).isEqualTo(AssuranceLevel.LOW);
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = { "loa2", "", "Substantial", "HIGH" })
    @DisplayName("case variants, loa2, empty and missing are refused")
    void requireSubstantial_belowSubstantialOrUnknown_throws(String loa) {
        assertThatThrownBy(() -> assurance.requireSubstantial(loa))
                .isInstanceOf(InsufficientAssuranceException.class);
    }

    @Test
    @DisplayName("loa2 is refused")
    void requireSubstantial_loa2_throwsInsufficientAssurance() {
        assertThatThrownBy(() -> assurance.requireSubstantial("loa2"))
                .isInstanceOf(InsufficientAssuranceException.class)
                .hasMessageContaining("loa2");
    }

    @Test
    @DisplayName("loa3 and loa4 pass")
    void requireSubstantial_substantialOrHigh_passes() {
        assertThatCode(() -> {
            assurance.requireSubstantial("loa3");
            assurance.requireSubstantial("loa4");
        }).doesNotThrowAnyException();
    }
}
