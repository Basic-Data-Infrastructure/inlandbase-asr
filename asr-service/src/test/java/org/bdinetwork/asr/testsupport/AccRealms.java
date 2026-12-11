package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.function.Predicate;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;

/// The difference between preview's realm imports and acc's copies of them (TDR-INLANDBASE-0023): acc carries no demo
/// data, so its participant realm has no personae, seeded organizations or demo systems, only the real CTN members of
/// [#CTN_MEMBERS] and brokers the real eHerkenning ([#REAL_EHERKENNING_ISSUER]) in place of preview's simulator, with
/// that broker's own claim names ([#EHERKENNING_SESSION_NOTES]), its admin realm's one administrator signs in with a
/// password from Key Vault, and neither realm pins keys.
///
/// @apiNote The environment-copy tests derive acc's expected realm from preview's through this class, so any other
///          divergence still fails them.
public final class AccRealms {

    /// The one person acc's admin realm keeps.
    public static final String ADMINISTRATOR = "anneke";

    /// What Keycloak substitutes the administrator's password into on a fresh import.
    public static final String ADMINISTRATOR_PASSWORD = "${ASR_ADMIN_ANNEKE_PASSWORD}";

    /// Demo systems are seeded as clients named after their system id; a registered system's client is created at
    /// runtime, never imported.
    private static final String DEMO_SYSTEM_CLIENT_PREFIX = "system-";

    /// The issuer of the real eHerkenning that every identity provider of acc's participant realm brokers. A simulated
    /// login must not confirm a KvK number for a real CTN member, so none brokers preview's simulator.
    public static final String REAL_EHERKENNING_ISSUER = "https://auth.kcsignicat.first8.nl/auth/open";

    /// The alias acc's participant realm brokers the real eHerkenning under. It keeps preview's alias
    /// `eherkenning-sim`, which the participant portal's step-up links by, so the portal links to the same alias in
    /// every environment.
    public static final List<String> EHERKENNING_BROKERS = List.of("eherkenning-sim");

    /// The session note each eHerkenning claim mapper of `asr-frontend` reads in acc, by mapper name. The real broker
    /// names its claims differently from preview's simulator, so acc's identity-provider mappers store them under these
    /// keys; the representation note is hard-coded and keeps preview's key.
    public static final Map<String, String> EHERKENNING_SESSION_NOTES = Map.of(
            "eherkenning-kvk-from-session-note", "chamber_of_commerce",
            "eherkenning-acting-subject-from-session-note", "eherkenning_pseudo",
            "eherkenning-loa-from-session-note", "acr");

    /// The eHerkenning claim mappers of `asr-frontend`, whose `_comment` acc words for the real broker's claims.
    private static final List<String> EHERKENNING_CLAIM_MAPPERS = List.of("eherkenning-kvk-from-session-note",
            "eherkenning-acting-subject-from-session-note", "eherkenning-loa-from-session-note",
            "eherkenning-represents-from-session-note");

    /// The client the participant portal's eHerkenning step-up runs on.
    private static final String STEP_UP_CLIENT = "asr-frontend";

    /// acc's participant realm, whose identity providers and their mappers are its own rather than preview's.
    public static final Path PARTICIPANT_REALM = ModuleFiles
            .at("../infrastructure/azure-cluster/envs/acc/keycloak/realms/asr-participant-realm.json");

    /// The realm component type holding the realm's signing and encryption keys, which acc must not pin: preview's keys
    /// are committed, so pinned keys would let anyone who reads the repository sign acc tokens.
    public static final String KEY_PROVIDERS = "org.keycloak.keys.KeyProvider";

    /// The top-level realm fields Keycloak still imports as a key provider of their own.
    public static final List<String> LEGACY_KEY_FIELDS = List.of("privateKey", "publicKey", "certificate",
            "codeSecret");

    /// The users and organizations of acc's CTN members seed, which acc's participant realm carries in place of
    /// preview's personae and organizations.
    public static final Path CTN_MEMBERS = ModuleFiles
            .at("../infrastructure/azure-cluster/envs/acc/keycloak/ctn-members.json");

    private AccRealms() {
    }

    /// Returns preview's realm file `realmFile` as acc's copy carries it.
    ///
    /// @param realmFile    `asr-participant-realm.json` or `asr-admin-realm.json`
    /// @param previewRealm preview's import of that realm; not modified
    public static JsonNode fromPreview(String realmFile, JsonNode previewRealm) {
        return switch (realmFile) {
        case "asr-participant-realm.json" -> participantRealm(previewRealm);
        case "asr-admin-realm.json" -> adminRealm(previewRealm);
        default -> throw new IllegalArgumentException("No acc copy of " + realmFile);
        };
    }

