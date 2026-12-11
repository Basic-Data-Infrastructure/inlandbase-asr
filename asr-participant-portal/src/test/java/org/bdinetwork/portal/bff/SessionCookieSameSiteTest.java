package org.bdinetwork.portal.bff;

import java.io.IOException;
import java.io.InputStream;
import java.util.Objects;
import java.util.Properties;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Pins the session cookie at `SameSite=lax` in every profile (TDR-CORE-0095). An eHerkenning login or step-up returns
/// from another site through redirects alone, and a `strict` cookie is withheld on that return trip, which loops the
/// browser between the BFF and Keycloak until it gives up.
class SessionCookieSameSiteTest {

    private static final String SAME_SITE_KEY = "quarkus.oidc.authentication.cookie-same-site";

    @Test
    @DisplayName("the session cookie is SameSite=lax, so an eHerkenning return trip carries it (TDR-CORE-0095)")
    void sessionCookie_isLax() throws IOException {
        assertThat(applicationProperties().getProperty(SAME_SITE_KEY))
                .as("strict loops every eHerkenning login back to Keycloak; see TDR-CORE-0095 before changing this")
                .isEqualTo("lax");
    }

    @Test
    @DisplayName("no profile overrides the session cookie's SameSite (TDR-CORE-0095)")
    void sessionCookie_hasNoProfileOverride() throws IOException {
        assertThat(applicationProperties().stringPropertyNames())
                .as("a %%profile override would bring the redirect loop back in that environment; see TDR-CORE-0095")
                .noneMatch(key -> key.startsWith("%") && key.endsWith("." + SAME_SITE_KEY));
    }

    private static Properties applicationProperties() throws IOException {
        var properties = new Properties();
        try (InputStream in = Objects.requireNonNull(
                SessionCookieSameSiteTest.class.getResourceAsStream("/application.properties"),
                "application.properties is not on the test classpath")) {
            properties.load(in);
        }
        return properties;
    }
}
