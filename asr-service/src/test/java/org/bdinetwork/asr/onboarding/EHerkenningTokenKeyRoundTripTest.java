package org.bdinetwork.asr.onboarding;

import java.security.interfaces.RSAPublicKey;
import java.time.Duration;

import org.bdinetwork.marketplace.asr.eherkenning.internal.EHerkenningTokenVerifier;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.smallrye.jwt.util.KeyUtils;

/// Isolates the fixed-key round trip outside Quarkus: a verifier trusting the test public key (loaded from the same
/// classpath resource the running application is configured with) must accept a token signed by the matching private
/// key. Guards against a public/private key drift in the test fixture.
class EHerkenningTokenKeyRoundTripTest {

    @Test
    void verifierFromConfiguredPublicKey_acceptsSignedToken() throws Exception {
        var publicKey = (RSAPublicKey) KeyUtils.readPublicKey(EHerkenningTokenKey.PUBLIC_KEY_LOCATION);
        var verifier = new EHerkenningTokenVerifier(publicKey, EHerkenningTokenKey.AUDIENCE, Duration.ofSeconds(30),
                new EHerkenningTokenVerifier.ClaimNames("kvk", "loa", "acting_subject", "represents"));

        var claims = verifier.verify(EHerkenningTokenKey.freshToken("81045678", "loa3", "as-pseudo-tok", true));

        assertThat(claims.kvkNumber()).isEqualTo("81045678");
    }
}
