package org.bdinetwork.asr.config;

import java.security.Principal;
import java.util.Set;

import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.security.identity.AuthenticationRequestContext;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.smallrye.mutiny.Uni;

/// Pins [AdminRealmRoleBinding] on its own: `association-admin` survives only on an identity the [AdminRealm] tenant
/// authenticated, and nothing else about the identity changes.
class AdminRealmRoleBindingTest {

    private static final Principal ANNEKE = () -> "anneke";

    private final AdminRealmRoleBinding binding = new AdminRealmRoleBinding();

    @Test
    void adminRole_fromTheAdminTenant_isKept() {
        var identity = identity("admin", Roles.ASSOCIATION_ADMIN);

        assertThat(augment(identity)).isSameAs(identity);
    }

    @Test
    void adminRole_fromTheParticipantTenant_isRemoved_andEveryOtherRoleKept() {
        var augmented = augment(identity("Default", Roles.ASSOCIATION_ADMIN, Roles.REQUESTOR));

        assertThat(augmented.getRoles()).containsExactly(Roles.REQUESTOR);
    }

    @Test
    void adminRole_withNoTenantAtAll_isRemoved() {
        var augmented = augment(identity(null, Roles.ASSOCIATION_ADMIN));

        assertThat(augmented.hasRole(Roles.ASSOCIATION_ADMIN))
                .as("an identity no OIDC tenant produced cannot vouch for its realm — fail closed")
                .isFalse();
    }

    @Test
    void removingTheRole_keepsThePrincipalAndAttributes() {
        var augmented = augment(identity("Default", Roles.ASSOCIATION_ADMIN));

        assertThat(augmented.getPrincipal()).isSameAs(ANNEKE);
        assertThat(augmented.<String>getAttribute(AdminRealm.TENANT_ID_ATTRIBUTE)).isEqualTo("Default");
        assertThat(augmented.isAnonymous()).isFalse();
    }

    @Test
    void identityWithoutTheAdminRole_isLeftAlone() {
        var identity = identity("Default", Roles.REQUESTOR);

        assertThat(augment(identity)).isSameAs(identity);
    }

    private SecurityIdentity augment(SecurityIdentity identity) {
        AuthenticationRequestContext unused = blocking -> Uni.createFrom().item(blocking);
        return binding.augment(identity, unused).await().indefinitely();
    }

    private static SecurityIdentity identity(@Nullable String tenant, String... roles) {
        var builder = QuarkusSecurityIdentity.builder().setPrincipal(ANNEKE).addRoles(Set.of(roles));
        if (tenant != null) {
            builder.addAttribute(AdminRealm.TENANT_ID_ATTRIBUTE, tenant);
        }
        return builder.build();
    }
}
