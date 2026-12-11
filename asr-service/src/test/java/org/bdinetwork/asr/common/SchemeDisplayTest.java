package org.bdinetwork.asr.common;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the scheme-keyed display contract: a registered scheme renders its human label, an unregistered scheme falls
/// back to the bare self-describing URI (lossless, never throws). No reverse URI -> native parse exists.
class SchemeDisplayTest {

    private final SchemeDisplay display = SchemeDisplay.defaults();

    @Test
    void label_kvkIdentifier_rendersKvkPrefixedValue() {
        var kvk = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "68750110");

        assertThat(display.label(kvk)).isEqualTo("KvK 68750110");
    }

    @Test
    void label_kboIdentifier_rendersKboPrefixedValue() {
        var kbo = new IdentifierUri(new SchemeUri("urn:iso6523:0208"), "0314595873");

        assertThat(display.label(kbo)).isEqualTo("KBO 0314595873");
    }

    @Test
    void label_euidIdentifier_rendersEuidPrefixedValue() {
        // Also the representation for German Handelsregister entries, which have no scheme of their own (ADR-00011).
        var euid = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:euid"), "DED2601V.HRB12345");

        assertThat(display.label(euid)).isEqualTo("EUID DED2601V.HRB12345");
    }

    @Test
    void label_leiIdentifier_rendersLeiPrefixedValue() {
        var lei = new IdentifierUri(new SchemeUri("urn:iso6523:0199"), "529900T8BM49AURSDO55");

        assertThat(display.label(lei)).isEqualTo("LEI 529900T8BM49AURSDO55");
    }

    @Test
    void label_eoriIdentifier_rendersEoriPrefixedValue() {
        var eori = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:eori"), "NL123456789");

        assertThat(display.label(eori)).isEqualTo("EORI NL123456789");
    }

    @Test
    void label_vatIdentifier_rendersVatPrefixedValue() {
        var vat = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:vat"), "NL861785721B01");

        assertThat(display.label(vat)).isEqualTo("VAT NL861785721B01");
    }

    @Test
    void label_rsinIdentifier_rendersRsinPrefixedValue() {
        var rsin = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:rsin"), "123456782");

        assertThat(display.label(rsin)).isEqualTo("RSIN 123456782");
    }

    @Test
    void label_unregisteredScheme_fallsBackToBareUri() {
        // GLN (ADR-00011: a future/example scheme, mapped nowhere in code) — a genuinely unregistered scheme.
        var unknown = new IdentifierUri(new SchemeUri("urn:iso6523:0088"), "1234567890128");

        assertThat(display.label(unknown)).isEqualTo("urn:iso6523:0088:1234567890128");
    }

    @Test
    void prefix_registeredScheme_isTheLabelPrefix() {
        assertThat(display.prefix(new SchemeUri("urn:iso6523:0208"))).contains("KBO");
    }

    @Test
    void prefix_unregisteredScheme_isEmpty() {
        assertThat(display.prefix(new SchemeUri("urn:iso6523:0088"))).isEmpty();
    }
}
