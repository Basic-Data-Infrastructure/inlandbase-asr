package org.bdinetwork.marketplace.asr.eherkenning;

import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.PublicKey;
import java.security.cert.CertificateFactory;
import java.util.Base64;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

import io.smallrye.jwt.util.KeyUtils;

/// Guards the dev-only trusted-key wiring (see #64): in `%dev`, `eherkenning.token.public-key-location` points at a PEM
/// resource exported from the asr-participant realm's pinned `rsa-generated` signing key, because the verifier's key
/// loader reads a PEM resource and **cannot** fetch the realm's JWKS HTTP endpoint. That export is a copy, so it
/// silently drifts if the realm key is ever rotated without regenerating the PEM — leaving the demo's `complete-token`
/// path verifying against a stale key. This test fails fast on that drift by proving the resource still equals the
/// realm's pinned key.
///
/// Plain JUnit, no container: it reads the same PEM resource through the same SmallRye loader the producer uses, so it
/// also proves the resource is loadable.
class DevParticipantRealmKeyResourceTest {

    /// The classpath PEM the `%dev` profile trusts — must match the literal in `application.properties`.
    private static final String DEV_PUBLIC_KEY_RESOURCE = "eherkenning/dev-asr-participant-realm-public.pem";

    /// The dev-services realm import that pins the signing keypair.
    private static final Path QUARKUS_REALM = ModuleFiles.at("src/dev-services/keycloak/asr-participant-realm.json");

    @Test
    @DisplayName("dev trusted-key PEM equals the asr-participant realm's pinned rsa-generated key")
    void devPublicKeyResource_matchesRealmPinnedSigningKey() throws Exception {
        var resourceKey = KeyUtils.readPublicKey(DEV_PUBLIC_KEY_RESOURCE);
        var realmKey = realmSigningKey();

        // Compare the canonical SubjectPublicKeyInfo encoding rather than relying
        // on provider-specific Key.equals.
        assertThat(resourceKey.getEncoded()).as(
                "the exported dev PEM has drifted from the realm's pinned signing key — "
                        + "regenerate %s from the rsa-generated certificate in %s",
                DEV_PUBLIC_KEY_RESOURCE, QUARKUS_REALM).isEqualTo(realmKey.getEncoded());
    }

    /// The public half of the realm's pinned `rsa-generated` (RS256) provider, recovered from the base64 DER X.509
    /// certificate in its config. The separate `rsa-enc-generated` (RSA-OAEP) provider is deliberately skipped — only
    /// the signing key verifies the brokered token.
    private static PublicKey realmSigningKey() throws Exception {
        var realm = new ObjectMapper().readTree(Files.readString(QUARKUS_REALM));
        var certBase64 = signingProviderCertificate(realm);
        var der = Base64.getDecoder().decode(certBase64);
        var certificate = CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(der));
        return certificate.getPublicKey();
    }

    private static String signingProviderCertificate(JsonNode realm) {
        var providers = realm.path("components").path("org.keycloak.keys.KeyProvider");
        for (var provider : providers) {
            if ("rsa-generated".equals(provider.path("providerId").asText())) {
                return provider.path("config").path("certificate").path(0).asText();
            }
        }
        throw new IllegalStateException(
                "no rsa-generated KeyProvider in " + QUARKUS_REALM + " — the realm no longer pins a signing key");
    }
}
