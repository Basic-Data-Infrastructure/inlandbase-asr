package org.bdinetwork.asr.onboarding.internal;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatIllegalArgumentException;

/// Table-driven coverage of [WebsiteUrls#normalise]: a website typed without a scheme is completed with `https://`, an
/// `http`/`https` URL is kept as typed, and anything else is refused. A scheme-less `host:port` value is a website
/// without a scheme, not a scheme named after the host.
class WebsiteUrlsTest {

    @ParameterizedTest
    @CsvSource({ "example.nl, https://example.nl", "www.example.nl, https://www.example.nl",
            "example.nl/path?q=1, https://example.nl/path?q=1", "//example.nl, https://example.nl",
            "example.nl:8080, https://example.nl:8080",
            "www.example.nl:8080/kontakt?x=1, https://www.example.nl:8080/kontakt?x=1",
            "example.nl:8080#top, https://example.nl:8080#top" })
    void normalise_withoutScheme_isCompletedWithHttps(String typed, String stored) {
        assertThat(WebsiteUrls.normalise(typed)).isEqualTo(stored);
    }

    @ParameterizedTest
    @ValueSource(strings = { "https://example.nl", "http://example.nl", "https://example.nl:8080",
            "http://example.nl:8080" })
    void normalise_httpOrHttpsUrl_isUnchanged(String website) {
        assertThat(WebsiteUrls.normalise(website)).isEqualTo(website);
    }

    @ParameterizedTest
    @ValueSource(strings = { "javascript:alert(1)", "data:text/html,x", "vbscript:x", "ftp://example.nl", "foo",
            "https://", "mailto:a@b.nl", "ftp://example.nl:21", "localhost:3000", "a:1" })
    void normalise_notAWebsite_isRefused(String website) {
        assertThatIllegalArgumentException().isThrownBy(() -> WebsiteUrls.normalise(website));
    }

    @Test
    void normalise_nullOrEmpty_isUnchanged() {
        assertThat(WebsiteUrls.normalise(null)).isNull();
        assertThat(WebsiteUrls.normalise("")).isEmpty();
    }
}
