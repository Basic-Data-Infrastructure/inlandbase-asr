package org.bdinetwork.asr.participant.internal.keycloak;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

import org.bdinetwork.asr.testsupport.AccRealms;
import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;

import static org.assertj.core.api.Assertions.assertThat;

/// Verifies that the dev Keycloak realm (`asr-service/src/dev-services/keycloak/asr-participant-realm.json`) and the
/// deployed preview Keycloak realm (`infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json`) remain
/// strictly in sync.
///
/// The preview realm is a hand-maintained copy deployed into the preview cluster. Without automated synchronization
/// enforcement, persona users and seeded organizations added to dev drift from preview, leaving personae unable to log
/// in on preview environments.
///
/// This test verifies:
/// 1. All users and their credentials, roles, and enabled statuses are identical between dev and preview.
/// 2. All 18 test set personae exist in both realms with `password == username`.
/// 3. Negative personae (`sven`, `dora`, `udo`) are configured as applicant accounts with the `requestor` role and
///    non-colliding email domains.
/// 4. All organizations and their members, domains, and groups are identical between dev and preview.
/// 5. Realm differences between dev and preview are restricted strictly to documented environment-specific divergences
///    (SMTP server configuration, broker URLs, frontend redirect URIs, external secrets, and the claims-mapper's
///    call-back endpoint to the ASR API).
/// 6. Each environment copy (`infrastructure/azure-cluster/envs/<env>/keycloak/realms/`, the asr-participant and
///    asr-admin realms) is preview's realm with only that environment's hosts and in-cluster namespaces in place of
///    preview's, so every check above holds for it too — except acc's, which leaves out the demo data, adds the CTN
///    members and brokers the real eHerkenning ([AccRealms]).
/// 7. No deployed copy (preview, dev, tst, acc) holds a `system-...` client with a literal secret, and preview's two
///    demo system clients take their secrets from vaulted placeholders. acc has no such clients; the CTN-members check
///    guards its content instead.
@SuppressWarnings("NullAway")
@EnabledIf("org.bdinetwork.asr.testsupport.DeploymentTree#present")
class DevPreviewRealmSyncTest {

    private static final Path DEV_REALM_PATH = ModuleFiles.at("src/dev-services/keycloak/asr-participant-realm.json");
    private static final Path PREVIEW_REALM_PATH = ModuleFiles
            .at("../infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json");

    /// The realms that name a host or namespace, and so have one copy per environment. eherkenning-sim names neither
    /// and is shared.
    private static final List<String> ENVIRONMENT_REALM_FILES = List.of("asr-participant-realm.json",
            "asr-admin-realm.json");

    /// Preview's coordinates as they appear in its realms, and the form each takes in environment `%s`.
    private static final Map<String, String> PREVIEW_TO_ENV_COORDINATES = Map.of(
            "asr.preview.inlandbase.com", "asr.%s.preview.inlandbase.com",
            "asr-admin.preview.inlandbase.com", "asr-admin.%s.preview.inlandbase.com",
            "id.preview.inlandbase.com", "id.%s.preview.inlandbase.com",
            "ctn-asr-api.asr.svc", "ctn-asr-api.asr-%s.svc",
            "mailpit.mailpit.svc", "mailpit.mailpit-%s.svc");

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static final Set<String> TEST_SET_PERSONAE = Set.of(
            "arda", "mira", "tonnie", "famke", "frits", "gerrit", "gijs",
            "gerda", "ingrid", "daan", "bavo", "eve", "dieter", "hans", "sven", "dora", "udo");

    @Test
    @DisplayName("both dev and preview realm files exist and are readable")
    void realmFiles_exist() {
        assertThat(DEV_REALM_PATH).as("dev realm file").exists().isRegularFile();
        assertThat(PREVIEW_REALM_PATH).as("preview realm file").exists().isRegularFile();
    }

