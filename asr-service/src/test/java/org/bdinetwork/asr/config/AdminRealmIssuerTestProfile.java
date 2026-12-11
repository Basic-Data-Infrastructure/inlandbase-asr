package org.bdinetwork.asr.config;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import org.bdinetwork.asr.onboarding.keycloak.KeycloakProvisioningTestProfile;
import org.bdinetwork.asr.onboarding.keycloak.MailpitTestResource;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;

/// Brings up the dev-services Keycloak with BOTH application realms and BOTH OIDC tenants live, so a token from either
/// realm is routed by its issuer exactly as in dev and on preview (ADR-00033). It also carries the Mailpit sink and the
/// three mail footer items in the Keycloak container environment, which is where the theme reads them from at send time,
/// so the configured-footer mail case runs on this stack instead of a stack of its own.
///
/// @implNote The Admin Realm is imported from a temp copy whose `asr-service-admin` service account also holds
///           `association-admin`, so a token that carries the admin role but not the asr-service audience can be minted:
///           `AsrServiceAudienceEnforcementIT` proves that one is refused. The seeded realm itself is unchanged.
public class AdminRealmIssuerTestProfile extends KeycloakProvisioningTestProfile {

    /// The privacy link the Keycloak theme puts in the mail footer on this stack; `EmailFooterConfiguredIT` asserts it.
    public static final String FOOTER_PRIVACY_URL = "https://privacy.example/statement";
    /// The contact link the Keycloak theme puts in the mail footer on this stack; `EmailFooterConfiguredIT` asserts it.
    public static final String FOOTER_CONTACT_URL = "mailto:team@example.org";
    /// The postal address the Keycloak theme puts in the mail footer on this stack; `EmailFooterConfiguredIT`
    /// asserts it.
    public static final String FOOTER_ADDRESS = "Example Street 1, 1000 AA Example";

    private static final String ADMIN_REALM_COPY_PROPERTY = "admin-realm-issuer-test.realm-copy";

    @Override
    public List<TestResourceEntry> testResources() {
        return List.of(new TestResourceEntry(MailpitTestResource.class));
    }

    @Override
    public Map<String, String> getConfigOverrides() {
        var overrides = new HashMap<>(super.getConfigOverrides());
        overrides.put("quarkus.keycloak.devservices.realm-path",
                overrides.get("quarkus.keycloak.devservices.realm-path") + "," + adminRealmCopy());
        overrides.put("quarkus.oidc.admin.tenant-enabled", "true");
        overrides.put("quarkus.oidc.admin.auth-server-url", "${keycloak.url}/realms/asr-admin");
        // The Admin Realm's own service account, for the one write asr-service makes to an administrator's account.
        overrides.put("asr.admin-realm.admin-client.server-url", "${keycloak.url}");
        overrides.put("asr.admin-realm.admin-client.client-secret", "secret");
        overrides.put("quarkus.keycloak.devservices.container-env.\"ASR_MAIL_FOOTER_PRIVACY_URL\"", FOOTER_PRIVACY_URL);
        overrides.put("quarkus.keycloak.devservices.container-env.\"ASR_MAIL_FOOTER_CONTACT_URL\"", FOOTER_CONTACT_URL);
        overrides.put("quarkus.keycloak.devservices.container-env.\"ASR_MAIL_FOOTER_ADDRESS\"", FOOTER_ADDRESS);
        return overrides;
    }

    /// Written once per JVM, so every call returns the identical override map and the app is not rebooted per test.
    private static String adminRealmCopy() {
        var properties = System.getProperties();
        synchronized (properties) {
            var existing = properties.getProperty(ADMIN_REALM_COPY_PROPERTY);
            if (existing != null) {
                return existing;
            }
            var copy = writeAdminRealmCopy();
            properties.setProperty(ADMIN_REALM_COPY_PROPERTY, copy);
            return copy;
        }
    }

    private static String writeAdminRealmCopy() {
        var source = Path.of(System.getProperty("user.dir"), "src", "dev-services", "keycloak", "asr-admin-realm.json");
        try {
            var mapper = new ObjectMapper();
            var realm = mapper.readTree(Files.readString(source));
            for (var user : realm.get("users")) {
                if ("asr-service-admin".equals(user.path("serviceAccountClientId").asText())) {
                    ((ArrayNode) user.get("realmRoles")).add(Roles.ASSOCIATION_ADMIN);
                }
            }
            var target = Files.createTempFile("admin-realm-issuer-", ".json");
            target.toFile().deleteOnExit();
            Files.writeString(target, mapper.writeValueAsString(realm));
            return target.toAbsolutePath().toString();
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot write the Admin Realm test copy from " + source, e);
        }
    }
}
