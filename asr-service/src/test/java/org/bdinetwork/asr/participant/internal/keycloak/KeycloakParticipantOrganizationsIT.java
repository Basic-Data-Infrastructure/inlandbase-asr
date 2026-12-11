package org.bdinetwork.asr.participant.internal.keycloak;

import java.util.List;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerProfile;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Exercises the live [KeycloakParticipantOrganizations] against the dev-services Keycloak: mint an organization, then
/// delete it again.
///
/// Enabled again in COMP-407. It used to be `@Disabled` "pending the realm-management manage-realm grant on a running
/// realm", but that reason never applied to this test: it talks only to the DevServices Keycloak, which imports the
/// realm EXPORT — and the export does grant `manage-realm` to `service-account-asr-service-admin`. The grant it was
/// waiting for is present in the only realm it reaches; the running preview/prod realms it referred to are not involved.
/// Disproven empirically too: [OrganizationClaimRealmIT] round-trips organizations through this very adapter, and since
/// COMP-397 every browser-e2e class mints real Keycloak organizations through it on each run.
///
/// Declares [MailpitTestResource] despite never sending mail, exactly as its profile siblings do: Quarkus validates the
/// `mailpit.*` config injection points of every class sharing this profile at augmentation, so a boot triggered by a
/// class without the sink up dies on "mailpit.api.port is required" and takes the profile's whole app instance down with
/// it. The `@Disabled` had masked that this class was never wired for that; re-enabling it surfaced the boot failure on
/// the first run (24 further tests skipped in the fallout).
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class KeycloakParticipantOrganizationsIT {

    @Inject
    KeycloakParticipantOrganizations organizations;

    @Test
    void createOrganization_thenDelete_roundTripsAgainstKeycloak() {
        var organizationAlias = "participant-" + UUID.randomUUID();
        var organizationName = "Live Probe B.V. " + UUID.randomUUID();

        var organizationId = organizations.createOrganization(organizationName, organizationAlias,
                organizationName, List.of());

        try {
            assertThat(organizationId).isNotNull();
        } finally {
            organizations.deleteOrganization(organizationId);
        }
    }

    @Test
    void createOrganization_twoOrganizationsWithSameBaseLegalNameAndDisambiguatedIdentifiers_succeeds() {
        var baseName = "Shared Probe B.V. " + UUID.randomUUID();
        var org1Name = baseName + " (KvK 12345678)";
        var org2Name = baseName + " (KvK 87654321)";
        var alias1 = "participant-" + UUID.randomUUID();
        var alias2 = "participant-" + UUID.randomUUID();

        UUID id1 = null;
        UUID id2 = null;
        try {
            id1 = organizations.createOrganization(org1Name, alias1, org1Name, List.of());
            id2 = organizations.createOrganization(org2Name, alias2, org2Name, List.of());

            assertThat(id1).isNotNull();
            assertThat(id2).isNotNull();
            assertThat(id1).isNotEqualTo(id2);
        } finally {
            if (id1 != null) {
                organizations.deleteOrganization(id1);
            }
            if (id2 != null) {
                organizations.deleteOrganization(id2);
            }
        }
    }

    @Test
    void createOrganization_duplicateName_failsWithConflict() {
        var duplicateName = "Exact Duplicate Probe B.V. " + UUID.randomUUID();
        var alias1 = "participant-" + UUID.randomUUID();
        var alias2 = "participant-" + UUID.randomUUID();

        var id1 = organizations.createOrganization(duplicateName, alias1, duplicateName, List.of());
        try {
            assertThatThrownBy(() -> organizations.createOrganization(duplicateName, alias2, duplicateName, List.of()))
                    .isInstanceOf(IllegalStateException.class)
                    .hasMessageContaining("HTTP 409");
        } finally {
            organizations.deleteOrganization(id1);
        }
    }
}
