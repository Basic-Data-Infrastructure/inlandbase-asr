package org.bdinetwork.asr;

import java.util.Map;

import io.quarkus.test.junit.QuarkusTestProfile;

/// Test profile that runs Liquibase's `dev` context, so the dev-only seed data the migrations carry is applied. Tests
/// needing the dev context and nothing else reference this class rather than declare their own.
///
/// @apiNote Quarkus boots one application per profile *class*, not per config map, so a per-test copy of this single
///          override costs a further augmentation and boot — in the `requires-database` tier, also a fresh Postgres
///          container and a full changelog replay, ~9 s all told.
public class DevLiquibaseContextProfile implements QuarkusTestProfile {

    @Override
    public Map<String, String> getConfigOverrides() {
        return Map.of("quarkus.liquibase.contexts", "dev");
    }
}
