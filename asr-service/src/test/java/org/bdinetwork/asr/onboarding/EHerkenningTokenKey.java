package org.bdinetwork.asr.onboarding;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.security.PrivateKey;
import java.time.Instant;

import org.jspecify.annotations.Nullable;

import io.smallrye.jwt.build.Jwt;
import io.smallrye.jwt.util.KeyUtils;

/// A **fixed** RSA keypair shipped as test resources, shared by the token-path tests. The public half
/// (`eherkenning/test-broker-public.pem`) is wired into the verifier as its trusted key (via the test config override);
/// the private half (`eherkenning/test-broker-private.pem`) signs the self-signed transient tokens the tests mint.
/// Mirrors the self-signed-key approach of `EHerkenningTokenVerifierTest` (KEYC-1192 deferral).
///
/// A fixed on-disk keypair — rather than a runtime-generated one — is deliberate: under `@QuarkusTest` the test config
/// override and the running application read configuration from different classloaders, so a static generated keypair
/// would differ between the configured public key and the signing key. Loading the same PEM bytes in both places keeps
/// them identical.
public final class EHerkenningTokenKey {

    /// Classpath location of the trusted public key, the form `eherkenning.token.public-key-location` accepts (SmallRye
    /// reads it as a classpath resource).
    public static final String PUBLIC_KEY_LOCATION = "eherkenning/test-broker-public.pem";

    private static final String PRIVATE_KEY_LOCATION = "eherkenning/test-broker-private.pem";

    public static final String AUDIENCE = "asr-service";

    private static final PrivateKey SIGNING_KEY = loadSigningKey();

    private EHerkenningTokenKey() {
    }

    /// A fresh, correctly-audienced transient token carrying the eHerkenning claims, signed by the trusted private key.
    public static String freshToken(String kvk, String loa, String actingSubject, boolean represents) {
        return token(SIGNING_KEY, kvk, loa, actingSubject, represents, Instant.now().plusSeconds(120));
    }

    /// Like [#freshToken] but with no `kvk` claim at all: the shape of a broker round that proved no KvK number.
    public static String freshTokenWithoutKvk(String loa, String actingSubject, boolean represents) {
        return token(SIGNING_KEY, null, loa, actingSubject, represents, Instant.now().plusSeconds(120));
    }

    static String token(
            PrivateKey key,
            @Nullable String kvk,
            String loa,
            String actingSubject,
            boolean represents,
            Instant expiresAt) {
        var claims = Jwt.claims().issuer("eherkenning-sim").audience(AUDIENCE);
        if (kvk != null) {
            claims.claim("kvk", kvk);
        }
        return claims.claim("loa", loa).claim("acting_subject", actingSubject).claim("represents", represents)
                .issuedAt(Instant.now().minusSeconds(5)).expiresAt(expiresAt).jws().sign(key);
    }

    private static PrivateKey loadSigningKey() {
        try {
            return KeyUtils.decodePrivateKey(readResource(PRIVATE_KEY_LOCATION));
        } catch (Exception e) {
            throw new IllegalStateException("Cannot load test eHerkenning signing key", e);
        }
    }

    private static String readResource(String location) {
        try (var in = Thread.currentThread().getContextClassLoader().getResourceAsStream(location)) {
            if (in == null) {
                throw new IllegalStateException("Missing test resource: " + location);
            }
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }
}