    @Test
    @DisplayName("every user in dev realm exists in preview realm with identical configuration")
    void users_areSynchronized() {
        JsonNode devRealm = readJson(DEV_REALM_PATH);
        JsonNode previewRealm = readJson(PREVIEW_REALM_PATH);

        JsonNode devUsers = devRealm.get("users");
        JsonNode previewUsers = previewRealm.get("users");

        assertThat(devUsers).as("dev users list").isNotNull();
        assertThat(previewUsers).as("preview users list").isNotNull();

        assertThat(previewUsers.size())
                .as("preview realm must have the exact same number of users as dev realm")
                .isEqualTo(devUsers.size());

        Map<String, JsonNode> devUserMap = toMapByField(devUsers, "username");
        Map<String, JsonNode> previewUserMap = toMapByField(previewUsers, "username");

        assertThat(previewUserMap.keySet())
                .as("preview realm users set must match dev realm users set")
                .containsExactlyInAnyOrderElementsOf(devUserMap.keySet());

        for (String username : devUserMap.keySet()) {
            JsonNode devUser = devUserMap.get(username);
            JsonNode previewUser = previewUserMap.get(username);

            assertThat(previewUser.get("id"))
                    .as("user id for '%s'", username)
                    .isEqualTo(devUser.get("id"));
            assertThat(previewUser.get("email"))
                    .as("user email for '%s'", username)
                    .isEqualTo(devUser.get("email"));
            assertThat(previewUser.get("enabled"))
                    .as("user enabled for '%s'", username)
                    .isEqualTo(devUser.get("enabled"));
            assertThat(previewUser.get("realmRoles"))
                    .as("user realmRoles for '%s'", username)
                    .isEqualTo(devUser.get("realmRoles"));
            assertThat(previewUser.get("credentials"))
                    .as("user credentials for '%s'", username)
                    .isEqualTo(devUser.get("credentials"));
        }
    }

    @Test
    @DisplayName("all test set personae exist in dev and preview with password == username")
    void personae_haveMatchingCredentials() {
        JsonNode devRealm = readJson(DEV_REALM_PATH);
        JsonNode previewRealm = readJson(PREVIEW_REALM_PATH);

        Map<String, JsonNode> devUsers = toMapByField(devRealm.get("users"), "username");
        Map<String, JsonNode> previewUsers = toMapByField(previewRealm.get("users"), "username");

        for (String persona : TEST_SET_PERSONAE) {
            assertThat(devUsers).as("dev realm must contain persona '%s'", persona).containsKey(persona);
            assertThat(previewUsers).as("preview realm must contain persona '%s'", persona).containsKey(persona);

            JsonNode user = devUsers.get(persona);
            assertThat(user.get("enabled").asBoolean())
                    .as("persona '%s' must be enabled", persona)
                    .isTrue();

            JsonNode credentials = user.get("credentials");
            assertThat(credentials).as("credentials for persona '%s'", persona).isNotEmpty();

            // Credentials either have explicit plaintext value matching the username (which Keycloak hashes on import),
            // or have an argon2 hash established for arda.
            if ("arda".equals(persona)) {
                JsonNode secretData = credentials.get(0).get("secretData");
                assertThat(secretData)
                        .as("persona '%s' carries established argon2 credential data", persona)
                        .isNotNull();
            } else {
                JsonNode value = credentials.get(0).get("value");
                assertThat(value)
                        .as("persona '%s' must have password equal to username", persona)
                        .isNotNull();
                assertThat(value.asText()).isEqualTo(persona);
            }
        }
    }

