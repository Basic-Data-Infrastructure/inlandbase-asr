package org.bdinetwork.marketplace.asr.onboarding.gleif;

import java.io.IOException;
import java.util.Map;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

import io.smallrye.config.EnvConfigSource;
import io.smallrye.config.PropertiesConfigSource;
import io.smallrye.config.SmallRyeConfig;
import io.smallrye.config.SmallRyeConfigBuilder;

/// What `gleif.enabled` resolves to when a deployment sets nothing, which decides whether [GleifEnricher] registers.
/// Deployed environments run `prod` and local development runs `dev`, so both default to on. `test` is off only while no
/// higher source sets the flag, and a deployment opts out with `GLEIF_ENABLED=false`.
///
/// @implNote Resolves the shipped `application.properties` through SmallRye's own profile and environment-variable
///           rules, at the ordinals Quarkus gives those sources. The ordinals are hard-coded copies of Quarkus's config
///           ordering, so a Quarkus upgrade that moves them leaves this test green against an order Quarkus no
///           longer uses.
class GleifEnabledDefaultTest {

    private static final String GLEIF_ENABLED = "gleif.enabled";
    private static final int APPLICATION_PROPERTIES_ORDINAL = 250;
    private static final int DOTENV_ORDINAL = 295;
    private static final int ENVIRONMENT_ORDINAL = 300;

    @ParameterizedTest
    @ValueSource(strings = { "prod", "dev" })
    @DisplayName("prod and dev: GLEIF on by default")
    void deployedAndDevProfiles_enableGleifWhenNothingIsSet(String profile) throws IOException {
        assertThat(resolve(profile, Map.of())).isTrue();
    }

    @Test
    @DisplayName("test: GLEIF off")
    void testProfile_keepsGleifOff() throws IOException {
        assertThat(resolve("test", Map.of())).isFalse();
    }

    @Test
    @DisplayName("GLEIF_ENABLED=false: GLEIF off")
    void deployment_optsOutWithEnvironmentVariable() throws IOException {
        assertThat(resolve("prod", Map.of("GLEIF_ENABLED", "false"))).isFalse();
    }

    /// A `.env` that turns the flag on beats the `%test` pin, because SmallRye compares source ordinals before
    /// profiles.
    ///
    /// @implNote Pins current behaviour, not a wish. Tests stay offline through the global
    ///           [org.bdinetwork.asr.onboarding.StubGleifLeiClient], and [GleifEnricherDisabledTest] proves the absent
    ///           bean under [nl.ctn.asr.onboarding.ConditionalEnricherGatesOffProfile].
    @ParameterizedTest
    @ValueSource(strings = { "GLEIF_ENABLED", "gleif.enabled" })
    @DisplayName("test: .env turning GLEIF on beats the %test pin")
    void testProfile_dotEnvOverridesTestPin(String dotEnvKey) throws IOException {
        assertThat(resolve("test", Map.of(), Map.of(dotEnvKey, "true"))).isTrue();
    }

    private static boolean resolve(String profile, Map<String, String> environment) throws IOException {
        return resolve(profile, environment, Map.of());
    }

    private static boolean resolve(String profile, Map<String, String> environment, Map<String, String> dotEnv)
            throws IOException {
        var properties = ModuleFiles.at("src/main/resources/application.properties").toUri().toURL();
        SmallRyeConfig config = new SmallRyeConfigBuilder().withProfile(profile)
                .withSources(new PropertiesConfigSource(properties, APPLICATION_PROPERTIES_ORDINAL),
                        new EnvConfigSource(dotEnv, DOTENV_ORDINAL),
                        new EnvConfigSource(environment, ENVIRONMENT_ORDINAL))
                .build();
        return config.getOptionalValue(GLEIF_ENABLED, Boolean.class).orElse(false);
    }
}
