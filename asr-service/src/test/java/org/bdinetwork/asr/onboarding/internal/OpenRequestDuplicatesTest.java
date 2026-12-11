package org.bdinetwork.asr.onboarding.internal;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the duplicate-open-request message formatting in [OpenRequestDuplicates#duplicate]: a registered scheme renders
/// its human display label, while an unregistered scheme falls back to its bare URI.
class OpenRequestDuplicatesTest {

    @Test
    void duplicate_kvkIdentifier_rendersKvkLabelInMessage() {
        var kvk = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "06101449");

        var exception = OpenRequestDuplicates.duplicate(kvk);

        assertThat(exception.getMessage())
                .isEqualTo("An onboarding request for KvK 06101449 is already in progress");
    }

    @Test
    void duplicate_kboIdentifier_rendersKboLabelInMessage() {
        var kbo = new IdentifierUri(new SchemeUri("urn:iso6523:0208"), "0314595873");

        var exception = OpenRequestDuplicates.duplicate(kbo);

        assertThat(exception.getMessage())
                .isEqualTo("An onboarding request for KBO 0314595873 is already in progress");
    }

    @Test
    void duplicate_euidIdentifier_rendersEuidLabelInMessage() {
        var euid = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:euid"), "DED2601V.HRB12345");

        var exception = OpenRequestDuplicates.duplicate(euid);

        assertThat(exception.getMessage())
                .isEqualTo("An onboarding request for EUID DED2601V.HRB12345 is already in progress");
    }

    @Test
    void duplicate_unregisteredScheme_rendersBareUriInMessage() {
        var unknown = new IdentifierUri(new SchemeUri("urn:iso6523:0088"), "1234567890128");

        var exception = OpenRequestDuplicates.duplicate(unknown);

        assertThat(exception.getMessage())
                .isEqualTo("An onboarding request for urn:iso6523:0088:1234567890128 is already in progress");
    }
}