    @Test
    @DisplayName("negative personae (sven, dora, udo) have requestor role and non-colliding emails")
    void negativePersonae_areApplicantRequestors() {
        JsonNode devRealm = readJson(DEV_REALM_PATH);
        JsonNode previewRealm = readJson(PREVIEW_REALM_PATH);

        List<JsonNode> realms = List.of(devRealm, previewRealm);
        for (JsonNode realm : realms) {
            Map<String, JsonNode> users = toMapByField(realm.get("users"), "username");

            for (String negativePersona : List.of("sven", "dora", "udo")) {
                JsonNode user = users.get(negativePersona);
                assertThat(user).as("user '%s' must exist", negativePersona).isNotNull();

                List<String> realmRoles = new ArrayList<>();
                user.get("realmRoles").forEach(r -> realmRoles.add(r.asText()));
                assertThat(realmRoles)
                        .as("negative persona '%s' must carry the 'requestor' role", negativePersona)
                        .contains("requestor");
            }

            assertThat(users.get("sven").get("email").asText()).isEqualTo("sven@inlandbase.com");
            assertThat(users.get("dora").get("email").asText()).isEqualTo("dora@inlandbase.com");
            assertThat(users.get("udo").get("email").asText()).isEqualTo("udo@inlandbase.com");
        }
    }

    @Test
    @DisplayName("all participant personae carry the requestor role in both dev and preview realms")
    void participantPersonae_carryRequestorRole() {
        JsonNode devRealm = readJson(DEV_REALM_PATH);
        JsonNode previewRealm = readJson(PREVIEW_REALM_PATH);

        List<JsonNode> realms = List.of(devRealm, previewRealm);
        Set<String> participantPersonae = Set.of(
                "arda", "tonnie", "famke", "frits", "gerrit", "gijs",
                "gerda", "ingrid", "daan", "bavo", "eve", "dieter", "hans");

        for (JsonNode realm : realms) {
            Map<String, JsonNode> users = toMapByField(realm.get("users"), "username");

            for (String persona : participantPersonae) {
                JsonNode user = users.get(persona);
                assertThat(user).as("user '%s' must exist", persona).isNotNull();

                List<String> realmRoles = new ArrayList<>();
                user.get("realmRoles").forEach(r -> realmRoles.add(r.asText()));
                assertThat(realmRoles)
                        .as("participant persona '%s' must carry the 'requestor' role", persona)
                        .contains("requestor");
            }
        }
    }

    @Test
    @DisplayName("every organization in dev realm exists in preview realm with identical members and domains")
    void organizations_areSynchronized() {
        JsonNode devRealm = readJson(DEV_REALM_PATH);
        JsonNode previewRealm = readJson(PREVIEW_REALM_PATH);

        JsonNode devOrgs = devRealm.get("organizations");
        JsonNode previewOrgs = previewRealm.get("organizations");

        assertThat(devOrgs).as("dev organizations list").isNotNull();
        assertThat(previewOrgs).as("preview organizations list").isNotNull();

        assertThat(previewOrgs.size())
                .as("preview realm must have the exact same number of organizations as dev realm")
                .isEqualTo(devOrgs.size());

        Map<String, JsonNode> devOrgMap = toMapByField(devOrgs, "alias");
        Map<String, JsonNode> previewOrgMap = toMapByField(previewOrgs, "alias");

        assertThat(previewOrgMap.keySet())
                .as("preview realm organizations must match dev realm organizations")
                .containsExactlyInAnyOrderElementsOf(devOrgMap.keySet());

        for (String alias : devOrgMap.keySet()) {
            JsonNode devOrg = devOrgMap.get(alias);
            JsonNode previewOrg = previewOrgMap.get(alias);

            assertThat(previewOrg.get("id"))
                    .as("organization id for '%s'", alias)
                    .isEqualTo(devOrg.get("id"));
            assertThat(previewOrg.get("name"))
                    .as("organization name for '%s'", alias)
                    .isEqualTo(devOrg.get("name"));
            assertThat(devOrg.get("name").asText())
                    .as("organization name for '%s' must be a human-readable legal name, not raw participant UUID",
                            alias)
                    .doesNotStartWith("participant-");
            assertThat(previewOrg.get("domains"))
                    .as("organization domains for '%s'", alias)
                    .isEqualTo(devOrg.get("domains"));
            assertThat(previewOrg.get("members"))
                    .as("organization members for '%s'", alias)
                    .isEqualTo(devOrg.get("members"));
            assertThat(previewOrg.get("groups"))
                    .as("organization groups for '%s'", alias)
                    .isEqualTo(devOrg.get("groups"));
        }
    }

