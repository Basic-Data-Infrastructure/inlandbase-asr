package nl.ctn.asr.onboarding;

import java.util.Map;

import io.quarkus.test.junit.QuarkusTestProfile;

/// Pins every conditional-registration gate of the Review enrichers to its *inactive* value, so the absent-half
/// registration proofs (KVK key, CBE credential, GLEIF flag) hold regardless of what a developer's local
/// `asr-service/.env` injects — Quarkus reads that file in test mode too, and a real `KVK_API_KEY` there would otherwise
/// activate the paid [org.bdinetwork.marketplace.asr.onboarding.kvk.NlKvkEnricher] mid-proof. One shared profile (not
/// one per test) so all absent-half tests run in a single extra Quarkus boot.
public class ConditionalEnricherGatesOffProfile implements QuarkusTestProfile {

    @Override
    public Map<String, String> getConfigOverrides() {
        return Map.of("kvk.api.key", "", "cbe.kbodata.token", "", "gleif.enabled", "false");
    }
}
