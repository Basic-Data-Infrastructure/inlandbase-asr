package org.bdinetwork.portal.bff;

import java.util.List;
import java.util.Optional;

/**
 * A hand-built {@link PortalConfig} for tests that construct the BFF classes directly instead of booting
 * the application. Defaults mirror an unconfigured portal: no allowed origins, Keycloak cookie clearing on, RP-initiated logout off.
 */
record TestPortalConfig(
        Optional<List<String>> allowedOrigins,
        boolean clearKeycloakCookies,
        boolean rpInitiated,
        String realm) implements PortalConfig {

    static TestPortalConfig defaults() {
        return new TestPortalConfig(Optional.empty(), true, false, "asr-participant");
    }

    TestPortalConfig withAllowedOrigins(Optional<List<String>> origins) {
        return new TestPortalConfig(origins, clearKeycloakCookies, rpInitiated, realm);
    }

    TestPortalConfig withRpInitiated(boolean enabled) {
        return new TestPortalConfig(allowedOrigins, clearKeycloakCookies, enabled, realm);
    }

    @Override
    public Logout logout() {
        return new Logout() {
            @Override
            public boolean clearKeycloakCookies() {
                return clearKeycloakCookies;
            }

            @Override
            public boolean rpInitiated() {
                return rpInitiated;
            }
        };
    }

    @Override
    public Keycloak keycloak() {
        return () -> realm;
    }
}