    @Test
    @DisplayName("session/token lifespans are synchronized and internally consistent (COMP-1128)")
    void sessionLifespanSettings_areSynchronizedAndInternallyConsistent() {
        JsonNode devRealm = readJson(DEV_REALM_PATH);
        JsonNode previewRealm = readJson(PREVIEW_REALM_PATH);

        List<String> lifespanFields = List.of(
                "accessTokenLifespan", "ssoSessionIdleTimeout", "ssoSessionMaxLifespan",
                "revokeRefreshToken", "refreshTokenMaxReuse");

        for (String field : lifespanFields) {
            assertThat(previewRealm.get(field))
                    .as("realm field '%s' must match between dev and preview", field)
                    .isEqualTo(devRealm.get(field));
        }

        // COMP-1128: ssoSessionMaxLifespan is the SSO session's absolute cap from login time. If it does not
        // exceed accessTokenLifespan, the very first refresh-token grant fails against an already-capped session
        // regardless of user activity; if it does not exceed ssoSessionIdleTimeout, idle-based renewal can never
        // matter because the absolute cap always fires first.
        for (JsonNode realm : List.of(devRealm, previewRealm)) {
            long ssoSessionMaxLifespan = realm.get("ssoSessionMaxLifespan").asLong();
            assertThat(ssoSessionMaxLifespan)
                    .as("ssoSessionMaxLifespan must exceed accessTokenLifespan so at least one refresh can succeed")
                    .isGreaterThan(realm.get("accessTokenLifespan").asLong());
            assertThat(ssoSessionMaxLifespan)
                    .as("ssoSessionMaxLifespan must exceed ssoSessionIdleTimeout for idle-based renewal to matter")
                    .isGreaterThan(realm.get("ssoSessionIdleTimeout").asLong());
        }
    }

