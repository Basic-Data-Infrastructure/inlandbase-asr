package org.bdinetwork.marketplace.asr.onboarding.gleif;

import java.util.Map;

import io.quarkus.test.junit.QuarkusTestProfile;

/// Test profile that switches *only* the GLEIF enricher on (`gleif.enabled=true`) and pins the KvK and CBE gates off,
/// whatever a developer's local `asr-service/.env` injects. `GleifEnrichmentRunIT` asserts that the assembled Belgian
/// review enricher reports `NOTHING_TO_RUN` when GLEIF finds no LEI. With the CBE token also set, the KBO step of that
/// enricher receives the stub client's default snapshot and produces register facts, which the run's outcome accumulator
/// counts as `OK`. Every other test that wants the gates on uses
/// [nl.ctn.asr.onboarding.ConditionalEnricherGatesOnProfile].
public class GleifEnabledProfile implements QuarkusTestProfile {

    @Override
    public Map<String, String> getConfigOverrides() {
        return Map.of("gleif.enabled", "true", "kvk.api.key", "", "cbe.kbodata.token", "");
    }
}
