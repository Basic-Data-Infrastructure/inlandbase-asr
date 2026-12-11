package org.bdinetwork.portal.bff;

import java.util.List;
import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.vertx.core.http.HttpMethod;

/// The origin comparison [CrossSiteRequestFilter] makes, against whatever origins an environment configures —
/// [CrossSiteRequestFilterTest] proves the filter is wired in front of the BFF's routes.
class CrossSiteRequestRulesTest {

    private static final CrossSiteRequestFilter PREVIEW = filter("https://asr.preview.inlandbase.com");

    @Test
    @DisplayName("an origin differing only in case or in a spelled-out default port is still the configured one")
    void origin_isComparedNormalised() {
        assertThat(PREVIEW.admits(HttpMethod.POST, "HTTPS://ASR.Preview.inlandbase.com:443", null, null)).isTrue();
    }

    @Test
    @DisplayName("a sibling host, another scheme or another port is not the configured origin")
    void otherHostSchemeOrPort_isRefused() {
        assertThat(PREVIEW.admits(HttpMethod.POST, "https://evil.inlandbase.com", null, null)).isFalse();
        assertThat(PREVIEW.admits(HttpMethod.POST, "http://asr.preview.inlandbase.com", null, null)).isFalse();
        assertThat(PREVIEW.admits(HttpMethod.POST, "https://asr.preview.inlandbase.com:8443", null, null)).isFalse();
        assertThat(PREVIEW.admits(HttpMethod.POST, "https://asr.preview.inlandbase.com.evil.example", null, null))
                .isFalse();
    }

    @Test
    @DisplayName("an opaque Origin: null is refused, and its presence keeps a same-origin Referer from deciding")
    void opaqueOrigin_isRefused() {
        assertThat(PREVIEW.admits(HttpMethod.POST, "null", "https://asr.preview.inlandbase.com/page", null)).isFalse();
    }

    @Test
    @DisplayName("several configured origins each admit, and a dev port is part of the origin")
    void severalOrigins_eachAdmit() {
        var filter = filter("http://localhost:8081", "https://asr.acc.inlandbase.com");

        assertThat(filter.admits(HttpMethod.DELETE, "http://localhost:8081", null, null)).isTrue();
        assertThat(filter.admits(HttpMethod.PATCH, null, "https://asr.acc.inlandbase.com/my-requests", null)).isTrue();
        assertThat(filter.admits(HttpMethod.PUT, "http://localhost:8082", null, null)).isFalse();
    }

    @Test
    @DisplayName("with no origin configured only the SPA marker admits a state-changing request")
    void noConfiguredOrigin_admitsOnlyTheMarker() {
        var filter = new CrossSiteRequestFilter(config(Optional.empty()));

        assertThat(filter.admits(HttpMethod.POST, "http://localhost:8081", null, null)).isFalse();
        assertThat(filter.admits(HttpMethod.POST, null, null, "JavaScript")).isTrue();
        assertThat(filter.admits(HttpMethod.POST, null, null, " ")).isFalse();
        assertThat(filter.admits(HttpMethod.GET, "https://evil.inlandbase.com", null, null)).isTrue();
    }

    @Test
    @DisplayName("a configured entry that is not an http(s) origin fails at startup, not on the first POST")
    void malformedConfiguredOrigin_failsAtStartup() {
        assertThatThrownBy(() -> filter("asr.preview.inlandbase.com"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("portal.allowed-origins");
    }

    private static CrossSiteRequestFilter filter(String... origins) {
        return new CrossSiteRequestFilter(config(Optional.of(List.of(origins))));
    }

    private static PortalConfig config(Optional<List<String>> origins) {
        return TestPortalConfig.defaults().withAllowedOrigins(origins);
    }
}
