package org.bdinetwork.asr.participant.internal.keycloak;

import java.util.List;

import org.bdinetwork.asr.common.IdentifierUri;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// White-box unit test of the representation the live adapter posts to Keycloak: an admitted participant's organization
/// is created bare.
///
/// The decision pinned here: no e-mail domain (a domain silently claims every account with a matching address) and no
/// `/admin` or `/signatory` groups (organization groups carry no role assignment in Keycloak 26, ADR-00003 §108). The
/// dev realm's seeded organizations carry both; this proves they are not reproduced.
class KeycloakParticipantOrganizationsBareCreateTest {

    private static final String NAME = "Organised Probe B.V.";
    private static final String ALIAS = "participant-00000000-0000-4000-8000-000000000f01";
    private static final String DESCRIPTION = "Admitted from onboarding request 1";

    @Test
    void bareOrganization_carriesTheIdsAndLegalNameDescription() {
        var organization = KeycloakParticipantOrganizations.bareOrganization(NAME, ALIAS, DESCRIPTION, List.of());

        assertThat(organization.getName()).isEqualTo(NAME);
        assertThat(organization.getAlias()).isEqualTo(ALIAS);
        assertThat(organization.getDescription()).isEqualTo(DESCRIPTION);
        assertThat(organization.isEnabled()).isTrue();
    }

    @Test
    void bareOrganization_carriesNoEmailDomain() {
        var organization = KeycloakParticipantOrganizations.bareOrganization(NAME, ALIAS, DESCRIPTION, List.of());

        assertThat(organization.getDomains()).isNullOrEmpty();
    }

    @Test
    void bareOrganization_carriesNoGroups() {
        var organization = KeycloakParticipantOrganizations.bareOrganization(NAME, ALIAS, DESCRIPTION, List.of());

        assertThat(organization.getGroups()).isNullOrEmpty();
    }

    @Test
    void bareOrganization_carriesNoIdentityProvidersAndNoMembers() {
        var organization = KeycloakParticipantOrganizations.bareOrganization(NAME, ALIAS, DESCRIPTION, List.of());

        assertThat(organization.getIdentityProviders()).isNullOrEmpty();
        assertThat(organization.getMembers()).isNullOrEmpty();
    }

    @Test
    void bareOrganization_carriesIdentifiersAsAttributes() {
        var uri = IdentifierUri.of("urn:iso6523:0106:68750110");
        var organization = KeycloakParticipantOrganizations.bareOrganization(NAME, ALIAS, DESCRIPTION, List.of(uri));

        assertThat(organization.getAttributes()).containsEntry("legal_identifiers", List.of(uri.toString()));
    }
}
