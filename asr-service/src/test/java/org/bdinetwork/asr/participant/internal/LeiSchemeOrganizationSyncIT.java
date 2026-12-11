package org.bdinetwork.asr.participant.internal;

import java.util.List;
import java.util.UUID;

import jakarta.enterprise.inject.Instance;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;

import org.bdinetwork.asr.participant.FakeParticipantOrganizations;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.TestTransaction;
import io.quarkus.test.junit.QuarkusTest;

/// An organization minted before the LEI moved to `urn:iso6523:0199` still names it under `urn:bdi:legal-id:lei` in its
/// `legal_identifiers` attribute. The changeset lists every such organization; the sync rewrites each listed one and
/// takes it off the list, so a later start does not reach Keycloak for it again, and leaves unlisted ones alone.
@QuarkusTest
@Tag("requires-database")
class LeiSchemeOrganizationSyncIT {

    private static final String OLD = "urn:bdi:legal-id:lei:";
    private static final String NEW = "urn:iso6523:0199:";
    private static final String KVK = "urn:iso6523:0106:12345678";

    @Inject
    LeiSchemeOrganizationSync sync;

    @Inject
    FakeParticipantOrganizations organizations;

    @Inject
    Instance<EntityManager> entityManager;

    @AfterEach
    void forgetOrganizations() {
        organizations.reset();
    }

    @Test
    @TestTransaction
    void listedOrganization_isRewrittenAndTakenOffTheList() {
        var lei = uniqueLei();
        var organizationId = UUID.randomUUID();
        list(organizationId);
        organizations.putLegalIdentifiers(organizationId, List.of(KVK, OLD + lei));

        var changed = sync.syncAll();

        assertThat(organizations.legalIdentifiersOf(organizationId)).containsExactly(KVK, NEW + lei);
        assertThat(changed).isPositive();
        assertThat(isListed(organizationId)).isFalse();
    }

    /// An organization found already right still leaves the list: there is nothing left to retry.
    @Test
    @TestTransaction
    void listedOrganizationAlreadyRight_leavesTheListUnchanged() {
        var organizationId = UUID.randomUUID();
        list(organizationId);
        organizations.putLegalIdentifiers(organizationId, List.of(KVK));

        sync.syncAll();

        assertThat(organizations.legalIdentifiersOf(organizationId)).containsExactly(KVK);
        assertThat(isListed(organizationId)).isFalse();
    }

    @Test
    @TestTransaction
    void unlistedOrganization_isNotTouched() {
        var organizationId = UUID.randomUUID();
        organizations.putLegalIdentifiers(organizationId, List.of(KVK, OLD + "STALE"));

        sync.syncAll();

        assertThat(organizations.legalIdentifiersOf(organizationId)).containsExactly(KVK, OLD + "STALE");
    }

    private void list(UUID organizationId) {
        entityManager.get()
                .createNativeQuery("insert into lei_scheme_keycloak_pending (keycloak_organization_id) values (?1)")
                .setParameter(1, organizationId)
                .executeUpdate();
    }

    private boolean isListed(UUID organizationId) {
        return !entityManager.get()
                .createNativeQuery("select 1 from lei_scheme_keycloak_pending where keycloak_organization_id = ?1")
                .setParameter(1, organizationId)
                .getResultList()
                .isEmpty();
    }

    private static String uniqueLei() {
        return UUID.randomUUID().toString().replace("-", "").substring(0, 20).toUpperCase();
    }
}
