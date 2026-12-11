package org.bdinetwork.asr.onboarding.keycloak;

import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.onboarding.EHerkenningTokenKey;

/// Test profile for the end-to-end eHerkenning step-up broker IT: brings up the two-realm dev-services Keycloak
/// (extending [KeycloakProvisioningTestProfile]) and additionally wires the self-signed test public key as the
/// eHerkenning token verifier's trusted key, so the token-accepting complete path is live (KEYC-1192 deferral —
/// production leaves the key unset).
///
/// It is the one shared real-Keycloak stack, and it carries the Mailpit sink for the classes on it that read mail back.
/// Mailpit is declared here rather than on each class: a class-restricted resource gets every class its own Quarkus
/// augmentation during test discovery, even though they share one running application.
public class EHerkenningStepUpBrokerProfile extends KeycloakProvisioningTestProfile {

    @Override
    public List<TestResourceEntry> testResources() {
        return List.of(new TestResourceEntry(MailpitTestResource.class));
    }

    @Override
    public Map<String, String> getConfigOverrides() {
        var overrides = new HashMap<>(super.getConfigOverrides());
        overrides.put("eherkenning.token.public-key-location", EHerkenningTokenKey.PUBLIC_KEY_LOCATION);
        overrides.put("eherkenning.token.expected-audience", EHerkenningTokenKey.AUDIENCE);
        overrides.put("eherkenning.token.allowed-skew-seconds", "30");
        return overrides;
    }
}
