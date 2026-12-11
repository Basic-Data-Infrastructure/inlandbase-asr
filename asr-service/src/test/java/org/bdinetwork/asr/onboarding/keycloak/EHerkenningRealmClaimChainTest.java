package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;

import org.bdinetwork.asr.testsupport.ModuleFiles;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import static java.util.stream.StreamSupport.stream;
import static org.assertj.core.api.Assertions.assertThat;

/// Fast (no-container) contract guard for the eHerkenning transient-claim chain wired into the dev-services realm
/// files, locking down the failure mode behind issue #49.
///
/// KC26's `oidc-user-session-note-idp-mapper` (class `ClaimToUserSessionNoteMapper`) is a claim MATCHER that writes a
/// session note KEYED BY THE CLAIM NAME — NOT a "copy claim X into note Y" mapper. The chain had been wired against the
/// legacy `claim` / `user.session.note` keys this mapper silently ignores, so no session note was ever set and the
/// issued token carried no `kvk`. The matching protocol mappers and [EHerkenningStepUpBrokerIT] all passed regardless,
/// because they only checked that mappers were present — never that the two layers agreed on the note key. This test
/// reads the realm JSON straight from `src/dev-services/keycloak/` in milliseconds (no Keycloak container, unlike the
/// IT) so that contract regresses loudly and early. It asserts:
///
/// 1. each step-1 IdP mapper uses the real `claims`-map contract, never the silently-ignored legacy `claim` /
///    `user.session.note` keys, and writes no user attribute (ADR-00003/00006);
/// 2. each step-2 protocol-mapper note key equals a step-1 note key (= the brokered claim name) — the two layers stay in
///    sync;
/// 3. no note key is the Keycloak-reserved `acr` (Keycloak stores its own computed LoA level under that session-note key
///    and would shadow the brokered value);
/// 4. the sim broker emits every claim the step-1 mappers read, sourced from per-acting-person user attributes
///    (attribute mappers, #62) rather than realm-global hardcoded claim values.
class EHerkenningRealmClaimChainTest {

    private static final Path KEYCLOAK_DIR = ModuleFiles.at("src/dev-services/keycloak");
    private static final String IDP_ALIAS = "eherkenning-sim";
    private static final String FRONTEND_CLIENT = "asr-frontend";
    private static final String SIM_BROKER_CLIENT = "eherkenning-broker-client";

    private static final String IDP_NOTE_MAPPER = "oidc-user-session-note-idp-mapper";
    private static final String TOKEN_NOTE_MAPPER = "oidc-usersessionmodel-note-mapper";
    private static final String ATTRIBUTE_CLAIM_MAPPER = "oidc-usermodel-attribute-mapper";

    /// The brokered eHerkenning claim names, which (per the matcher contract) are also the session-note keys shared by
    /// step 1 and step 2.
    private static final List<String> BROKERED_CLAIMS = List.of("urn:etoegang:1.9:EntityConcernedID:KvKnr",
            "urn:etoegang:core:ActingSubjectID", "urn:etoegang:core:assurance-class",
            "urn:etoegang:1.9:Representation");

    /// The output claim names the issued token carries (the asr-service contract).
    private static final List<String> ISSUED_CLAIMS = List.of("kvk", "acting_subject", "loa", "represents");

    private static final ObjectMapper JSON = new ObjectMapper();
    private static JsonNode appRealm;
    private static JsonNode simRealm;

    @BeforeAll
    static void loadRealms() throws IOException {
        appRealm = JSON.readTree(Files.readString(KEYCLOAK_DIR.resolve("asr-participant-realm.json")));
        simRealm = JSON.readTree(Files.readString(KEYCLOAK_DIR.resolve("eherkenning-sim-realm.json")));
    }

    @Test
    void step1_idpMappers_useTheClaimsMatcherContract_notTheIgnoredLegacyKeys() {
        var mappers = idpMappers();
        assertThat(mappers).as("one step-1 IdP mapper per brokered eHerkenning claim").hasSize(BROKERED_CLAIMS.size());

        for (var mapper : mappers) {
            var config = mapper.path("config");
            assertThat(mapper.path("identityProviderMapper").asText())
                    .as("brokered claim travels the transient session-note path").isEqualTo(IDP_NOTE_MAPPER);
            assertThat(config.has("claims"))
                    .as("uses the real KC26 'claims' matcher key (ClaimToUserSessionNoteMapper), #49").isTrue();
            assertThat(config.path("are.claim.values.regex").asText()).as("match-all so any claim value is copied")
                    .isEqualTo("true");
            assertThat(field(config, "claim")).as(
                    "the legacy singular 'claim' key is silently ignored by this mapper — must not be relied on (#49)")
                    .isNull();
            assertThat(field(config, "user.session.note"))
                    .as("step-1 does not set the note key directly; it is forced to the claim name (#49)").isNull();
            assertThat(field(config, "user.attribute"))
                    .as("no brokered claim is persisted as a Keycloak user attribute (ADR-00003/00006)").isNull();
        }

        assertThat(idpNoteKeys()).as("step-1 carries exactly the brokered eHerkenning claims as session notes")
                .containsExactlyInAnyOrderElementsOf(BROKERED_CLAIMS);
    }

