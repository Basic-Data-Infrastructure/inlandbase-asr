package nl.ctn.asr.onboarding;

import java.util.Map;

import io.quarkus.test.junit.QuarkusTestProfile;

/// Switches every conditional-registration gate of the Review enrichers *on*: `gleif.enabled=true`, a KvK API key and
/// the kbodata.app Bearer token. The values are placeholders — the network clients are CDI-stubbed in every
/// `@QuarkusTest`, so only the gates' presence matters and nothing reaches GLEIF, KvK or KBO. One shared profile (not
/// one per enricher) so the present-half registration tests and the enrichment-run ITs of a tier share a single Quarkus
/// boot; the mirror image of [ConditionalEnricherGatesOffProfile].
public class ConditionalEnricherGatesOnProfile implements QuarkusTestProfile {

    @Override
    public Map<String, String> getConfigOverrides() {
        return Map.of(
                "gleif.enabled", "true",
                "kvk.api.key", "kvk-key-configured-profile",
                "cbe.kbodata.token", "cbe-credentials-profile-token");
    }
}
