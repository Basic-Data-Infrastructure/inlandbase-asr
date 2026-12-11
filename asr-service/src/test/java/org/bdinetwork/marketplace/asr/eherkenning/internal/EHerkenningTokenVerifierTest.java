package org.bdinetwork.marketplace.asr.eherkenning.internal;

import java.io.IOException;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.PrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.Set;

import org.bdinetwork.asr.attribute.EvidenceOutcome;
import org.jose4j.jwk.RsaJsonWebKey;
import org.jose4j.keys.resolvers.JwksVerificationKeyResolver;
import org.jose4j.lang.UnresolvableKeyException;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.smallrye.jwt.build.Jwt;

/// Plain-JUnit (no Quarkus, no live broker, no Keycloak round-trip) proof that the transient signed token is verified —
/// signature, audience, freshness — before any claim is extracted (ADR-00014 Option 2). Tokens are self-signed in-test
/// with a generated RSA keypair; the verifier trusts only the matching public key and a configured audience.
class EHerkenningTokenVerifierTest {

    private static final String AUDIENCE = "asr-service";
    private static final Duration SKEW = Duration.ofSeconds(30);

    private static final EHerkenningTokenVerifier.ClaimNames DEFAULT_NAMES = new EHerkenningTokenVerifier.ClaimNames(
            "kvk", "loa", "acting_subject", "represents");

    private static final KeyPair trusted = generateKeyPair();
    private static final KeyPair untrusted = generateKeyPair();

    private final EHerkenningTokenVerifier verifier = new EHerkenningTokenVerifier((RSAPublicKey) trusted.getPublic(),
            AUDIENCE, SKEW, DEFAULT_NAMES);

    private static KeyPair generateKeyPair() {
        try {
            var generator = KeyPairGenerator.getInstance("RSA");
            generator.initialize(2048);
            return generator.generateKeyPair();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IllegalStateException("RSA unavailable", e);
        }
    }

    private static String token(PrivateKey key, String audience, Instant expiresAt) {
        return Jwt.claims().issuer("eherkenning-broker").audience(audience).claim("kvk", "68750110")
                .claim("loa", "loa3").claim("acting_subject", "as-pseudo-1").claim("represents", true)
                .issuedAt(Instant.now().minusSeconds(5)).expiresAt(expiresAt).jws().sign(key);
    }

    private static String freshToken(PrivateKey key, String audience) {
        return token(key, audience, Instant.now().plusSeconds(120));
    }

    @Test
    @DisplayName("valid fresh correctly-audienced token: claims read from payload")
    void verify_validToken_extractsClaimsFromPayload() {
        var claims = verifier.verify(freshToken(trusted.getPrivate(), AUDIENCE));

        assertThat(claims.kvkNumber()).isEqualTo("68750110");
        assertThat(claims.loa()).isEqualTo("loa3");
        assertThat(claims.actingSubjectPseudonym()).isEqualTo("as-pseudo-1");
        assertThat(claims.represents()).isTrue();
    }

    @Test
    @DisplayName("verified claims feed complete() -> expected Matched claim set")
    void verify_thenComplete_yieldsExpectedClaimSet() {
        var uri = org.bdinetwork.asr.common.IdentifierUri.of("urn:iso6523:0106:68750110");
        var subject = new org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier();
        subject.identifierUri = uri;
        var claims = verifier.verify(freshToken(trusted.getPrivate(), AUDIENCE));

        var outcome = new EHerkenningClaimVerificationProvider().complete(subject, claims);

        assertThat(outcome).isInstanceOf(EvidenceOutcome.Matched.class);
    }

    @Test
    @DisplayName("wrong/untrusted signing key is rejected")
    void verify_untrustedKey_isRejected() {
        var forged = freshToken(untrusted.getPrivate(), AUDIENCE);

        assertThatThrownBy(() -> verifier.verify(forged)).isInstanceOf(EHerkenningTokenException.class);
    }

    @Test
    @DisplayName("expired token is rejected")
    void verify_expiredToken_isRejected() {
        var stale = token(trusted.getPrivate(), AUDIENCE, Instant.now().minusSeconds(120));

        assertThatThrownBy(() -> verifier.verify(stale)).isInstanceOf(EHerkenningTokenException.class);
    }