    private static ObjectNode participantRealm(JsonNode previewRealm) {
        ObjectNode realm = previewRealm.deepCopy();
        realm.set("clients", filtered(realm.get("clients"),
                client -> !client.path("clientId").asText().startsWith(DEMO_SYSTEM_CLIENT_PREFIX)));
        JsonNode ctnMembers = ctnMembers();
        realm.set("users", filtered(realm.get("users"), AccRealms::isNonDemoServiceAccount).addAll(
                (ArrayNode) ctnMembers.get("users")));
        realm.set("organizations", ctnMembers.get("organizations").deepCopy());
        JsonNode accRealm = read(PARTICIPANT_REALM);
        realm.set("identityProviders", accRealm.get("identityProviders").deepCopy());
        realm.set("identityProviderMappers", accRealm.get("identityProviderMappers").deepCopy());
        readEherkenningSessionNotesOfTheRealBroker(realm, accRealm);
        return withoutPinnedKeys(realm);
    }

    private static void readEherkenningSessionNotesOfTheRealBroker(ObjectNode realm, JsonNode accRealm) {
        JsonNode accMappers = stepUpClient(accRealm).path("protocolMappers");
        for (var mapper : stepUpClient(realm).path("protocolMappers")) {
            String name = mapper.path("name").asText();
            var config = (ObjectNode) mapper.get("config");
            if (EHERKENNING_SESSION_NOTES.containsKey(name)) {
                config.put("user.session.note", EHERKENNING_SESSION_NOTES.get(name));
            }
            if (EHERKENNING_CLAIM_MAPPERS.contains(name)) {
                config.set("_comment", accCommentOf(accMappers, name));
            }
        }
    }

    private static JsonNode stepUpClient(JsonNode realm) {
        for (var client : realm.get("clients")) {
            if (STEP_UP_CLIENT.equals(client.path("clientId").asText())) {
                return client;
            }
        }
        throw new IllegalStateException("No " + STEP_UP_CLIENT + " client in the realm");
    }

    private static JsonNode accCommentOf(JsonNode accMappers, String name) {
        for (var mapper : accMappers) {
            if (name.equals(mapper.path("name").asText())) {
                return mapper.path("config").path("_comment").deepCopy();
            }
        }
        throw new IllegalStateException("acc's " + STEP_UP_CLIENT + " has no mapper " + name);
    }

    /// Returns [#CTN_MEMBERS] as read.
    public static JsonNode ctnMembers() {
        return read(CTN_MEMBERS);
    }

    private static JsonNode read(Path file) {
        try {
            return new ObjectMapper().readTree(file.toFile());
        } catch (IOException e) {
            throw new UncheckedIOException("Cannot read acc's " + file, e);
        }
    }

    private static boolean isNonDemoServiceAccount(JsonNode user) {
        return user.has("serviceAccountClientId")
                && !user.get("serviceAccountClientId").asText().startsWith(DEMO_SYSTEM_CLIENT_PREFIX);
    }

    private static ObjectNode adminRealm(JsonNode previewRealm) {
        ObjectNode realm = previewRealm.deepCopy();
        for (var user : realm.get("users")) {
            if (ADMINISTRATOR.equals(user.path("username").asText())) {
                var password = JsonNodeFactory.instance.objectNode()
                        .put("type", "password")
                        .put("value", ADMINISTRATOR_PASSWORD)
                        .put("temporary", false);
                ((ObjectNode) user).set("credentials", JsonNodeFactory.instance.arrayNode().add(password));
            }
        }
        return withoutPinnedKeys(realm);
    }

    /// Drops every key `realm` pins, so a fresh import generates keys of its own.
    private static ObjectNode withoutPinnedKeys(ObjectNode realm) {
        if (realm.get("components") instanceof ObjectNode components) {
            components.remove(KEY_PROVIDERS);
        }
        realm.remove(LEGACY_KEY_FIELDS);
        return realm;
    }

    private static ArrayNode filtered(JsonNode array, Predicate<JsonNode> keep) {
        List<JsonNode> kept = new ArrayList<>();
        array.forEach(node -> {
            if (keep.test(node)) {
                kept.add(node);
            }
        });
        return JsonNodeFactory.instance.arrayNode().addAll(kept);
    }
}
