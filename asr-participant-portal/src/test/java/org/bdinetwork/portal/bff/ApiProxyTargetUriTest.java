package org.bdinetwork.portal.bff;

import java.net.URI;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/** The proxy's whole contract is the URI mapping — pin it down. */
class ApiProxyTargetUriTest {

    private static final URI BASE = URI.create("http://localhost:8080");

    @Test
    @DisplayName("strip /api prefix, keep the /v1 service path")
    void stripsApiPrefix() {
        assertThat(ApiProxyResource.targetUri(BASE, "/api/v1/onboarding-requests", null))
                .isEqualTo(URI.create("http://localhost:8080/v1/onboarding-requests"));
    }

    @Test
    @DisplayName("query string pass through untouched")
    void keepsQueryString() {
        assertThat(ApiProxyResource.targetUri(BASE, "/api/v1/onboarding-requests", "status=Submitted&page=2"))
                .isEqualTo(URI.create("http://localhost:8080/v1/onboarding-requests?status=Submitted&page=2"));
    }

    @Test
    @DisplayName("percent-encoding survive the hop")
    void keepsPercentEncoding() {
        assertThat(ApiProxyResource.targetUri(BASE, "/api/v1/onboarding-requests/a%2Fb", "q=a%20b"))
                .isEqualTo(URI.create("http://localhost:8080/v1/onboarding-requests/a%2Fb?q=a%20b"));
    }

    @Test
    @DisplayName("trailing slash on the base not double up")
    void toleratesTrailingSlashOnBase() {
        assertThat(ApiProxyResource.targetUri(URI.create("http://asr-service:8080/"), "/api/v1/x", null))
                .isEqualTo(URI.create("http://asr-service:8080/v1/x"));
    }
}
