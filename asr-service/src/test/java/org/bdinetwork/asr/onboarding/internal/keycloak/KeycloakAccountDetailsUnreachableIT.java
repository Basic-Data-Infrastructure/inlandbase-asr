package org.bdinetwork.asr.onboarding.internal.keycloak;

import java.util.UUID;

import org.bdinetwork.asr.common.AccountLookupFailedException;
import org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerProfile;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.KeycloakBuilder;

import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// An unreachable Keycloak is not a missing account: reading one fails with a message naming the account and the
/// reason, so the caller can log a single WARN that says what went wrong.
///
/// @implNote A `@QuarkusTest` only because the admin client needs the application's REST client on the classpath; it
///           shares [EHerkenningStepUpBrokerProfile] with the other Keycloak-backed tests so it boots no extra app.
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class KeycloakAccountDetailsUnreachableIT {

    @Test
    void accountDetails_keycloakUnreachable_throwsNamingTheAccountAndTheReason() {
        var sub = UUID.randomUUID();
        try (var unreachable = KeycloakBuilder.builder().serverUrl("http://127.0.0.1:1").realm("master")
                .clientId("admin-cli").username("admin").password("admin").build()) {
            var provisioner = new KeycloakApplicantAccountProvisioner(unreachable, "asr-participant");

            assertThatThrownBy(() -> provisioner.accountDetails(sub)).isInstanceOf(AccountLookupFailedException.class)
                    .hasMessageContaining(sub.toString()).hasMessageContaining("could not be read");
        }
    }
}