    @Test
    @DisplayName("wrong audience is rejected")
    void verify_wrongAudience_isRejected() {
        var misaddressed = freshToken(trusted.getPrivate(), "some-other-service");

        assertThatThrownBy(() -> verifier.verify(misaddressed)).isInstanceOf(EHerkenningTokenException.class);
    }

    @Test
    @DisplayName("verifier exposes only token-sourced claim names (no KC user attributes)")
    void verify_doesNotConsultKeycloakUserAttributes() {
        // The verifier's only inputs are the token string and the configured key +
        // audience; it has no Keycloak/OIDC collaborator, so no claim can be sourced
        // from a user attribute or userinfo. Asserted structurally: the claim names
        // it reads are exactly the token payload keys, nothing account-bound.
        assertThat(verifier.tokenClaimNames())
                .containsExactlyInAnyOrderElementsOf(Set.of("kvk", "loa", "acting_subject", "represents"));
    }

    @Test
    @DisplayName("configured custom claim names: claims read from the renamed payload keys")
    void verify_customClaimNames_extractsFromConfiguredKeys() {
        // A deployment whose broker facade / IdP-mapper emits different neutral key
        // names (ADR-00014 configurable contract) configures the verifier to read
        // those names — no ASR code change.
        var customNames = new EHerkenningTokenVerifier.ClaimNames("company_id", "assurance", "actor",
                "is_representative");
        var customVerifier = new EHerkenningTokenVerifier((RSAPublicKey) trusted.getPublic(), AUDIENCE, SKEW,
                customNames);
        var token = Jwt.claims().issuer("eherkenning-broker").audience(AUDIENCE).claim("company_id", "68750110")
                .claim("assurance", "loa3").claim("actor", "as-pseudo-1").claim("is_representative", true)
                .issuedAt(Instant.now().minusSeconds(5)).expiresAt(Instant.now().plusSeconds(120)).jws()
                .sign(trusted.getPrivate());

        var claims = customVerifier.verify(token);

        assertThat(claims.kvkNumber()).isEqualTo("68750110");
        assertThat(claims.loa()).isEqualTo("loa3");
        assertThat(claims.actingSubjectPseudonym()).isEqualTo("as-pseudo-1");
        assertThat(claims.represents()).isTrue();
        assertThat(customVerifier.tokenClaimNames())
                .containsExactlyInAnyOrderElementsOf(Set.of("company_id", "assurance", "actor", "is_representative"));
    }

    private static final String REALM = "https://id.example.test/realms/asr-participant";
    private static final String CLIENT = "asr-frontend";
    private static final EHerkenningTokenVerifier.ExpectedOrigin ORIGIN = new EHerkenningTokenVerifier.ExpectedOrigin(
            Optional.of(REALM), Optional.of(CLIENT));

    private final EHerkenningTokenVerifier originVerifier = new EHerkenningTokenVerifier(
            (RSAPublicKey) trusted.getPublic(), ORIGIN, AUDIENCE, SKEW, DEFAULT_NAMES);

    private static String realmToken(PrivateKey key, String issuer, String authorizedParty) {
        return realmToken(key, issuer, Optional.of(authorizedParty));
    }

    private static String realmToken(PrivateKey key, String issuer, Optional<String> authorizedParty) {
        var builder = Jwt.claims().issuer(issuer).audience(AUDIENCE).claim("kvk", "68750110").claim("loa", "loa3")
                .claim("acting_subject", "as-pseudo-1").claim("represents", true)
                .issuedAt(Instant.now().minusSeconds(5)).expiresAt(Instant.now().plusSeconds(120));
        authorizedParty.ifPresent(client -> builder.claim("azp", client));
        return builder.jws().sign(key);
    }

    @Test
    @DisplayName("expected issuer and authorized party: matching token accepted")
    void verify_expectedOrigin_acceptsMatchingToken() {
        var claims = originVerifier.verify(realmToken(trusted.getPrivate(), REALM, CLIENT));

        assertThat(claims.kvkNumber()).isEqualTo("68750110");
    }

    @Test
    @DisplayName("same realm key, another realm's issuer: rejected")
    void verify_wrongIssuer_isRejected() {
        var token = realmToken(trusted.getPrivate(), "https://id.example.test/realms/other", CLIENT);

        assertThatThrownBy(() -> originVerifier.verify(token)).isInstanceOf(EHerkenningTokenException.class);
    }

