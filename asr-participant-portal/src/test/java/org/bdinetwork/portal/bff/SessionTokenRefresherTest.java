package org.bdinetwork.portal.bff;

import java.time.Duration;
import java.util.Optional;
import java.util.OptionalInt;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import io.quarkus.oidc.AuthorizationCodeTokens;
import io.quarkus.oidc.OidcTenantConfig;
import io.quarkus.oidc.RefreshToken;
import io.quarkus.oidc.TokenStateManager;
import io.quarkus.oidc.runtime.DefaultTenantConfigResolver;
import io.quarkus.oidc.runtime.OidcProvider;
import io.quarkus.oidc.runtime.OidcTenantConfig.Authentication.CookieSameSite;
import io.quarkus.oidc.runtime.TenantConfigBean;
import io.quarkus.oidc.runtime.TenantConfigContext;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.runtime.QuarkusPrincipal;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.smallrye.mutiny.Uni;
import io.vertx.core.http.Cookie;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.http.HttpServerResponse;
import io.vertx.core.http.impl.headers.HeadersMultiMap;
import io.vertx.ext.web.RoutingContext;

class SessionTokenRefresherTest {

    @Test
    @DisplayName("null inputs or unconfigured tenant do not throw")
    void refreshSession_withNullOrUnconfiguredInputs_doesNotThrow() {
        DefaultTenantConfigResolver resolver = mock(DefaultTenantConfigResolver.class);
        TokenStateManager tokenStateManager = mock(TokenStateManager.class);
        SessionTokenRefresher refresher = new SessionTokenRefresher(resolver, tokenStateManager);

        assertThatCode(() -> refresher.refreshSession(null, null)).doesNotThrowAnyException();

        SecurityIdentity identity = mock(SecurityIdentity.class);
        RoutingContext routingContext = mock(RoutingContext.class);
        assertThatCode(() -> refresher.refreshSession(identity, routingContext)).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("identity with no refresh token logs and returns gracefully")
    void refreshSession_withoutRefreshToken_returnsGracefully() {
        DefaultTenantConfigResolver resolver = mock(DefaultTenantConfigResolver.class);
        TokenStateManager tokenStateManager = mock(TokenStateManager.class);
        when(resolver.getTenantConfigBean()).thenReturn(mock(TenantConfigBean.class));

        SessionTokenRefresher refresher = new SessionTokenRefresher(resolver, tokenStateManager);

        SecurityIdentity identity = QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal("test"))
                .build();
        RoutingContext routingContext = mock(RoutingContext.class);

        assertThatCode(() -> refresher.refreshSession(identity, routingContext)).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("refresh failure is handled gracefully without propagating exception")
    void refreshSession_onProviderError_degradesGracefully() {
        DefaultTenantConfigResolver resolver = mock(DefaultTenantConfigResolver.class);
        TokenStateManager tokenStateManager = mock(TokenStateManager.class);
        TenantConfigBean bean = mock(TenantConfigBean.class);
        when(resolver.getTenantConfigBean()).thenReturn(bean);

        OidcTenantConfig config = mock(OidcTenantConfig.class);
        when(config.tenantEnabled()).thenReturn(true);

        OidcProvider provider = mock(OidcProvider.class);
        when(provider.refreshTokens(anyString()))
                .thenReturn(Uni.createFrom().failure(new RuntimeException("Connection timeout")));

        TenantConfigContext context = TenantConfigContext.createReady(provider, config).await().indefinitely();
        when(bean.getDefaultTenant()).thenReturn(context);

        SessionTokenRefresher refresher = new SessionTokenRefresher(resolver, tokenStateManager);

        SecurityIdentity identity = QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal("test"))
                .addCredential(new RefreshToken("dummy-refresh-token"))
                .build();
        RoutingContext routingContext = mock(RoutingContext.class);

        assertThatCode(() -> refresher.refreshSession(identity, routingContext)).doesNotThrowAnyException();
    }

