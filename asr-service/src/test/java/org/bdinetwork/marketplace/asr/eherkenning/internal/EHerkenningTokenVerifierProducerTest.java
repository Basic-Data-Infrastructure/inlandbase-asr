package org.bdinetwork.marketplace.asr.eherkenning.internal;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.Optional;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.smallrye.jwt.build.Jwt;

/// Plain-JUnit proof that the CDI producer turns the `eherkenning.token.*` configuration into a working
/// [EHerkenningTokenVerifier]: a verifier built from a configured trusted public key accepts a token signed by the
/// matching private key, and an absent key location is a deliberate, loud refusal (the production token endpoint is "not
/// wired" until KEYC-1192 pins the key source) rather than a silently permissive verifier.
class EHerkenningTokenVerifierProducerTest {

    private static final String AUDIENCE = "asr-service";
    private static final Duration SKEW = Duration.ofSeconds(30);
    private static final EHerkenningTokenVerifier.ClaimNames DEFAULT_NAMES = new EHerkenningTokenVerifier.ClaimNames(
            "kvk", "loa", "acting_subject", "represents");
    private static final EHerkenningTokenVerifier.ExpectedOrigin UNCHECKED = EHerkenningTokenVerifier.ExpectedOrigin.UNCHECKED;
    private static final String JWKS = "https://id.example.test/realms/asr-participant/protocol/openid-connect/certs";

    @Test
    @DisplayName("configured trusted PEM key yields a verifier that accepts a matching-key token")
    void build_withConfiguredKey_verifiesMatchingToken() throws Exception {
        var keys = rsaKeyPair();
        var pemLocation = publicKeyPem(keys);

        var verifier = EHerkenningTokenVerifierProducer.build(Optional.of(pemLocation), UNCHECKED, AUDIENCE, SKEW,
                DEFAULT_NAMES);

        var token = Jwt.claims().audience(AUDIENCE).claim("kvk", "68750110").claim("loa", "loa3")
                .claim("acting_subject", "as-pseudo-1").claim("represents", true)
                .issuedAt(Instant.now().minusSeconds(5)).expiresAt(Instant.now().plusSeconds(120)).jws()
                .sign(keys.getPrivate());

        var claims = verifier.verify(token);

        assertThat(claims.kvkNumber()).isEqualTo("68750110");
        assertThat(claims.loa()).isEqualTo("loa3");
    }

    @Test
    @DisplayName("absent key location is a loud refusal, not a permissive verifier")
    void build_withoutKeyLocation_refuses() {
        assertThatThrownBy(
                () -> EHerkenningTokenVerifierProducer.build(Optional.empty(), UNCHECKED, AUDIENCE, SKEW,
                        DEFAULT_NAMES))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("public-key-location");
    }

    @Test
    @DisplayName("configured claim names are threaded into the built verifier")
    void build_threadsConfiguredClaimNames_intoVerifier() throws Exception {
        var keys = rsaKeyPair();
        var pemLocation = publicKeyPem(keys);
        var customNames = new EHerkenningTokenVerifier.ClaimNames("company_id", "assurance", "actor",
                "is_representative");

        var verifier = EHerkenningTokenVerifierProducer.build(Optional.of(pemLocation), UNCHECKED, AUDIENCE, SKEW,
                customNames);

        var token = Jwt.claims().audience(AUDIENCE).claim("company_id", "68750110").claim("assurance", "loa3")
                .claim("actor", "as-pseudo-1").claim("is_representative", true).issuedAt(Instant.now().minusSeconds(5))
                .expiresAt(Instant.now().plusSeconds(120)).jws().sign(keys.getPrivate());

        var claims = verifier.verify(token);

        assertThat(claims.kvkNumber()).isEqualTo("68750110");
        assertThat(claims.loa()).isEqualTo("loa3");
        assertThat(claims.actingSubjectPseudonym()).isEqualTo("as-pseudo-1");
    }

    @Test
    @DisplayName("JWKS location without issuer and authorized party is a loud refusal")
    void build_jwksLocationWithoutOrigin_refuses() {
        var issuerOnly = new EHerkenningTokenVerifier.ExpectedOrigin(Optional.of("https://id.example.test/realms/x"),
                Optional.empty());

        assertThatThrownBy(() -> EHerkenningTokenVerifierProducer.build(Optional.of(JWKS), UNCHECKED, AUDIENCE, SKEW,
                DEFAULT_NAMES)).isInstanceOf(IllegalArgumentException.class).hasMessageContaining("expected issuer");
        assertThatThrownBy(() -> EHerkenningTokenVerifierProducer.build(Optional.of(JWKS), issuerOnly, AUDIENCE, SKEW,
                DEFAULT_NAMES)).isInstanceOf(IllegalArgumentException.class)
                .hasMessageContaining("expected authorized party");
    }

    @Test
    @DisplayName("JWKS location with issuer and authorized party builds without fetching the key set")
    void build_jwksLocationWithOrigin_buildsLazily() {
        var origin = new EHerkenningTokenVerifier.ExpectedOrigin(Optional.of("https://id.example.test/realms/x"),
                Optional.of("asr-frontend"));

        assertThat(EHerkenningTokenVerifierProducer.build(Optional.of(JWKS), origin, AUDIENCE, SKEW, DEFAULT_NAMES))
                .isNotNull();
    }

    @Test
    @DisplayName("trust-own-realm derives the JWKS from the expected issuer")
    void keyLocation_trustOwnRealm_isTheIssuersJwks() {
        var origin = new EHerkenningTokenVerifier.ExpectedOrigin(
                Optional.of("https://id.example.test/realms/asr-participant/"), Optional.of("asr-frontend"));

        assertThat(EHerkenningTokenVerifierProducer.keyLocation(Optional.empty(), true, origin)).contains(JWKS);
    }

    @Test
    @DisplayName("without trust-own-realm the configured location is used as is")
    void keyLocation_notTrustingOwnRealm_isTheConfiguredLocation() {
        assertThat(EHerkenningTokenVerifierProducer.keyLocation(Optional.of("eherkenning/k.pem"), false, UNCHECKED))
                .contains("eherkenning/k.pem");
        assertThat(EHerkenningTokenVerifierProducer.keyLocation(Optional.empty(), false, UNCHECKED)).isEmpty();
    }

    @Test
    @DisplayName("trust-own-realm with a key location, or without an issuer, is a loud refusal")
    void keyLocation_trustOwnRealmMisconfigured_refuses() {
        var origin = new EHerkenningTokenVerifier.ExpectedOrigin(Optional.of("https://id.example.test/realms/x"),
                Optional.of("asr-frontend"));

        assertThatThrownBy(
                () -> EHerkenningTokenVerifierProducer.keyLocation(Optional.of("eherkenning/k.pem"), true, origin))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("both set");
        assertThatThrownBy(() -> EHerkenningTokenVerifierProducer.keyLocation(Optional.empty(), true, UNCHECKED))
                .isInstanceOf(IllegalStateException.class).hasMessageContaining("expected-issuer");
    }

    private static KeyPair rsaKeyPair() throws Exception {
        var generator = KeyPairGenerator.getInstance("RSA");
        generator.initialize(2048);
        return generator.generateKeyPair();
    }

    /// The public key as an inline PEM string; the SmallRye key loader accepts raw PEM content as the "location" as
    /// well as classpath/file references.
    private static String publicKeyPem(KeyPair keys) {
        var base64 = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.UTF_8))
                .encodeToString(keys.getPublic().getEncoded());
        return "-----BEGIN PUBLIC KEY-----\n" + base64 + "\n-----END PUBLIC KEY-----\n";
    }
}
