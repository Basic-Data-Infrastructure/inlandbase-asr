package org.bdinetwork.asr.participant;

import java.util.Map;
import java.util.Optional;

import org.bdinetwork.asr.common.SchemeUri;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// Plain unit test of the organization alias policy: which identifier scheme a country requires for its participants'
/// metadata (configuration, not code).
///
/// While the technical organization alias is now a stable UUID, we still require a specific primary legal identifier
/// (e.g., KVK) per country to ensure high-quality, recognizable metadata in security tokens and administrative
/// interfaces (TDR-CORE-0054).
class OrganizationAliasDerivationTest {

    private static final SchemeUri KVK = new SchemeUri("urn:iso6523:0106");
    private static final SchemeUri KBO = new SchemeUri("urn:iso6523:0208");

    private final OrganizationAliasSchemes schemes = configuredWith(
            Map.of("NL", KVK, "BE", KBO, "DE", new SchemeUri("urn:bdi:legal-id:euid")));

    @Test
    void schemeFor_dutchIntake_isTheKvkScheme() {
        assertThat(schemes.schemeFor("NL")).contains(KVK);
    }

    @Test
    void schemeFor_belgianIntake_isTheKboScheme() {
        assertThat(schemes.schemeFor("BE")).contains(KBO);
    }

    @Test
    void schemeFor_countryWithNoConfiguredScheme_isEmpty() {
        assertThat(schemes.schemeFor("FR")).isEmpty();
    }

    /// The seam asks about a country, so a caller holding none has to decide what that means itself — a blank string is
    /// simply no configured country, not a stand-in for "unstamped".
    @Test
    void schemeFor_blankCountry_isEmpty() {
        assertThat(schemes.schemeFor("  ")).isEmpty();
    }

    private static OrganizationAliasSchemes configuredWith(Map<String, SchemeUri> byIntakeCountry) {
        return new OrganizationAliasSchemes() {
            @Override
            public Map<String, SchemeUri> aliasScheme() {
                return byIntakeCountry;
            }
        };
    }

    /// Guards the fixture above: a hand-rolled implementation must keep matching the seam's default behaviour.
    @Test
    void schemeFor_lowercaseCountry_resolvesTheSameConfiguredScheme() {
        Optional<SchemeUri> resolved = schemes.schemeFor("nl");

        assertThat(resolved).contains(KVK);
    }
}
