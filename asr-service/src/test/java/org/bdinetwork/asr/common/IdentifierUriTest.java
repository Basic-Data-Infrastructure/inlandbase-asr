package org.bdinetwork.asr.common;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

class IdentifierUriTest {

    @Test
    void of_kvkIdentifier_parsesSchemeAndValue() {
        var identifier = IdentifierUri.of("urn:iso6523:0106:68750110");

        assertThat(identifier.scheme()).isEqualTo(new SchemeUri("urn:iso6523:0106"));
        assertThat(identifier.value()).isEqualTo("68750110");
    }

    @Test
    void of_vatIdentifier_preservesValueCasing() {
        var identifier = IdentifierUri.of("URN:BDI:LEGAL-ID:VAT:NL861785721B01");

        assertThat(identifier.scheme()).isEqualTo(new SchemeUri("urn:bdi:legal-id:vat"));
        assertThat(identifier.value()).isEqualTo("NL861785721B01");
    }

    @Test
    void of_uppercaseSchemePart_normalizesToCanonicalUri() {
        var identifier = IdentifierUri.of(" URN:ISO6523:0106:68750110 ");

        assertThat(identifier.uri()).isEqualTo("urn:iso6523:0106:68750110");
    }

    @Test
    void uri_canonicalInput_roundTrips() {
        var canonical = "urn:bdi:legal-id:vat:NL861785721B01";

        assertThat(IdentifierUri.of(canonical).uri()).isEqualTo(canonical);
    }

    @Test
    void of_schemeOnlyUri_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> IdentifierUri.of("urn:iso6523:0106"));
    }

    @Test
    void of_emptyValue_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> IdentifierUri.of("urn:iso6523:0106:"));
    }

    @Test
    void of_valueWithWhitespace_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> IdentifierUri.of("urn:iso6523:0106:68 750110"));
    }

    @Test
    void of_noColonAtAll_rejected() {
        assertThatIllegalArgumentException().isThrownBy(() -> IdentifierUri.of("68750110"))
                .withMessageContaining("68750110");
    }

    @Test
    void constructor_valueWithColon_rejected() {
        var scheme = new SchemeUri("urn:iso6523:0106");

        assertThatIllegalArgumentException().isThrownBy(() -> new IdentifierUri(scheme, "687:50110"));
    }

    @Test
    void toString_returnsFullUri() {
        assertThat(IdentifierUri.of("urn:iso6523:0106:68750110")).hasToString("urn:iso6523:0106:68750110");
    }
}
