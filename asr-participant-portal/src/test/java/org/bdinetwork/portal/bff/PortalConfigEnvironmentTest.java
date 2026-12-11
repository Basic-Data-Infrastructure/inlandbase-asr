package org.bdinetwork.portal.bff;

import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.smallrye.config.EnvConfigSource;
import io.smallrye.config.SmallRyeConfig;
import io.smallrye.config.SmallRyeConfigBuilder;

/// How a deployment sets [PortalConfig]: through environment variables, whose names SmallRye maps onto the `portal.*`
/// keys. Every deployed environment sets its origins this way, so the list split is pinned here.
class PortalConfigEnvironmentTest {

    @Test
    @DisplayName("PORTAL_ALLOWED_ORIGINS with two comma-separated origins reads as both origins, in order")
    void allowedOriginsEnvVar_splitsOnComma() {
        SmallRyeConfig config = new SmallRyeConfigBuilder()
                .withMapping(PortalConfig.class)
                .withSources(new EnvConfigSource(Map.of(
                        "PORTAL_ALLOWED_ORIGINS", "https://asr.acc.inlandbase.com,http://localhost:8081",
                        "PORTAL_KEYCLOAK_REALM", "asr-participant"), 300))
                .build();

        assertThat(config.getConfigMapping(PortalConfig.class).allowedOrigins())
                .hasValue(List.of("https://asr.acc.inlandbase.com", "http://localhost:8081"));
    }
}
