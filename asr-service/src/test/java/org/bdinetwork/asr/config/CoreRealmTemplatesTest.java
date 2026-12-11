package org.bdinetwork.asr.config;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.dataformat.yaml.YAMLFactory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/// File-level contract for reusable ASR realm starting templates, independent of any deployment or seeded data.
class CoreRealmTemplatesTest {

    private static final Path REALMS = ModuleFiles.at("../keycloak/core-realms");
    private static final ObjectMapper YAML = new ObjectMapper(new YAMLFactory());
    private static final Pattern ENV_SECRET = Pattern.compile("\\$\\(env:[A-Z0-9_]+\\)");
    private static final Pattern BRANDING = Pattern.compile("ctn|connected[\\s_-]*trade[\\s_-]*network|keycloakify",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern EHERKENNING = Pattern.compile("e[\\s_-]*herkenning|urn:etoegang:",
            Pattern.CASE_INSENSITIVE);
    private static final Set<String> SECRET_KEYS = Set.of("secret", "clientSecret", "password", "privateKey", "apiKey",
            "secretData");

    @ParameterizedTest
    @ValueSource(strings = { "asr-participant", "asr-admin" })
    void templates_areGenericAndHoldNoSeededDataOrLiteralSecrets(String name) throws IOException {
        var file = REALMS.resolve(name + ".yaml");
        var text = Files.readString(file);
        var realm = YAML.readTree(text);

        assertThat(realm.path("realm").asText()).as("realm name in %s", file).isEqualTo(name);
        assertThat(realm.path("loginTheme").asText()).as("login theme in %s", file).isEqualTo("keycloak.v2");
        assertThat(realm.path("emailTheme").asText()).as("email theme in %s", file).isEqualTo("keycloak");
        assertGeneric(realm, text, file.toString());
    }

    @Test
    void participantTemplate_retainsTheAsrClientsRolesAndFlows() throws IOException {
        var realm = read("asr-participant");
        assertThat(names(realm.path("roles").path("realm"), "name")).contains("requestor")
                .doesNotContain("association-admin");
        assertThat(names(realm.path("roles").path("client").path("external-claims-mapper"), "name"))
                .contains("read-claims");
        assertAudienceAnchor(client(realm, "asr-service"));
        assertPortal(client(realm, "asr-frontend"));

        var claimsMapper = client(realm, "external-claims-mapper");
        assertServiceAccount(claimsMapper);
        assertAudience(claimsMapper);
        assertServiceAccount(client(realm, "asr-service-admin"));
        assertThat(texts(client(realm, "asr-service-admin").path("defaultClientScopes"))).contains("kc-admin-api");

        var quarkus = client(realm, "quarkus-app");
        assertBoolean(quarkus, "standardFlowEnabled", true);
        assertBoolean(quarkus, "implicitFlowEnabled", false);
        assertBoolean(quarkus, "directAccessGrantsEnabled", false);
        assertBoolean(quarkus, "serviceAccountsEnabled", true);
        assertBoolean(quarkus, "publicClient", false);
        assertSecret(quarkus);
        assertThat(texts(quarkus.path("redirectUris"))).containsExactly("$(env:QUARKUS_APP_REDIRECT_URI)");
        assertBoolean(client(realm, "admin-cli"), "directAccessGrantsEnabled", false);

        var legalIdentifiers = named(realm.path("clientScopes"), "name", "legal_identifiers");
        var mapper = named(legalIdentifiers.path("protocolMappers"), "protocolMapper", "external-claims-mapper");
        assertThat(mapper.path("config").path("clientId").asText()).isEqualTo("external-claims-mapper");

        assertThat(realm.path("browserFlow").asText()).isEqualTo("browser");
        assertThat(realm.path("clientAuthenticationFlow").asText()).isEqualTo("clients");
        assertThat(realm.path("resetCredentialsFlow").asText()).isEqualTo("reset credentials with email OTP");
        var flows = realm.path("authenticationFlows");
        assertThat(names(named(flows, "alias", "browser").path("authenticationExecutions"), "flowAlias"))
                .contains("forms");
        assertThat(names(named(flows, "alias", "clients").path("authenticationExecutions"), "authenticator"))
                .contains("client-secret");
        assertThat(names(named(flows, "alias", "reset credentials with email OTP").path("authenticationExecutions"),
                "authenticator")).contains("ext-email-otp", "reset-password");
    }

    @Test
    void adminTemplate_retainsTheAdminClientsAndRole() throws IOException {
        var realm = read("asr-admin");
        assertThat(names(realm.path("roles").path("realm"), "name")).containsExactly("association-admin");
        assertAudienceAnchor(client(realm, "asr-service"));
        assertPortal(client(realm, "asr-admin-portal"));
        var serviceAdmin = client(realm, "asr-service-admin");
        assertServiceAccount(serviceAdmin);
        assertThat(texts(serviceAdmin.path("defaultClientScopes"))).contains("kc-admin-api");
    }

    @Test
    void genericGuard_rejectsEmptySectionsBrandingEherkenningMappersAndLiteralSecrets() {
        var realm = YAML.createObjectNode();
        realm.putArray("users");
        assertThatThrownBy(() -> assertGeneric(realm, "", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("users");
        realm.remove("users");
        realm.putArray("organizations");
        assertThatThrownBy(() -> assertGeneric(realm, "", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("organizations");
        realm.remove("organizations");
        assertThatThrownBy(() -> assertGeneric(realm, "Connected Trade Network", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("branding");
        assertThatThrownBy(() -> assertGeneric(realm, "CTN login", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("branding");
        assertThatThrownBy(() -> assertGeneric(realm, "Keycloakify", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("branding");
        realm.putArray("identityProviderMappers").addObject().put("identityProviderAlias", "eHerkenning");
        assertThatThrownBy(() -> assertGeneric(realm, "", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("eHerkenning");
        realm.remove("identityProviderMappers");
        var client = realm.putArray("clients").addObject();
        client.putArray("protocolMappers").addObject().putObject("config")
                .put("user.session.note", "urn:etoegang:core:assurance-class");
        assertThatThrownBy(() -> assertGeneric(realm, "", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("eHerkenning");
        client.remove("protocolMappers");
        client.put("secret", "literal");
        assertThatThrownBy(() -> assertGeneric(realm, "", "mutated"))
                .isInstanceOf(AssertionError.class).hasMessageContaining("secret");
        client.put("secret", "$(env:CLIENT_SECRET)");
        assertGeneric(realm, "", "mutated");
    }

    @Test
    void booleanGuard_doesNotMistakeAnOmittedOrEnabledImplicitFlowForFalse() {
        var client = YAML.createObjectNode().put("clientId", "quarkus-app");
        assertThatThrownBy(() -> assertBoolean(client, "implicitFlowEnabled", false))
                .isInstanceOf(AssertionError.class);
        client.put("implicitFlowEnabled", true);
        assertThatThrownBy(() -> assertBoolean(client, "implicitFlowEnabled", false))
                .isInstanceOf(AssertionError.class);
    }

    @Test
    void audienceGuard_requiresTheRightMapperAndAnAccessTokenClaim() {
        var client = YAML.createObjectNode().put("clientId", "caller");
        var mapper = client.putArray("protocolMappers").addObject().put("protocolMapper", "oidc-audience-mapper");
        var config = mapper.putObject("config").put("included.client.audience", "other-service")
                .put("access.token.claim", "true");
        assertThatThrownBy(() -> assertAudience(client)).isInstanceOf(AssertionError.class);
        config.put("included.client.audience", "asr-service").put("access.token.claim", "false");
        assertThatThrownBy(() -> assertAudience(client)).isInstanceOf(AssertionError.class);
        config.put("access.token.claim", "true");
        assertAudience(client);
    }

    private static void assertGeneric(JsonNode realm, String text, String file) {
        for (var section : List.of("users", "organizations")) {
            assertThat(realm.has(section)).as("%s in %s", section, file).isFalse();
        }
        assertThat(BRANDING.matcher(text).find()).as("CTN or Keycloakify branding in %s", file).isFalse();
        assertNoEherkenningMappers(realm, file);
        assertSecretsArePlaceholders(realm, file, false);
    }

    private static void assertNoEherkenningMappers(JsonNode node, String path) {
        if (node.isObject()) {
            for (var entry : node.properties()) {
                var childPath = path + "." + entry.getKey();
                if (Set.of("identityProviderMappers", "protocolMappers").contains(entry.getKey())) {
                    assertThat(EHERKENNING.matcher(entry.getValue().toString()).find())
                            .as("eHerkenning mapper in %s", childPath).isFalse();
                }
                assertNoEherkenningMappers(entry.getValue(), childPath);
            }
        } else if (node.isArray()) {
            for (var value : node) {
                assertNoEherkenningMappers(value, path + "[]");
            }
        }
    }

    private static void assertSecretsArePlaceholders(JsonNode node, String path, boolean credentials) {
        if (node.isObject()) {
            for (var entry : node.properties()) {
                var key = entry.getKey();
                var value = entry.getValue();
                var childPath = path + "." + key;
                if (SECRET_KEYS.contains(key) || (path.endsWith(".smtpServer") && "user".equals(key))
                        || (credentials && "value".equals(key))) {
                    assertThat(value.isTextual() && ENV_SECRET.matcher(value.asText()).matches())
                            .as("environment placeholder for %s", childPath).isTrue();
                } else {
                    assertSecretsArePlaceholders(value, childPath, credentials || "credentials".equals(key));
                }
            }
        } else if (node.isArray()) {
            for (var value : node) {
                assertSecretsArePlaceholders(value, path + "[]", credentials);
            }
        }
    }

    private static void assertAudienceAnchor(JsonNode client) {
        assertBoolean(client, "bearerOnly", true);
        assertBoolean(client, "standardFlowEnabled", false);
        assertBoolean(client, "implicitFlowEnabled", false);
        assertBoolean(client, "directAccessGrantsEnabled", false);
        assertBoolean(client, "serviceAccountsEnabled", false);
    }

    private static void assertPortal(JsonNode client) {
        assertBoolean(client, "publicClient", false);
        assertBoolean(client, "standardFlowEnabled", true);
        assertBoolean(client, "implicitFlowEnabled", false);
        assertBoolean(client, "directAccessGrantsEnabled", false);
        assertBoolean(client, "serviceAccountsEnabled", false);
        assertThat(client.path("attributes").path("pkce.code.challenge.method").asText()).isEqualTo("S256");
        assertSecret(client);
        assertAudience(client);
    }

    private static void assertServiceAccount(JsonNode client) {
        assertBoolean(client, "publicClient", false);
        assertBoolean(client, "standardFlowEnabled", false);
        assertBoolean(client, "implicitFlowEnabled", false);
        assertBoolean(client, "directAccessGrantsEnabled", false);
        assertBoolean(client, "serviceAccountsEnabled", true);
        assertSecret(client);
    }

    private static void assertSecret(JsonNode client) {
        assertThat(client.path("secret").asText()).as("secret for %s", client.path("clientId").asText())
                .matches(ENV_SECRET);
    }

    private static void assertAudience(JsonNode client) {
        var mappers = new ArrayList<JsonNode>();
        for (var mapper : client.path("protocolMappers")) {
            if ("oidc-audience-mapper".equals(mapper.path("protocolMapper").asText())
                    && "asr-service".equals(mapper.path("config").path("included.client.audience").asText())) {
                mappers.add(mapper);
            }
        }
        assertThat(mappers).as("asr-service audience mapper for %s", client.path("clientId").asText()).hasSize(1);
        assertThat(mappers.getFirst().path("config").path("access.token.claim").asText()).isEqualTo("true");
    }

    private static void assertBoolean(JsonNode client, String field, boolean expected) {
        var value = client.path(field);
        assertThat(value.isBoolean() && value.asBoolean() == expected)
                .as("%s.%s explicitly %s", client.path("clientId").asText(), field, expected).isTrue();
    }

    private static JsonNode client(JsonNode realm, String clientId) {
        var client = named(realm.path("clients"), "clientId", clientId);
        assertBoolean(client, "enabled", true);
        return client;
    }

    private static JsonNode named(JsonNode nodes, String field, String name) {
        var matches = new ArrayList<JsonNode>();
        for (var node : nodes) {
            if (name.equals(node.path(field).asText())) {
                matches.add(node);
            }
        }
        assertThat(matches).as("one %s named %s", field, name).hasSize(1);
        return matches.getFirst();
    }

    private static List<String> names(JsonNode nodes, String field) {
        var names = new ArrayList<String>();
        for (var node : nodes) {
            if (node.has(field)) {
                names.add(node.path(field).asText());
            }
        }
        return names;
    }

    private static List<String> texts(JsonNode nodes) {
        var texts = new ArrayList<String>();
        nodes.forEach(node -> texts.add(node.asText()));
        return texts;
    }

    private static ObjectNode read(String name) throws IOException {
        return (ObjectNode) YAML.readTree(Files.readString(REALMS.resolve(name + ".yaml")));
    }
}
