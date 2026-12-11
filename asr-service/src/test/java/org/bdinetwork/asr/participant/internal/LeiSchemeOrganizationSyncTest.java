package org.bdinetwork.asr.participant.internal;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.participant.ParticipantOrganizations;
import org.bdinetwork.asr.participant.internal.persistence.ParticipantRepository;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

/// How the sync treats an identity provider it cannot use: it stops at the first sign that Keycloak is unreachable
/// instead of waiting out a timeout per organization, and a refusal of one organization does not stop the others.
/// Whatever it could not finish stays listed.
class LeiSchemeOrganizationSyncTest {

    private final UUID first = UUID.fromString("00000000-0000-4000-8000-000000000001");
    private final UUID second = UUID.fromString("00000000-0000-4000-8000-000000000002");
    private final UUID third = UUID.fromString("00000000-0000-4000-8000-000000000003");
    private final ListedRepository repository = new ListedRepository(List.of(first, second, third));

    @Test
    void unreachableProvider_stopsAtTheFirstOrganization() {
        var provider = new ScriptedProvider(first, new ParticipantOrganizations.Unreachable("down", null));

        new LeiSchemeOrganizationSync(repository, provider, true).syncAll();

        assertThat(provider.calls).containsExactly(first);
        assertThat(repository.pending).containsExactly(first, second, third);
    }

    @Test
    void oneRefusedOrganization_doesNotStopTheOthers() {
        var provider = new ScriptedProvider(second, new IllegalStateException("HTTP 403"));

        var changed = new LeiSchemeOrganizationSync(repository, provider, true).syncAll();

        assertThat(provider.calls).containsExactly(first, second, third);
        assertThat(repository.pending).containsExactly(second);
        assertThat(changed).isEqualTo(2);
    }

    /// The pending list, held in memory.
    private static final class ListedRepository extends ParticipantRepository {

        final Set<UUID> pending;

        ListedRepository(List<UUID> listed) {
            pending = new LinkedHashSet<>(listed);
        }

        @Override
        public List<UUID> leiSchemeKeycloakPending() {
            return List.copyOf(pending);
        }

        @Override
        public void leiSchemeKeycloakDone(UUID keycloakOrganizationId) {
            pending.remove(keycloakOrganizationId);
        }
    }

    /// A provider that rewrites every organization except `failing`, on which it throws `failure`.
    private static final class ScriptedProvider implements ParticipantOrganizations {

        final List<UUID> calls = new ArrayList<>();
        private final @Nullable UUID failing;
        private final @Nullable RuntimeException failure;

        ScriptedProvider(@Nullable UUID failing, @Nullable RuntimeException failure) {
            this.failing = failing;
            this.failure = failure;
        }

        @Override
        public boolean rewriteLegalIdentifierPrefix(UUID organizationId, String fromPrefix, String toPrefix) {
            calls.add(organizationId);
            if (organizationId.equals(failing) && failure != null) {
                throw failure;
            }
            return true;
        }

        @Override
        public UUID createOrganization(String name, String alias, String description, List<IdentifierUri> ids) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void addUnmanagedMember(UUID organizationId, UUID memberUserId) {
            throw new UnsupportedOperationException();
        }

        @Override
        public void deleteOrganization(UUID organizationId) {
            throw new UnsupportedOperationException();
        }
    }
}