    @Test
    @DisplayName("successful token refresh sets updated session cookie on routing context")
    void refreshSession_onSuccess_setsUpdatedCookie() {
        DefaultTenantConfigResolver resolver = mock(DefaultTenantConfigResolver.class);
        TokenStateManager tokenStateManager = mock(TokenStateManager.class);

        TenantConfigBean bean = mock(TenantConfigBean.class);
        when(resolver.getTenantConfigBean()).thenReturn(bean);

        OidcTenantConfig config = mock(OidcTenantConfig.class);
        when(config.tenantEnabled()).thenReturn(true);
        when(config.tenantId()).thenReturn(Optional.of("Default"));

        OidcTenantConfig.Token tokenConfig = mock(OidcTenantConfig.Token.class);
        when(tokenConfig.lifespanGrace()).thenReturn(OptionalInt.empty());
        when(tokenConfig.refreshExpired()).thenReturn(true);
        when(config.token()).thenReturn(tokenConfig);

        OidcTenantConfig.Authentication authConfig = mock(OidcTenantConfig.Authentication.class);
        when(authConfig.cookieSameSite()).thenReturn(CookieSameSite.STRICT);
        when(authConfig.cookiePath()).thenReturn("/");
        when(authConfig.cookieDomain()).thenReturn(Optional.empty());
        when(authConfig.cookieForceSecure()).thenReturn(false);
        when(authConfig.sessionAgeExtension()).thenReturn(Optional.of(Duration.ofMinutes(5)));
        when(config.authentication()).thenReturn(authConfig);

        OidcTenantConfig.TokenStateManager tsmConfig = mock(OidcTenantConfig.TokenStateManager.class);
        when(tsmConfig.encryptionRequired()).thenReturn(false);
        when(tsmConfig.splitTokens()).thenReturn(false);
        when(config.tokenStateManager()).thenReturn(tsmConfig);

        OidcProvider provider = mock(OidcProvider.class);
        AuthorizationCodeTokens tokens = new AuthorizationCodeTokens();
        tokens.setAccessToken("new-access-token");
        tokens.setRefreshToken("new-refresh-token");
        when(provider.refreshTokens("dummy-refresh-token")).thenReturn(Uni.createFrom().item(tokens));

        TenantConfigContext context = TenantConfigContext.createReady(provider, config).await().indefinitely();
        when(bean.getDefaultTenant()).thenReturn(context);

        when(tokenStateManager.createTokenState(any(), any(), any(), any()))
                .thenReturn(Uni.createFrom().item("encrypted-cookie-value"));

        SecurityIdentity identity = QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal("test"))
                .addCredential(new RefreshToken("dummy-refresh-token"))
                .build();

        RoutingContext routingContext = mock(RoutingContext.class);
        HttpServerRequest request = mock(HttpServerRequest.class);
        when(request.isSSL()).thenReturn(false);
        when(routingContext.request()).thenReturn(request);
        HttpServerResponse response = mock(HttpServerResponse.class);
        when(response.headers()).thenReturn(new HeadersMultiMap());
        when(routingContext.response()).thenReturn(response);

        SessionTokenRefresher refresher = new SessionTokenRefresher(resolver, tokenStateManager);
        refresher.refreshSession(identity, routingContext);

        ArgumentCaptor<Cookie> cookieCaptor = ArgumentCaptor.forClass(Cookie.class);
        verify(response).addCookie(cookieCaptor.capture());