    @Test
    void step2_tokenMapperNoteKeys_matchStep1NoteKeys() {
        assertThat(tokenNoteKeys())
                .as("every step-2 emit mapper reads a note key that step-1 actually writes "
                        + "(= the brokered claim name); the two layers must not drift (#49)")
                .containsExactlyInAnyOrderElementsOf(idpNoteKeys());
    }

    @Test
    void noNoteKeyIsTheKeycloakReservedAcr() {
        var keys = new ArrayList<String>();
        keys.addAll(idpNoteKeys());
        keys.addAll(tokenNoteKeys());
        assertThat(keys).as("'acr' is reserved by Keycloak (its own LoA level shadows the brokered value), "
                + "so the LoA must travel under a dedicated claim name (#49)").doesNotContain("acr");
    }

    @Test
    void step2_emitsTheIssuedTokenClaimNames() {
        var emitted = tokenNoteMappers().stream().map(m -> m.path("config").path("claim.name").asText()).toList();
        assertThat(emitted).as("the interactive-login client emits each brokered fact under its asr-service claim name")
                .containsExactlyInAnyOrderElementsOf(ISSUED_CLAIMS);
    }

    @Test
    void simBroker_emitsEveryClaimStep1Reads() {
        var emittedClaims = clientProtocolMappers(simRealm, SIM_BROKER_CLIENT).stream()
                .filter(m -> ATTRIBUTE_CLAIM_MAPPER.equals(m.path("protocolMapper").asText()))
                .map(m -> m.path("config").path("claim.name").asText()).toList();
        assertThat(emittedClaims).as("the sim broker emits every claim the step-1 IdP mappers read, "
                + "sourced from per-acting-person user attributes (#62)").containsAll(BROKERED_CLAIMS);
    }

    @Test
    void simBroker_declaresExpectedDemoUsersWithEHerkenningAttributes() {
        var users = stream(simRealm.path("users").spliterator(), false).toList();
        var userMap = users.stream().collect(java.util.stream.Collectors.toMap(
                u -> u.path("username").asText(),
                u -> u));

        assertThat(userMap).containsKeys("arda", "stathex@inlandbase.com", "sim-eherkenning");

        var arda = userMap.get("arda");
        assertThat(arda.path("attributes").path("kvk").get(0).asText()).isEqualTo("90012345");
        assertThat(arda.path("attributes").path("acting_subject").get(0).asText()).isEqualTo("as-pseudo-arda");
        assertThat(arda.path("attributes").path("loa").get(0).asText())
                .isEqualTo("substantial");
        assertThat(arda.path("attributes").path("represents").get(0).asText()).isEqualTo("true");

        var stathex = userMap.get("stathex@inlandbase.com");
        assertThat(stathex.path("email").asText()).isEqualTo("stathex@inlandbase.com");
        assertThat(stathex.path("attributes").path("kvk").get(0).asText()).isEqualTo("55505201");
        assertThat(stathex.path("attributes").path("acting_subject").get(0).asText()).isEqualTo("as-pseudo-stathex");
        assertThat(stathex.path("attributes").path("loa").get(0).asText())
                .isEqualTo("substantial");
        assertThat(stathex.path("attributes").path("represents").get(0).asText()).isEqualTo("true");
    }

    // --- helpers ---

    /// Step-1 IdP mappers bound to the eherkenning-sim broker.
    private static List<JsonNode> idpMappers() {
        return stream(appRealm.path("identityProviderMappers").spliterator(), false)
                .filter(m -> IDP_ALIAS.equals(m.path("identityProviderAlias").asText())).toList();
    }

    /// The note keys step 1 writes: per the matcher contract the key is the claim name, i.e. the `key` of each
    /// `claims`-map entry.
    private static List<String> idpNoteKeys() {
        var keys = new ArrayList<String>();
        for (var mapper : idpMappers()) {
            for (var entry : parseClaimsMap(mapper.path("config").path("claims").asText())) {
                keys.add(entry.path("key").asText());
            }
        }
        return keys;
    }

    /// Step-2 session-note->token protocol mappers on the interactive-login client.
    private static List<JsonNode> tokenNoteMappers() {
        return clientProtocolMappers(appRealm, FRONTEND_CLIENT).stream()
                .filter(m -> TOKEN_NOTE_MAPPER.equals(m.path("protocolMapper").asText())).toList();
    }

    private static List<String> tokenNoteKeys() {
        return tokenNoteMappers().stream().map(m -> m.path("config").path("user.session.note").asText()).toList();
    }

    private static List<JsonNode> parseClaimsMap(String claimsJson) {
        try {
            return stream(JSON.readTree(claimsJson).spliterator(), false).toList();
        } catch (IOException e) {
            throw new AssertionError("step-1 'claims' is not a valid map JSON: " + claimsJson, e);
        }
    }

    private static List<JsonNode> clientProtocolMappers(JsonNode realm, String clientId) {
        var client = stream(realm.path("clients").spliterator(), false)
                .filter(c -> clientId.equals(c.path("clientId").asText())).findFirst()
                .orElseThrow(() -> new AssertionError("client not found: " + clientId));
        return stream(client.path("protocolMappers").spliterator(), false).toList();
    }

    /// A config field's text, or null when the key is absent (so tests can assert absence rather than treating a
    /// missing node's "" default as present).
    private static String field(JsonNode config, String key) {
        return config.has(key) ? config.path(key).asText() : null;
    }
}
