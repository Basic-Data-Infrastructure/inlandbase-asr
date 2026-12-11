package io.quarkus.oidc.runtime;

import io.quarkus.oidc.OidcTenantConfig;

public final class TestTenantConfigContext {

    private TestTenantConfigContext() {
    }

    public static TenantConfigContext create(OidcProvider provider, OidcTenantConfig config) {
        return new TenantConfigContextImpl(provider, config, true, null);
    }
}
