package org.bdinetwork.portal.bff;

import java.net.URI;
import java.time.Duration;
import java.util.Map;
import java.util.Optional;

import jakarta.ws.rs.core.Response;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.runtime.QuarkusPrincipal;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;

/// The proxy's own guard against an authenticated identity without an access token. A plain unit test, not a
/// `@QuarkusTest`: it builds the resource by hand, and under Quarkus's test class loader a test cannot reach the
/// package-private constructors of the published `bdi-portal-bff` jar.
class ApiProxyResourceTokenlessTest {

    @Test
    @DisplayName("identity but no access token in the session: 401 problem body, nothing relayed")
    @SuppressWarnings("unchecked")
    void proxy_withIdentityButNoAccessToken_isUnauthorized() {
        // The proxy's OWN guard, distinct from the HTTP-policy 401 of
        // proxy_withoutLogin: an authenticated identity that carries no
        // AccessTokenCredential. It is unreachable over HTTP under @QuarkusTest
        // — the OIDC test extension synthesises a token for every @TestSecurity
        // identity — so we exercise it at the resource's own seam with a real,
        // token-free identity. The null request context is deliberate: the guard
        // must answer 401 BEFORE touching the request, so a leak would NPE here
        // rather than pass, proving nothing was relayed.
        SecurityIdentity tokenless = QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal("arda"))
                .addRole("requestor")
                .build();
        ApiProxyResource resource = new ApiProxyResource(tokenless, URI.create("http://asr-service.invalid"),
                Duration.ofSeconds(30), Optional.empty(), new SessionTokenRefresher(null, null));
        try {
            Response response = resource.get(null, null);

            assertThat(response.getStatus()).isEqualTo(401);
            assertThat(response.getMediaType()).hasToString("application/problem+json");
            assertThat((Map<String, Object>) response.getEntity())
                    .containsEntry("title", "Unauthorized")
                    .containsEntry("status", 401)
                    .containsEntry("detail", "No access token in the session");
        } finally {
            resource.close();
        }
    }
}
