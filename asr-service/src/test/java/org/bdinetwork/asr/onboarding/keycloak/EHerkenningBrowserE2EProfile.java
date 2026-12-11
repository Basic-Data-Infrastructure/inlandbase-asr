package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.participant.FakeParticipantOrganizations;

/// Test profile for the real-browser e2e harness (issue #67, ADR-00015). Reuses the two-realm DevServices Keycloak and
/// admin-client wiring from [EHerkenningStepUpBrokerProfile], then pins the harness coordinates so a browser-loaded page
/// resolves both Keycloak and the API:
///
/// - the dev ports (`:8888` Keycloak, `:8181` API) are usually held by a developer's running `quarkus:dev`, so the
///   harness runs Keycloak and the API on dynamically reserved free ports ([E2EPorts]), which
///   [BffFrontendTestResource] hands to the packaged `asr-participant-portal` BFF subprocess. KC_HOSTNAME is pinned to
///   the FULL Keycloak URL on the same port per the split-horizon memo, so a token minted on the front channel and the
///   back-channel userinfo call agree on `iss` — a bare hostname would let Keycloak derive the port per request and
///   break the broker's `iss` check.
/// - the `eherkenning-sim` IdP's FRONT-channel `authorizationUrl` and `issuer` in the realm export are hardcoded to the
///   dev `:8888`; the back-channel `tokenUrl`/`userInfoUrl`/`jwksUrl` are the container-internal `:8080`. The profile
///   rewrites only the front-channel `:8888` to the e2e Keycloak port in a temp copy of each realm import, leaving the
///   back-channel `:8080` untouched, so the browser broker redirect and the brokered token `iss` both land on the test
///   Keycloak.
///
/// The verifier's trusted key is overridden from the self-signed test key (the parent profile's KEYC-1192 token-path
/// key) to the **dev asr-participant realm's RS256 public key**, because in the browser flow the token POSTed to
/// `complete-token` is a real Keycloak-minted access token (signed by the realm), not a self-signed token. This mirrors
/// the `%dev` `eherkenning.token.public-key-location` so the complete-token endpoint is live under test exactly as it is
/// in dev mode.
public class EHerkenningBrowserE2EProfile extends EHerkenningStepUpBrokerProfile {

    /// None of the broker stack's Mailpit: the browser classes declare their own resources, Mailpit included where they
    /// read mail.
    @Override
    public List<TestResourceEntry> testResources() {
        return List.of();
    }

    @Override
    public Map<String, String> getConfigOverrides() {
        var overrides = new HashMap<>(super.getConfigOverrides());

        // Trust the realm RS256 key: the browser posts the realm-minted token,
        // not the self-signed token-path key the parent profile wires.
        overrides.put("eherkenning.token.public-key-location", "eherkenning/dev-asr-participant-realm-public.pem");

        // Pin the e2e ports (dynamically reserved free ports, distinct from the
        // dev ports a running quarkus:dev holds); the BFF subprocess is launched
        // against them. These must be known before startup, so E2EPorts
        // reserves-then-releases them.
        overrides.put("quarkus.keycloak.devservices.port", String.valueOf(E2EPorts.keycloakPort()));
        overrides.put("quarkus.http.test-port", String.valueOf(E2EPorts.apiPort()));
        overrides.put("quarkus.keycloak.devservices.container-env.\"KC_HOSTNAME\"", E2EPorts.keycloakUrl());

        // Re-import the two realms from temp copies whose FRONT-channel :8888 is
        // rewritten to the e2e Keycloak port (back-channel :8080 untouched), so
        // the browser broker redirect and the brokered token iss reach the test
        // Keycloak rather than the dev :8888.
        overrides.put("quarkus.keycloak.devservices.realm-path", rewrittenRealmPaths());

        // Admission must mint REAL Keycloak organizations here: the browser e2e exists to prove that a genuinely
        // admitted applicant's next login carries an organization claim the ownership guard accepts. Without this the
        // module-wide FakeParticipantOrganizations @Mock stands in, admission records a fabricated organization id no
        // Keycloak organization backs, and every participant read fails for a reason no assertion can name (COMP-397).
        //
        // BLAST RADIUS, deliberate: this is inherited, so EVERY browser-e2e IT does live admission — including the ones
        // on SelfServiceIntakeEmailOtpBrowserE2EProfile, which extends this class and chains super.getConfigOverrides().
        // Two consequences to keep in mind when adding a scenario:
        // - the organizations these runs create are NEVER deleted (deleteAllOnboardingData() clears the DB, not
        //   Keycloak), so they accumulate in the DevServices Keycloak for the JVM's lifetime;
        // - Keycloak rejects a duplicate organization alias AND a duplicate organization NAME with HTTP 409, so alias
        //   uniqueness rests entirely on OnboardingFixtures.uniqueKvkNumber() and name uniqueness on scenarios not
        //   sharing a legal name. Reuse either and admission fails with a 409 that reads like a product bug — and on the
        //   name side it IS one, in production too: see COMP-409.
        excludeBean(overrides, FakeParticipantOrganizations.class);

        // Register the NL Review KVK enricher (COMP-190): the bean is inactive
        // without a key, and the browser e2e drives start-review/'Enrich now'
        // against it. The network client is CDI-stubbed (StubKvkBasisprofielClient)
        // in every @QuarkusTest, so this key is never sent anywhere.
        overrides.put("kvk.api.key", "browser-e2e-stubbed-key");

        return overrides;
    }

    /// Drops `fake` from the CDI container for this profile, so the real adapter it shadows resolves instead.
    ///
    /// @implNote `quarkus.arc.exclude-types` is ONE comma-separated string, so a subclass profile that `put`s it
    ///           silently replaces whatever its parent excluded — with no error, the shadowed fake simply comes back.
    ///           This merges instead, which is why subclasses must use it rather than assigning the property.
    protected static void excludeBean(Map<String, String> overrides, Class<?> fake) {
        overrides.merge("quarkus.arc.exclude-types", fake.getName(), (kept, added) -> kept + "," + added);
    }

    /// Writes a temp copy of each realm import with the front-channel dev Keycloak URL rewritten to the e2e Keycloak
    /// URL, and returns the comma-separated path list DevServices imports (asr-participant realm first — it declares the
    /// eherkenning-sim IdP that federates the sibling).
    private static String rewrittenRealmPaths() {
        var keycloakDir = Path.of(System.getProperty("user.dir"), "src", "dev-services", "keycloak");
        var participant = rewriteRealm(keycloakDir.resolve("asr-participant-realm.json"));
        var sim = rewriteRealm(keycloakDir.resolve("eherkenning-sim-realm.json"));
        return participant + "," + sim;
    }

    private static String rewriteRealm(Path source) {
        try {
            var rewritten = Files.readString(source, StandardCharsets.UTF_8).replace(E2EPorts.DEV_KEYCLOAK_URL,
                    E2EPorts.keycloakUrl());
            var target = Files.createTempFile("e2e-" + source.getFileName(), ".json");
            target.toFile().deleteOnExit();
            Files.writeString(target, rewritten, StandardCharsets.UTF_8);
            return target.toAbsolutePath().toString();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot rewrite realm import " + source, e);
        }
    }
}