    @Test
    @DisplayName("same realm key, another client's token: rejected")
    void verify_wrongAuthorizedParty_isRejected() {
        var token = realmToken(trusted.getPrivate(), REALM, "asr-service-admin");

        assertThatThrownBy(() -> originVerifier.verify(token)).isInstanceOf(EHerkenningTokenException.class)
                .hasMessageContaining("azp");
    }

    @Test
    @DisplayName("same realm key, no authorized party: rejected")
    void verify_missingAuthorizedParty_isRejected() {
        var token = realmToken(trusted.getPrivate(), REALM, Optional.empty());

        assertThatThrownBy(() -> originVerifier.verify(token)).isInstanceOf(EHerkenningTokenException.class);
    }

    @Test
    @DisplayName("key-set resolver: token signed by a key in the set accepted, other key rejected")
    void verify_keySetResolver_resolvesSigningKey() throws Exception {
        var jwk = new RsaJsonWebKey((RSAPublicKey) trusted.getPublic());
        var keySetVerifier = new EHerkenningTokenVerifier(new JwksVerificationKeyResolver(List.of(jwk)), ORIGIN,
                AUDIENCE, SKEW, DEFAULT_NAMES);

        assertThat(keySetVerifier.verify(realmToken(trusted.getPrivate(), REALM, CLIENT)).kvkNumber())
                .isEqualTo("68750110");
        var forged = realmToken(untrusted.getPrivate(), REALM, CLIENT);
        assertThatThrownBy(() -> keySetVerifier.verify(forged)).isInstanceOf(EHerkenningTokenException.class);
    }

    @Test
    @DisplayName("key-set verifier without issuer and authorized party cannot be built")
    void keySetVerifier_withoutOrigin_isRefused() {
        var keySet = new JwksVerificationKeyResolver(List.of());
        var issuerOnly = new EHerkenningTokenVerifier.ExpectedOrigin(Optional.of(REALM), Optional.empty());

        assertThatThrownBy(() -> new EHerkenningTokenVerifier(keySet, EHerkenningTokenVerifier.ExpectedOrigin.UNCHECKED,
                AUDIENCE, SKEW, DEFAULT_NAMES)).isInstanceOf(IllegalArgumentException.class);
        assertThatThrownBy(() -> new EHerkenningTokenVerifier(keySet, issuerOnly, AUDIENCE, SKEW, DEFAULT_NAMES))
                .isInstanceOf(IllegalArgumentException.class);
    }

    @Test
    @DisplayName("trusted key, algorithm other than RS256: rejected")
    void verify_nonRs256Algorithm_isRejected() {
        var rs384 = Jwt.claims().issuer(REALM).audience(AUDIENCE).claim("azp", CLIENT).claim("kvk", "68750110")
                .issuedAt(Instant.now().minusSeconds(5)).expiresAt(Instant.now().plusSeconds(120)).jws()
                .algorithm(io.smallrye.jwt.algorithm.SignatureAlgorithm.RS384).sign(trusted.getPrivate());

        assertThatThrownBy(() -> originVerifier.verify(rs384)).isInstanceOf(EHerkenningTokenException.class);
    }

    @Test
    @DisplayName("key set unreachable: an outage, not a rejected token")
    void verify_keySetUnreachable_isKeySourceOutage() {
        var unreachable = new EHerkenningTokenVerifier((jws, nested) -> {
            throw new UnresolvableKeyException("JWKS fetch failed", new IOException("connect timed out"));
        }, ORIGIN, AUDIENCE, SKEW, DEFAULT_NAMES);
        var token = realmToken(trusted.getPrivate(), REALM, CLIENT);

        assertThatThrownBy(() -> unreachable.verify(token))
                .isInstanceOf(EHerkenningKeySourceUnavailableException.class);
    }

    @Test
    @DisplayName("key set reachable but holds no matching key: a rejected token")
    void verify_keySetWithoutMatchingKey_isRejectedToken() {
        var empty = new EHerkenningTokenVerifier((jws, nested) -> {
            throw new UnresolvableKeyException("no key matches");
        }, ORIGIN, AUDIENCE, SKEW, DEFAULT_NAMES);
        var token = realmToken(trusted.getPrivate(), REALM, CLIENT);

        assertThatThrownBy(() -> empty.verify(token)).isInstanceOf(EHerkenningTokenException.class);
    }
}
