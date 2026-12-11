package org.bdinetwork.asr.common;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;
import static org.assertj.core.api.Assertions.assertThatNoException;

/// Pins the scheme-keyed identifier minting contract: a registered scheme's normaliser is applied to the raw value
/// before constructing the [IdentifierUri]; an unregistered scheme falls through to identity (strip-only via the
/// existing constructor), never throwing.
///
/// @see SchemeMint
/// @see Normaliser
class SchemeMintTest {

    private static final SchemeUri SCHEME_0208 = new SchemeUri("urn:iso6523:0208");
    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri SCHEME_EUID = new SchemeUri("urn:bdi:legal-id:euid");
    private static final SchemeUri SCHEME_RSIN = new SchemeUri("urn:bdi:legal-id:rsin");
    private static final SchemeUri SCHEME_VAT = new SchemeUri("urn:bdi:legal-id:vat");

    private final SchemeMint mint = SchemeMint.defaults();

    @Test
    void mint_belgianEnterpriseNumberWithDots_stripsDotsToCanonicalValue() {
        var identifier = mint.mint(SCHEME_0208, "0439.291.125");

        assertThat(identifier.value()).isEqualTo("0439291125");
    }

    @Test
    void mint_dutchKvkNumberBareDigits_returnsUnchanged() {
        var identifier = mint.mint(SCHEME_0106, "68750110");

        assertThat(identifier.value()).isEqualTo("68750110");
    }

    @Test
    void mint_dutchKvkNumberWithSpaces_stripsSpacesToCanonicalValue() {
        var identifier = mint.mint(SCHEME_0106, "687 501 10");

        assertThat(identifier.value()).isEqualTo("68750110");
    }

    @Test
    void mint_unregisteredScheme_returnsIdentityAndNeverThrows() {
        assertThatNoException().isThrownBy(() -> mint.mint(SCHEME_EUID, "DEK1101R.HRB12345"));

        var identifier = mint.mint(SCHEME_EUID, "DEK1101R.HRB12345");

        assertThat(identifier.value()).isEqualTo("DEK1101R.HRB12345");
    }

    /// The RSIN scheme is BDI-owned (`urn:bdi:legal-id:rsin`): the COMP-190 pre-build lookup found no ISO 6523 ICD for
    /// a bare RSIN (0190 is the derived OIN, not the RSIN) — see docs/ai/research/kvk-api-research.md, appendix. RSIN is
    /// digits-only, so separators strip like the other national register numbers.
    @Test
    void mint_rsinWithSeparators_stripsToCanonicalDigits() {
        var identifier = mint.mint(SCHEME_RSIN, "8577.24.694");

        assertThat(identifier.value()).isEqualTo("857724694");
        assertThat(identifier.uri()).isEqualTo("urn:bdi:legal-id:rsin:857724694");
    }

    @Test
    void mint_belgianVatWithDots_stripsDotsToCanonicalValue() {
        var identifier = mint.mint(SCHEME_VAT, "BE0439.291.125");

        assertThat(identifier.value()).isEqualTo("BE0439291125");
    }

    /// A line break inside a typed or pasted register number is never part of it, so no scheme keeps one — and none
    /// reaches a log line through a refusal's message.
    @ParameterizedTest
    @ValueSource(ints = { 0x0A, 0x0B, 0x0C, 0x0D, 0x85, 0x2028, 0x2029 })
    @DisplayName("unregistered scheme strip every line break kind")
    void mint_unregisteredSchemeWithLineBreak_stripsTheLineBreak(int lineBreak) {
        var identifier = mint.mint(SCHEME_EUID, "DEK1101R.HRB123" + Character.toString(lineBreak) + "45");

        assertThat(identifier.value()).isEqualTo("DEK1101R.HRB12345");
    }

    @Test
    @DisplayName("refused value message carry no line break")
    void mint_refusedValueWithLineBreak_messageHasNoLineBreak() {
        assertThatIllegalArgumentException()
                .isThrownBy(() -> mint.mint(SCHEME_EUID, "DEK1101R.HRB12:\n2026-10-22 ERROR forged"))
                .satisfies(refused -> assertThat(refused.getMessage()).doesNotContain("\n"));
    }

    @Test
    void mint_belgianWithOnlyDigits_noChange() {
        var identifier = mint.mint(SCHEME_0208, "0314595873");

        assertThat(identifier.value()).isEqualTo("0314595873");
    }
}