    @Test
    @DisplayName("realm divergences between dev and preview are restricted strictly to documented overrides")
    void divergences_areDocumentedAndRestricted() {
        JsonNode devRealm = readJson(DEV_REALM_PATH);
        JsonNode previewRealm = readJson(PREVIEW_REALM_PATH);

        // 1. smtpServer: preview uses mailpit with secret expressions
        JsonNode previewSmtp = previewRealm.get("smtpServer");
        assertThat(previewSmtp.get("host").asText()).isEqualTo("mailpit.mailpit.svc");
        assertThat(previewSmtp.get("user").asText()).isEqualTo("${MAILPIT_SMTP_USER}");
        assertThat(previewSmtp.get("password").asText()).isEqualTo("${MAILPIT_SMTP_PASSWORD}");

        // 2. identityProviders: eherkenning-sim uses split-horizon broker URLs
        JsonNode devIdp = devRealm.get("identityProviders").get(0);
        JsonNode previewIdp = previewRealm.get("identityProviders").get(0);
        assertThat(devIdp.get("alias").asText()).isEqualTo("eherkenning-sim");
        assertThat(previewIdp.get("alias").asText()).isEqualTo("eherkenning-sim");

        JsonNode devConfig = devIdp.get("config");
        JsonNode previewConfig = previewIdp.get("config");
        assertThat(previewConfig.get("authorizationUrl").asText())
                .isEqualTo("https://id.preview.inlandbase.com/realms/eherkenning-sim/protocol/openid-connect/auth");
        assertThat(previewConfig.get("issuer").asText())
                .isEqualTo("https://id.preview.inlandbase.com/realms/eherkenning-sim");
        // Back-channel URLs must stay internal (:8080) in both
        assertThat(previewConfig.get("tokenUrl").asText()).isEqualTo(devConfig.get("tokenUrl").asText());
        assertThat(previewConfig.get("userInfoUrl").asText()).isEqualTo(devConfig.get("userInfoUrl").asText());
        assertThat(previewConfig.get("jwksUrl").asText()).isEqualTo(devConfig.get("jwksUrl").asText());

        // 3. clients: secrets from ESO and preview redirect URIs
        Map<String, JsonNode> devClients = toMapByField(devRealm.get("clients"), "clientId");
        Map<String, JsonNode> previewClients = toMapByField(previewRealm.get("clients"), "clientId");

        assertThat(previewClients.keySet()).containsExactlyInAnyOrderElementsOf(devClients.keySet());

        JsonNode frontendPreview = previewClients.get("asr-frontend");
        List<String> redirectUris = new ArrayList<>();
        frontendPreview.get("redirectUris").forEach(uri -> redirectUris.add(uri.asText()));
        assertThat(redirectUris).contains("https://asr.preview.inlandbase.com/*");
        assertThat(frontendPreview.get("secret").asText()).isEqualTo("${ASR_FRONTEND_CLIENT_SECRET}");

        JsonNode adminPreview = previewClients.get("asr-service-admin");
        assertThat(adminPreview.get("secret").asText()).isEqualTo("${ASR_SERVICE_ADMIN_CLIENT_SECRET}");

        JsonNode appPreview = previewClients.get("quarkus-app");
        assertThat(appPreview.get("secret").asText()).isEqualTo("${QUARKUS_APP_CLIENT_SECRET}");

        JsonNode mapperPreview = previewClients.get("external-claims-mapper");
        assertThat(mapperPreview.get("secret").asText()).isEqualTo("${EXTERNAL_CLAIMS_MAPPER_CLIENT_SECRET}");

        // 4. clientScopes: identical apart from one documented divergence — the legal_identifiers scope's
        //    external-claims-mapper calls the ASR API back, which dev reaches over the docker bridge and preview
        //    reaches as an in-cluster service. Both endpoints are pinned below, so neither side can drift silently;
        //    every other byte of every scope must still match exactly.
        JsonNode devScopes = devRealm.get("clientScopes");
        JsonNode previewScopes = previewRealm.get("clientScopes");

        assertThat(claimsMapperEndpoint(devScopes))
                .as("dev claims-mapper endpoint")
                .isEqualTo("http://host.docker.internal:8181/v1/participantinfo");
        assertThat(claimsMapperEndpoint(previewScopes))
                .as("preview claims-mapper endpoint")
                .isEqualTo("http://ctn-asr-api.asr.svc:80/v1/participantinfo");

        JsonNode normalisedPreviewScopes = previewScopes.deepCopy();
        claimsMapperConfig(normalisedPreviewScopes).put("remoteEndpoint", claimsMapperEndpoint(devScopes));
        assertThat(normalisedPreviewScopes)
                .as("client scopes must be identical apart from the claims-mapper endpoint")
                .isEqualTo(devScopes);
    }

