package org.bdinetwork.asr.onboarding.internal;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the duplicate-open-request message formatting in [OpenRequestDuplicates#warning]: a registered scheme renders
/// its human display label, while an unregistered scheme falls back to its bare URI.
class OpenRequestDuplicatesTest {

    @Test
    void warning_kvkIdentifier_rendersKvkLabelInMessage() {
        var kvk = new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "06101449");

        var warning = OpenRequestDuplicates.warning(kvk);

        assertThat(warning.message())
                .isEqualTo("An onboarding request for KvK 06101449 is already in progress");
    }

    @Test
    void warning_kboIdentifier_rendersKboLabelInMessage() {
        var kbo = new IdentifierUri(new SchemeUri("urn:iso6523:0208"), "0314595873");

        var warning = OpenRequestDuplicates.warning(kbo);

        assertThat(warning.message())
                .isEqualTo("An onboarding request for KBO 0314595873 is already in progress");
    }

    @Test
    void warning_euidIdentifier_rendersEuidLabelInMessage() {
        var euid = new IdentifierUri(new SchemeUri("urn:bdi:legal-id:euid"), "DED2601V.HRB12345");

        var warning = OpenRequestDuplicates.warning(euid);

        assertThat(warning.message())
                .isEqualTo("An onboarding request for EUID DED2601V.HRB12345 is already in progress");
    }

    @Test
    void warning_unregisteredScheme_rendersBareUriInMessage() {
        var unknown = new IdentifierUri(new SchemeUri("urn:iso6523:0088"), "1234567890128");

        var warning = OpenRequestDuplicates.warning(unknown);

        assertThat(warning.message())
                .isEqualTo("An onboarding request for urn:iso6523:0088:1234567890128 is already in progress");
    }
}