        Cookie cookie = cookieCaptor.getValue();
        assertThat(cookie.getName()).isEqualTo("q_session");
        assertThat(cookie.getValue()).isEqualTo("encrypted-cookie-value");
        assertThat(cookie.getMaxAge()).isEqualTo(600L);
        assertThat(cookie.getPath()).isEqualTo("/");
        assertThat(cookie.getSameSite()).isEqualTo(io.vertx.core.http.CookieSameSite.STRICT);
    }

    @Test
    @DisplayName("transitioning from chunked to single cookie actively deletes stale chunk cookies")
    void refreshSession_fromChunkedToSingle_clearsStaleChunkCookies() {
        DefaultTenantConfigResolver resolver = mock(DefaultTenantConfigResolver.class);
        TokenStateManager tokenStateManager = mock(TokenStateManager.class);

        TenantConfigBean bean = mock(TenantConfigBean.class);
        when(resolver.getTenantConfigBean()).thenReturn(bean);

        OidcTenantConfig config = mock(OidcTenantConfig.class);
        when(config.tenantEnabled()).thenReturn(true);
        when(config.tenantId()).thenReturn(Optional.of("Default"));

        OidcTenantConfig.Token tokenConfig = mock(OidcTenantConfig.Token.class);
        when(tokenConfig.lifespanGrace()).thenReturn(OptionalInt.empty());
        when(tokenConfig.refreshExpired()).thenReturn(false);
        when(config.token()).thenReturn(tokenConfig);

        OidcTenantConfig.Authentication authConfig = mock(OidcTenantConfig.Authentication.class);
        when(authConfig.cookieSameSite()).thenReturn(CookieSameSite.STRICT);
        when(authConfig.cookiePath()).thenReturn("/");
        when(authConfig.cookieDomain()).thenReturn(Optional.empty());
        when(authConfig.cookieForceSecure()).thenReturn(false);
        when(config.authentication()).thenReturn(authConfig);

        OidcTenantConfig.TokenStateManager tsmConfig = mock(OidcTenantConfig.TokenStateManager.class);
        when(tsmConfig.encryptionRequired()).thenReturn(false);
        when(tsmConfig.splitTokens()).thenReturn(false);
        when(config.tokenStateManager()).thenReturn(tsmConfig);

        OidcProvider provider = mock(OidcProvider.class);
        AuthorizationCodeTokens tokens = new AuthorizationCodeTokens();
        tokens.setAccessToken("new-access-token");
        tokens.setRefreshToken("new-refresh-token");
        when(provider.refreshTokens("dummy-refresh-token")).thenReturn(Uni.createFrom().item(tokens));

        TenantConfigContext context = TenantConfigContext.createReady(provider, config).await().indefinitely();
        when(bean.getDefaultTenant()).thenReturn(context);

        when(tokenStateManager.createTokenState(any(), any(), any(), any()))
                .thenReturn(Uni.createFrom().item("short-single-cookie-value"));

        SecurityIdentity identity = QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal("test"))
                .addCredential(new RefreshToken("dummy-refresh-token"))
                .build();

        RoutingContext routingContext = mock(RoutingContext.class);
        HttpServerRequest request = mock(HttpServerRequest.class);
        when(request.isSSL()).thenReturn(false);

        Cookie chunk1 = Cookie.cookie("q_session_chunk_1", "old-val-1");
        Cookie chunk2 = Cookie.cookie("q_session_chunk_2", "old-val-2");
        when(request.cookies()).thenReturn(java.util.Set.of(chunk1, chunk2));
        when(routingContext.request()).thenReturn(request);

        HttpServerResponse response = mock(HttpServerResponse.class);
        when(response.headers()).thenReturn(new HeadersMultiMap());
        when(routingContext.response()).thenReturn(response);

        SessionTokenRefresher refresher = new SessionTokenRefresher(resolver, tokenStateManager);
        refresher.refreshSession(identity, routingContext);

        ArgumentCaptor<Cookie> cookieCaptor = ArgumentCaptor.forClass(Cookie.class);
        verify(response, org.mockito.Mockito.times(3)).addCookie(cookieCaptor.capture());

        java.util.List<Cookie> cookies = cookieCaptor.getAllValues();
        Cookie single = cookies.stream().filter(c -> c.getName().equals("q_session")).findFirst().orElseThrow();
        assertThat(single.getValue()).isEqualTo("short-single-cookie-value");
        assertThat(single.getMaxAge()).isGreaterThan(0L);

        Cookie clearedChunk1 = cookies.stream().filter(c -> c.getName().equals("q_session_chunk_1")).findFirst()
                .orElseThrow();
        assertThat(clearedChunk1.getMaxAge()).isEqualTo(0L);

        Cookie clearedChunk2 = cookies.stream().filter(c -> c.getName().equals("q_session_chunk_2")).findFirst()
                .orElseThrow();
        assertThat(clearedChunk2.getMaxAge()).isEqualTo(0L);
    }

    @Test
    @DisplayName("transitioning from single to chunked cookie actively deletes single cookie and sets chunks")
    void refreshSession_fromSingleToChunked_clearsSingleAndSetsChunks() {
        DefaultTenantConfigResolver resolver = mock(DefaultTenantConfigResolver.class);
        TokenStateManager tokenStateManager = mock(TokenStateManager.class);

        TenantConfigBean bean = mock(TenantConfigBean.class);
        when(resolver.getTenantConfigBean()).thenReturn(bean);

        OidcTenantConfig config = mock(OidcTenantConfig.class);
        when(config.tenantEnabled()).thenReturn(true);
        when(config.tenantId()).thenReturn(Optional.of("Default"));

        OidcTenantConfig.Token tokenConfig = mock(OidcTenantConfig.Token.class);
        when(tokenConfig.lifespanGrace()).thenReturn(OptionalInt.empty());
        when(tokenConfig.refreshExpired()).thenReturn(false);
        when(config.token()).thenReturn(tokenConfig);

        OidcTenantConfig.Authentication authConfig = mock(OidcTenantConfig.Authentication.class);
        when(authConfig.cookieSameSite()).thenReturn(CookieSameSite.STRICT);
        when(authConfig.cookiePath()).thenReturn("/");
        when(authConfig.cookieDomain()).thenReturn(Optional.empty());
        when(authConfig.cookieForceSecure()).thenReturn(false);
        when(config.authentication()).thenReturn(authConfig);

        OidcTenantConfig.TokenStateManager tsmConfig = mock(OidcTenantConfig.TokenStateManager.class);
        when(tsmConfig.encryptionRequired()).thenReturn(false);
        when(tsmConfig.splitTokens()).thenReturn(false);
        when(config.tokenStateManager()).thenReturn(tsmConfig);

        OidcProvider provider = mock(OidcProvider.class);
        AuthorizationCodeTokens tokens = new AuthorizationCodeTokens();
        tokens.setAccessToken("new-access-token");
        tokens.setRefreshToken("new-refresh-token");
        when(provider.refreshTokens("dummy-refresh-token")).thenReturn(Uni.createFrom().item(tokens));

        TenantConfigContext context = TenantConfigContext.createReady(provider, config).await().indefinitely();
        when(bean.getDefaultTenant()).thenReturn(context);

        String hugeValue = "A".repeat(5000);
        when(tokenStateManager.createTokenState(any(), any(), any(), any()))
                .thenReturn(Uni.createFrom().item(hugeValue));

        SecurityIdentity identity = QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal("test"))
                .addCredential(new RefreshToken("dummy-refresh-token"))
                .build();

        RoutingContext routingContext = mock(RoutingContext.class);
        HttpServerRequest request = mock(HttpServerRequest.class);
        when(request.isSSL()).thenReturn(false);

        Cookie existingSingle = Cookie.cookie("q_session", "old-single-val");
        when(request.cookies()).thenReturn(java.util.Set.of(existingSingle));
        when(routingContext.request()).thenReturn(request);

        HttpServerResponse response = mock(HttpServerResponse.class);
        when(response.headers()).thenReturn(new HeadersMultiMap());
        when(routingContext.response()).thenReturn(response);

        SessionTokenRefresher refresher = new SessionTokenRefresher(resolver, tokenStateManager);
        refresher.refreshSession(identity, routingContext);

        ArgumentCaptor<Cookie> cookieCaptor = ArgumentCaptor.forClass(Cookie.class);
        verify(response, org.mockito.Mockito.times(3)).addCookie(cookieCaptor.capture());

        java.util.List<Cookie> cookies = cookieCaptor.getAllValues();
        Cookie clearedSingle = cookies.stream().filter(c -> c.getName().equals("q_session")).findFirst().orElseThrow();
        assertThat(clearedSingle.getMaxAge()).isEqualTo(0L);

        Cookie chunk1 = cookies.stream().filter(c -> c.getName().equals("q_session_chunk_1")).findFirst().orElseThrow();
        assertThat(chunk1.getMaxAge()).isGreaterThan(0L);
        assertThat(chunk1.getValue()).hasSize(io.quarkus.oidc.runtime.OidcUtils.MAX_COOKIE_VALUE_LENGTH);

        Cookie chunk2 = cookies.stream().filter(c -> c.getName().equals("q_session_chunk_2")).findFirst().orElseThrow();
        assertThat(chunk2.getMaxAge()).isGreaterThan(0L);
        assertThat(chunk2.getValue()).hasSize(5000 - io.quarkus.oidc.runtime.OidcUtils.MAX_COOKIE_VALUE_LENGTH);
    }

    @Test
    @DisplayName("session on link tenant resolves named tenant context and cookie name")
    void refreshSession_onLinkTenant_resolvesTenantSpecificContextAndCookie() {
        DefaultTenantConfigResolver resolver = mock(DefaultTenantConfigResolver.class);
        TokenStateManager tokenStateManager = mock(TokenStateManager.class);

        TenantConfigBean bean = mock(TenantConfigBean.class);
        when(resolver.getTenantConfigBean()).thenReturn(bean);

        OidcTenantConfig config = mock(OidcTenantConfig.class);
        when(config.tenantEnabled()).thenReturn(true);
        when(config.tenantId()).thenReturn(Optional.of("link"));

        OidcTenantConfig.Token tokenConfig = mock(OidcTenantConfig.Token.class);
        when(tokenConfig.lifespanGrace()).thenReturn(OptionalInt.empty());
        when(tokenConfig.refreshExpired()).thenReturn(false);
        when(config.token()).thenReturn(tokenConfig);

        OidcTenantConfig.Authentication authConfig = mock(OidcTenantConfig.Authentication.class);
        when(authConfig.cookieSameSite()).thenReturn(CookieSameSite.LAX);
        when(authConfig.cookiePath()).thenReturn("/link");
        when(authConfig.cookieDomain()).thenReturn(Optional.empty());
        when(authConfig.cookieForceSecure()).thenReturn(false);
        when(config.authentication()).thenReturn(authConfig);

        OidcTenantConfig.TokenStateManager tsmConfig = mock(OidcTenantConfig.TokenStateManager.class);
        when(tsmConfig.encryptionRequired()).thenReturn(false);
        when(tsmConfig.splitTokens()).thenReturn(false);
        when(config.tokenStateManager()).thenReturn(tsmConfig);

        OidcProvider provider = mock(OidcProvider.class);
        AuthorizationCodeTokens tokens = new AuthorizationCodeTokens();
        tokens.setAccessToken("link-access-token");
        tokens.setRefreshToken("link-refresh-token");
        when(provider.refreshTokens("link-refresh-token")).thenReturn(Uni.createFrom().item(tokens));

        TenantConfigContext context = TenantConfigContext.createReady(provider, config).await().indefinitely();
        when(bean.getStaticTenant("link")).thenReturn(context);

        when(tokenStateManager.createTokenState(any(), any(), any(), any()))
                .thenReturn(Uni.createFrom().item("encrypted-link-cookie-value"));

        SecurityIdentity identity = QuarkusSecurityIdentity.builder()
                .setPrincipal(new QuarkusPrincipal("test"))
                .addAttribute(io.quarkus.oidc.runtime.OidcUtils.TENANT_ID_ATTRIBUTE, "link")
                .addCredential(new RefreshToken("link-refresh-token"))
                .build();

        RoutingContext routingContext = mock(RoutingContext.class);
        HttpServerRequest request = mock(HttpServerRequest.class);
        when(request.isSSL()).thenReturn(false);
        when(routingContext.request()).thenReturn(request);
        HttpServerResponse response = mock(HttpServerResponse.class);
        when(response.headers()).thenReturn(new HeadersMultiMap());
        when(routingContext.response()).thenReturn(response);

        SessionTokenRefresher refresher = new SessionTokenRefresher(resolver, tokenStateManager);
        refresher.refreshSession(identity, routingContext);

        verify(provider).refreshTokens("link-refresh-token");

        ArgumentCaptor<Cookie> cookieCaptor = ArgumentCaptor.forClass(Cookie.class);
        verify(response).addCookie(cookieCaptor.capture());

        Cookie cookie = cookieCaptor.getValue();
        assertThat(cookie.getName()).isEqualTo("q_session_link");
        assertThat(cookie.getValue()).isEqualTo("encrypted-link-cookie-value");
        assertThat(cookie.getPath()).isEqualTo("/link");
        assertThat(cookie.getSameSite()).isEqualTo(io.vertx.core.http.CookieSameSite.LAX);
    }
}
