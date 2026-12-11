package org.bdinetwork.asr.common;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class SchemeUriTest {

    @Test
    void constructor_iso6523Scheme_normalizesCaseAndWhitespace() {
        var scheme = new SchemeUri("  URN:ISO6523:0106 ");

        assertThat(scheme.value()).isEqualTo("urn:iso6523:0106");
    }

    @Test
    void constructor_bdiFallbackScheme_accepted() {
        var scheme = new SchemeUri("urn:bdi:legal-id:eori");

        assertThat(scheme.value()).isEqualTo("urn:bdi:legal-id:eori");
    }

    @Test
    void constructor_uppercaseFallbackToken_normalizedToLowercase() {
        var scheme = new SchemeUri("URN:BDI:LEGAL-ID:EORI");

        assertThat(scheme.value()).isEqualTo("urn:bdi:legal-id:eori");
    }

    @Test
    void constructor_hyphenatedFallbackToken_accepted() {
        var scheme = new SchemeUri("urn:bdi:legal-id:some-future-scheme");

        assertThat(scheme.value()).isEqualTo("urn:bdi:legal-id:some-future-scheme");
    }

    @Test
    void constructor_threeDigitIcd_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> new SchemeUri("urn:iso6523:106"))
                .withMessageContaining("urn:iso6523:106");
    }

    @Test
    void constructor_nonNumericIcd_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> new SchemeUri("urn:iso6523:kvk1"));
    }

    @Test
    void constructor_unknownNamespace_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> new SchemeUri("urn:other:0106"));
    }

    @Test
    void constructor_emptyFallbackToken_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> new SchemeUri("urn:bdi:legal-id:"));
    }

    @Test
    void toString_returnsBareUri() {
        assertThat(new SchemeUri("urn:iso6523:0106")).hasToString("urn:iso6523:0106");
    }
}
