package org.bdinetwork.asr.onboarding.internal.keycloak;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// The username a new applicant account is created with follows the realm's `registrationEmailAsUsername` (ADR-00039).
/// The live account created in an email-as-username realm is covered by `KeycloakApplicantAccountProvisionerIT`.
class KeycloakApplicantAccountProvisionerUsernameTest {

    @Test
    void realmWithEmailAsUsername_createsTheAccountWithoutAUsername() {
        assertThat(KeycloakApplicantAccountProvisioner.usernameFor(true)).isNull();
    }

    @Test
    void realmWithSeparateUsernames_createsTheAccountUnderAGeneratedUsername() {
        assertThat(KeycloakApplicantAccountProvisioner.usernameFor(false)).matches("applicant-[0-9a-f-]{36}");
    }

    @Test
    void generatedUsernames_areUniquePerAccount() {
        assertThat(KeycloakApplicantAccountProvisioner.usernameFor(false))
                .isNotEqualTo(KeycloakApplicantAccountProvisioner.usernameFor(false));
    }
}