    static Stream<String> deployedParticipantRealmPaths() {
        return Stream.of(
                "../infrastructure/azure-cluster/keycloak/realms/asr-participant-realm.json",
                "../infrastructure/azure-cluster/envs/dev/keycloak/realms/asr-participant-realm.json",
                "../infrastructure/azure-cluster/envs/tst/keycloak/realms/asr-participant-realm.json",
                "../infrastructure/azure-cluster/envs/acc/keycloak/realms/asr-participant-realm.json");
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("deployedParticipantRealmPaths")
    @DisplayName("no deployed realm copy carries a system client with a literal secret")
    void deployedRealms_systemClientsCarryVaultedPlaceholders(String realmPath) {
        JsonNode realm = readJson(ModuleFiles.at(realmPath));

        assertThat(toMapByField(realm.get("clients"), "clientId").entrySet())
                .as("system-... clients' secrets in %s", realmPath)
                .filteredOn(client -> client.getKey().startsWith("system-"))
                .allSatisfy(client -> assertThat(client.getValue().path("secret").asText())
                        .as("secret of %s", client.getKey())
                        .matches("\\$\\{[A-Z0-9_]+\\}"));
    }

    @Test
    @DisplayName("preview's two demo system clients are present and take their secrets from the vaulted placeholders")
    void previewDemoSystemClients_takeVaultedSecrets() {
        Map<String, JsonNode> previewClients = toMapByField(readJson(PREVIEW_REALM_PATH).get("clients"), "clientId");

        assertThat(previewClients.get("system-00000000-0000-4000-8000-000000000e01").get("secret").asText())
                .isEqualTo("${DEMO_SYSTEM_E01_CLIENT_SECRET}");
        assertThat(previewClients.get("system-00000000-0000-4000-8000-000000000e02").get("secret").asText())
                .isEqualTo("${DEMO_SYSTEM_E02_CLIENT_SECRET}");
    }

    static Stream<Arguments> environmentRealmCopies() {
        return Stream.of("dev", "tst", "acc")
                .flatMap(environment -> ENVIRONMENT_REALM_FILES.stream()
                        .map(realmFile -> Arguments.of(environment, realmFile)));
    }

    @ParameterizedTest(name = "{0} {1}")
    @MethodSource("environmentRealmCopies")
    @DisplayName("each environment realm copy is the preview realm with only its own coordinates substituted")
    void environmentRealmCopy_isPreviewWithItsOwnCoordinates(String environment, String realmFile) {
        Path previewPath = ModuleFiles.at("../infrastructure/azure-cluster/keycloak/realms/" + realmFile);
        Path copyPath = ModuleFiles.at(
                "../infrastructure/azure-cluster/envs/" + environment + "/keycloak/realms/" + realmFile);
        String copy = readString(copyPath);

        for (String previewCoordinate : PREVIEW_TO_ENV_COORDINATES.keySet()) {
            assertThat(copy)
                    .as("%s realm must not reference preview's %s", environment, previewCoordinate)
                    .doesNotContain(previewCoordinate);
        }

        String copyInPreviewCoordinates = copy;
        for (Map.Entry<String, String> coordinate : PREVIEW_TO_ENV_COORDINATES.entrySet()) {
            copyInPreviewCoordinates = copyInPreviewCoordinates.replace(
                    coordinate.getValue().formatted(environment), coordinate.getKey());
        }
        JsonNode preview = readJson(previewPath);
        JsonNode expected = "acc".equals(environment) ? AccRealms.fromPreview(realmFile, preview) : preview;
        assertThat(readJsonText(copyInPreviewCoordinates, copyPath))
                .as("%s %s must equal preview's apart from its own hosts and namespaces", environment, realmFile)
                .isEqualTo(expected);
    }

    @Test
    @DisplayName("acc's participant realm holds only service accounts and the CTN members, none of whom can sign in")
    void accParticipantRealm_holdsOnlyServiceAccountsAndTheCtnMembers() {
        JsonNode acc = readJson(
                ModuleFiles.at("../infrastructure/azure-cluster/envs/acc/keycloak/realms/asr-participant-realm.json"));
        JsonNode ctnMembers = AccRealms.ctnMembers();
        Set<String> ctnUsernames = toMapByField(ctnMembers.get("users"), "username").keySet();

        assertThat(toMapByField(acc.get("users"), "username").values())
                .as("acc users")
                .isNotEmpty()
                .allMatch(user -> user.has("serviceAccountClientId")
                        || ctnUsernames.contains(user.get("username").asText()));
        assertThat(ctnMembers.get("users"))
                .as("CTN members' credentials")
                .allMatch(user -> user.path("credentials").isEmpty());
        assertThat(acc.get("organizations")).as("acc organizations").isEqualTo(ctnMembers.get("organizations"));
        assertThat(toMapByField(acc.get("clients"), "clientId").keySet())
                .as("acc clients")
                .noneMatch(clientId -> clientId.startsWith("system-"));
    }

    @Test
    @DisplayName("acc's participant realm brokers only the real eHerkenning, with client secrets from Key Vault")
    void accParticipantRealm_brokersOnlyTheRealEherkenning() {
        JsonNode providers = readJson(AccRealms.PARTICIPANT_REALM).get("identityProviders");

        assertThat(providers.findValuesAsText("alias"))
                .as("acc identity providers")
                .containsExactlyInAnyOrderElementsOf(AccRealms.EHERKENNING_BROKERS);
        assertThat(providers)
                .as("a simulated eHerkenning login must not confirm a real member's KvK number")
                .allSatisfy(provider -> assertThat(provider.get("config").get("issuer").asText())
                        .as("issuer of %s", provider.get("alias").asText())
                        .isEqualTo(AccRealms.REAL_EHERKENNING_ISSUER));
        assertThat(providers)
                .as("a committed client secret would be readable by every repository reader")
                .allSatisfy(provider -> assertThat(provider.get("config").get("clientSecret").asText())
                        .as("client secret of %s", provider.get("alias").asText())
                        .matches("\\$\\{[A-Z0-9_]+\\}"));
    }

    @ParameterizedTest
    @ValueSource(strings = { "asr-participant-realm.json", "asr-admin-realm.json" })
    @DisplayName("acc's realms pin no keys, so a fresh import generates its own")
    void accRealm_pinsNoKeys(String realmFile) {
        JsonNode acc = readJson(
                ModuleFiles.at("../infrastructure/azure-cluster/envs/acc/keycloak/realms/" + realmFile));

        assertThat(acc.path("components").has(AccRealms.KEY_PROVIDERS))
                .as("acc must not commit key material that every repository reader can sign acc tokens with")
                .isFalse();
        assertThat(AccRealms.LEGACY_KEY_FIELDS)
                .as("Keycloak imports these top-level fields as a key provider too")
                .noneMatch(acc::has);
    }

    /// The `external-claims-mapper` config inside the `legal_identifiers` client scope: the single node whose
    /// `remoteEndpoint` legitimately differs between dev and preview.
    ///
    /// @throws AssertionError when the scope or its mapper is absent, so a rename fails loudly instead of silently
    ///                        skipping the comparison
    private static ObjectNode claimsMapperConfig(JsonNode clientScopes) {
        for (JsonNode scope : clientScopes) {
            if (!"legal_identifiers".equals(scope.path("name").asText())) {
                continue;
            }
            for (JsonNode mapper : scope.path("protocolMappers")) {
                if ("external-claims-mapper".equals(mapper.path("name").asText())) {
                    return (ObjectNode) mapper.get("config");
                }
            }
        }
        throw new AssertionError("legal_identifiers scope with an external-claims-mapper not found");
    }

    private static String claimsMapperEndpoint(JsonNode clientScopes) {
        return claimsMapperConfig(clientScopes).get("remoteEndpoint").asText();
    }

    private static JsonNode readJson(Path path) {
        return readJsonText(readString(path), path);
    }

    private static JsonNode readJsonText(String json, Path source) {
        try {
            return MAPPER.readTree(json);
        } catch (IOException e) {
            throw new UncheckedIOException("Unable to parse JSON from " + source.toAbsolutePath(), e);
        }
    }

    private static String readString(Path path) {
        try {
            return Files.readString(path);
        } catch (IOException e) {
            throw new UncheckedIOException("Unable to read " + path.toAbsolutePath(), e);
        }
    }

    private static Map<String, JsonNode> toMapByField(JsonNode arrayNode, String keyField) {
        Map<String, JsonNode> map = new java.util.LinkedHashMap<>();
        if (arrayNode != null && arrayNode.isArray()) {
            for (JsonNode item : arrayNode) {
                if (item.has(keyField)) {
                    map.put(item.get(keyField).asText(), item);
                }
            }
        }
        return map;
    }
}
