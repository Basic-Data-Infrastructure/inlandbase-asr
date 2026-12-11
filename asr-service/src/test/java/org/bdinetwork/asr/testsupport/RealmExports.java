package org.bdinetwork.asr.testsupport;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import org.jspecify.annotations.Nullable;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;

/// Normalized partial exports of a Keycloak realm, and the realm JSON of a deployment stripped of what the structure
/// files leave out (TDR-INLANDBASE-0090). The files leave out every user but the service accounts of clients they
/// define, whose role grants they carry. A realm's export lists those service accounts as users; they are not compared
/// as exports but by their role grants, read through the admin API.
///
/// @apiNote [#withoutExcludedSections] keeps the service accounts that hold client roles, which matters for the realm
///          imported from the interim JSON, not for the export comparison: [#normalizedExport] and
///          [#comparableExport] strip every user, and the grants are compared through the admin API.
///          [#normalizedExport] strips only `scimApiEnabled=false` beyond that and the normalization below, so two
///          exports of one Keycloak that are equal are equal in every other respect. [#comparableExport] additionally
///          skips the differences on [#VERSION_LIST] and writes out the protocol-mapper token flags Keycloak reads as
///          `true` when absent, for comparing a realm kcc applied with a realm imported from an export of an older
///          Keycloak.
/// @implNote The normalization is the spike's: `id`, `containerId`, `secret` and `internalId` at every depth, kcc's own
///           bookkeeping attributes, and every array in the order of its serialized elements, because Keycloak exports
///           roles and scopes in no fixed order. Objects are written with sorted keys, so equal realms give
///           equal strings.
public final class RealmExports {

    private static final String KCC_ATTRIBUTE_PREFIX = "de.adorsys.keycloak.config.";
    private static final String KEY_PROVIDER = "org.keycloak.keys.KeyProvider";
    private static final Pattern EXCLUDED_CLIENT = Pattern.compile("system-.*|org-.*-primary");
    private static final List<String> VOLATILE_FIELDS = List.of("id", "containerId", "secret", "internalId");
    /// The differences [#comparableExport] skips: each one exact path in one realm, with the value it must hold where
    /// the skip is limited to a value, and why the two realms differ there. The interim realm JSON is an export of an
    /// older Keycloak, imported with `--import-realm`; the other realm is the one kcc applied on the Keycloak
    /// under test.
    private static final List<VersionDifference> VERSION_LIST = List.of(
            // asr-participant
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=Browser - Conditional 2FA]/authenticationExecutions[authenticator=conditional-credential]",
                    null, "26.8 adds a conditional-credential step to this built-in flow"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=Browser - Conditional 2FA]/authenticationExecutions[authenticator=auth-otp-form]/priority",
                    null, "renumbered after the conditional-credential step 26.8 adds"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=Browser - Conditional 2FA]/authenticationExecutions[authenticator=webauthn-authenticator]/priority",
                    null, "renumbered after the conditional-credential step 26.8 adds"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=Browser - Conditional 2FA]/authenticationExecutions[authenticator=auth-recovery-authn-code-form]/priority",
                    null, "renumbered after the conditional-credential step 26.8 adds"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=First broker login - Conditional 2FA]/authenticationExecutions[authenticator=conditional-credential]",
                    null, "26.8 adds a conditional-credential step to this built-in flow"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=First broker login - Conditional 2FA]/authenticationExecutions[authenticator=auth-otp-form]/priority",
                    null, "renumbered after the conditional-credential step 26.8 adds"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=First broker login - Conditional 2FA]/authenticationExecutions[authenticator=webauthn-authenticator]/priority",
                    null, "renumbered after the conditional-credential step 26.8 adds"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=First broker login - Conditional 2FA]/authenticationExecutions[authenticator=auth-recovery-authn-code-form]/priority",
                    null, "renumbered after the conditional-credential step 26.8 adds"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=clients]/authenticationExecutions[authenticator=federated-jwt]", null,
                    "26.8 adds federated JWT client authentication to this built-in flow"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=first broker login]/authenticationExecutions[flowAlias=First Broker Login - Conditional Organization]/priority",
                    null, "26.8 numbers this built-in flow's organization step differently"),
            new VersionDifference("asr-participant",
                    "authenticationFlows[alias=reset credentials with email OTP]/authenticationExecutions[flowAlias=choose user via query parameter or else form]/priority",
                    null,
                    "kcc (6.6.0 too) gives a sub-flow execution priority 0; the step stays first, its siblings are 31 and 32"),
            new VersionDifference("asr-participant", "clientScopes[name=address]/protocolMappers", null,
                    "26.8 creates the built-in address mapper the export's version did not"),
            new VersionDifference("asr-participant", "clientScopes[name=phone]/protocolMappers", null,
                    "26.8 creates the built-in phone mappers the export's version did not"),
            new VersionDifference("asr-participant",
                    "components/org.keycloak.services.clientregistration.policy.ClientRegistrationPolicy[providerId=registration-web-origins]",
                    null, "26.8 adds the Allowed Registration Web Origins policies to a new realm"),
            new VersionDifference("asr-participant", "defaultDefaultClientScopes[=AuthnContextClassRef]", null,
                    "--import-realm on 26.8 adds its built-in AuthnContextClassRef scope, which the export's version lacked"),
            new VersionDifference("asr-participant", "requiredActions[alias=UPDATE_EMAIL]", null,
                    "26.8 registers the UPDATE_EMAIL required action, disabled"),
            new VersionDifference("asr-participant", "requiredActions[alias=CONFIGURE_TOTP]/priority", null,
                    "kcc (6.6.0 too) registers the action with 26.8's default priority, not the export's"),
            new VersionDifference("asr-participant", "requiredActions[alias=UPDATE_PASSWORD]/priority", null,
                    "kcc (6.6.0 too) registers the action with 26.8's default priority, not the export's"),
            new VersionDifference("asr-participant", "identityProviders[alias=eherkenning-sim]/hideOnLogin", "false",
                    "the admin API writes the default false; --import-realm leaves it absent"),
            new VersionDifference("asr-participant",
                    "clients[clientId=realm-management]/optionalClientScopes[=legal_identifiers]",
                    null,
                    "realm-management is bearer-only, so no token is issued for it and the optional scope has no effect"),
            new VersionDifference("asr-participant",
                    "clients[clientId=realm-management]/attributes/post.logout.redirect.uris",
                    "+", "--import-realm writes the default '+'; the admin API leaves it absent"),
            new VersionDifference("asr-participant",
                    "clients[clientId=asr-service]/attributes/post.logout.redirect.uris",
                    "+", "--import-realm writes the default '+'; the admin API leaves it absent"),
            new VersionDifference("asr-participant",
                    "clients[clientId=asr-frontend]/attributes/backchannel.logout.revoke.offline.tokens", "false",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-participant",
                    "clients[clientId=asr-frontend]/attributes/backchannel.logout.session.required", "true",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-participant",
                    "clients[clientId=quarkus-app]/attributes/backchannel.logout.revoke.offline.tokens", "false",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-participant",
                    "clients[clientId=quarkus-app]/attributes/backchannel.logout.session.required", "true",
                    "the admin API writes the default; --import-realm leaves it absent"),
            // asr-admin
            new VersionDifference("asr-admin", "attributes/clientOfflineSessionIdleTimeout", "0",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-admin", "attributes/clientOfflineSessionMaxLifespan", "0",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-admin", "clients[clientId=asr-service]/attributes/post.logout.redirect.uris",
                    "+",
                    "--import-realm writes the default '+'; the admin API leaves it absent"),
            new VersionDifference("asr-admin",
                    "clients[clientId=asr-service-admin]/attributes/post.logout.redirect.uris", "+",
                    "--import-realm writes the default '+'; the admin API leaves it absent"),
            new VersionDifference("asr-admin",
                    "clients[clientId=asr-admin-portal]/attributes/backchannel.logout.revoke.offline.tokens", "false",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-admin",
                    "clients[clientId=asr-admin-portal]/attributes/backchannel.logout.session.required", "true",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-admin",
                    "clients[clientId=asr-service-admin]/attributes/backchannel.logout.revoke.offline.tokens", "false",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("asr-admin",
                    "clients[clientId=asr-service-admin]/attributes/backchannel.logout.session.required", "true",
                    "the admin API writes the default; --import-realm leaves it absent"),
            // eherkenning-sim
            new VersionDifference("eherkenning-sim", "attributes/clientOfflineSessionIdleTimeout", "0",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("eherkenning-sim", "attributes/clientOfflineSessionMaxLifespan", "0",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("eherkenning-sim", "attributes/clientSessionIdleTimeout", "0",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("eherkenning-sim", "attributes/clientSessionMaxLifespan", "0",
                    "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("eherkenning-sim",
                    "clients[clientId=eherkenning-broker-client]/attributes/backchannel.logout.revoke.offline.tokens",
                    "false", "the admin API writes the default; --import-realm leaves it absent"),
            new VersionDifference("eherkenning-sim",
                    "clients[clientId=eherkenning-broker-client]/attributes/backchannel.logout.session.required",
                    "true",
                    "the admin API writes the default; --import-realm leaves it absent"));
    private static final String SECRET_CREATION_TIME = "client.secret.creation.time";
    private static final String AUDIENCE_RESOLVE_MAPPER = "oidc-audience-resolve-mapper";
    private static final String ACCESS_TOKEN_CLAIM = "access.token.claim";
    private static final String INTROSPECTION_TOKEN_CLAIM = "introspection.token.claim";
    private static final Pattern SEGMENT = Pattern.compile("([^\\[]+)(?:\\[([^=]*)=(.*)\\])?");
    private static final ObjectMapper JSON = new ObjectMapper();

    private RealmExports() {
    }

    /// Whether a client belongs to ASR or a seed rather than to the structure: `system-…` clients and
    /// `org-…-primary` clients.
    public static boolean isExcludedClient(String clientId) {
        return EXCLUDED_CLIENT.matcher(clientId).matches();
    }

    /// The realm's partial export with clients, groups and roles, normalized and printed. Nothing is left out beyond
    /// the excluded sections and volatile fields of [#normalized].
    public static String normalizedExport(String keycloakUrl, String realm) throws IOException, InterruptedException {
        return normalized(export(keycloakUrl, realm));
    }

    /// The realm's partial export as [#normalizedExport], with the differences on [#VERSION_LIST] for this realm and
    /// each client's secret creation timestamp removed (see [#withoutVersionDifferences]), and every protocol mapper's
    /// absent token flags written as Keycloak reads them (see [#withAbsentTokenFlagsAsRead]).
    public static String comparableExport(String keycloakUrl, String realm) throws IOException, InterruptedException {
        var copy = (ObjectNode) export(keycloakUrl, realm).deepCopy();
        withoutVersionDifferences(realm, copy);
        withAbsentTokenFlagsAsRead(copy);
        return normalized(copy);
    }

    /// Writes, at every depth, a protocol mapper's absent token flags as the value Keycloak reads for them:
    /// `introspection.token.claim` as the mapper's `access.token.claim` where that is `true`, and both flags of an
    /// `oidc-audience-resolve-mapper` as `true`.
    ///
    /// @implNote Keycloak writes these flags on a mapper created or updated through the client or mapper admin API, and
    ///           leaves them absent when `--import-realm` or a realm creation carries the mapper. The values written are
    ///           those of `OIDCAttributeMapperHelper.includeInIntrospection` and `AudienceResolveProtocolMapper`, so no
    ///           token differs where this makes two exports equal.
    private static void withAbsentTokenFlagsAsRead(JsonNode node) {
        if (node instanceof ObjectNode object && object.path("protocolMapper").isTextual()
                && object.path("config") instanceof ObjectNode config) {
            if (AUDIENCE_RESOLVE_MAPPER.equals(object.path("protocolMapper").asText())) {
                config.putIfAbsent(ACCESS_TOKEN_CLAIM, TextNode.valueOf("true"));
                config.putIfAbsent(INTROSPECTION_TOKEN_CLAIM, TextNode.valueOf("true"));
            } else if ("true".equals(config.path(ACCESS_TOKEN_CLAIM).asText(null))) {
                config.putIfAbsent(INTROSPECTION_TOKEN_CLAIM, TextNode.valueOf("true"));
            }
        }
        node.forEach(RealmExports::withAbsentTokenFlagsAsRead);
    }

    private static JsonNode export(String keycloakUrl, String realm) throws IOException, InterruptedException {
        return KeycloakAdmin.admin(keycloakUrl, "POST",
                "/admin/realms/" + realm + "/partial-export?exportClients=true&exportGroupsAndRoles=true", "");
    }

    /// An export normalized: the realm's users, organizations, excluded clients and key providers removed, volatile
    /// fields (`id`, `containerId`, `secret`, `internalId`) and kcc's bookkeeping attributes removed, the realm
    /// attribute `scimApiEnabled` removed where it is `false`, arrays and objects put in a stable order.
    public static String normalized(JsonNode export) throws IOException {
        var copy = export.deepCopy();
        withoutExcludedSections(copy);
        // An export lists every service account as a user, with a creation timestamp and the realm roles Keycloak
        // gave it; what the files carry of them is their client role grants, compared through the admin API.
        ((ObjectNode) copy).remove("users");
        withoutWrittenDefault(copy.path("attributes"));
        return JSON.writerWithDefaultPrettyPrinter().writeValueAsString(sorted(copy));
    }

    /// Removes what the structure files do not carry: organizations, excluded clients, key providers and every user but
    /// the service accounts of defined clients that hold client roles. Changes the node in place and returns it.
    public static JsonNode withoutExcludedSections(JsonNode realm) {
        var object = (ObjectNode) realm;
        object.remove("organizations");
        if (object.path("users") instanceof ArrayNode users) {
            users.removeIf(user -> !user.path("serviceAccountClientId").isTextual()
                    || isExcludedClient(user.path("serviceAccountClientId").asText())
                    || user.path("clientRoles").isEmpty());
        }
        if (object.path("clients") instanceof ArrayNode clients) {
            clients.removeIf(client -> isExcludedClient(client.path("clientId").asText()));
        }
        if (object.path("roles").path("client") instanceof ObjectNode clientRoles) {
            clientRoles.properties().removeIf(entry -> isExcludedClient(entry.getKey()));
        }
        if (object.path("components") instanceof ObjectNode components) {
            components.remove(KEY_PROVIDER);
        }
        return object;
    }

    /// Removes from one realm's export what the equivalence comparison skips, and nothing else: each entry of
    /// [#VERSION_LIST] for this realm, a closed list of differences between the interim export's older Keycloak and the
    /// Keycloak under test, at its exact path, and `client.secret.creation.time` of every client, a volatile timestamp
    /// of when the secret was set, like the volatile `secret` itself. The comparison is a one-time proof for the switch
    /// from `--import-realm` to kcc.
    private static void withoutVersionDifferences(String realm, ObjectNode export) {
        VERSION_LIST.stream().filter(difference -> difference.realm().equals(realm))
                .forEach(difference -> remove(export, difference.path().split("/"), 0, difference.value()));
        if (export.path("clients") instanceof ArrayNode clients) {
            clients.forEach(client -> {
                if (client.path("attributes") instanceof ObjectNode attributes) {
                    attributes.remove(SECRET_CREATION_TIME);
                }
            });
        }
    }

    /// Removes the node at `segments[index..]` below `node`. A segment is a field name, optionally followed by
    /// `[field=value]` (the array elements whose field has that value) or `[=value]` (the array's text elements with
    /// that value); a selector on the last segment removes the selected elements. A non-null `value` limits the removal
    /// of a field to where its text is that value.
    private static void remove(JsonNode node, String[] segments, int index, @Nullable String value) {
        var segment = SEGMENT.matcher(segments[index]);
        if (!segment.matches() || !(node instanceof ObjectNode object)) {
            return;
        }
        var field = segment.group(1);
        var last = index == segments.length - 1;
        if (segment.group(2) == null) {
            if (last) {
                if (value == null || value.equals(object.path(field).asText(null))) {
                    object.remove(field);
                }
            } else {
                remove(object.path(field), segments, index + 1, value);
            }
            return;
        }
        if (!(object.path(field) instanceof ArrayNode array)) {
            return;
        }
        var selectorField = segment.group(2);
        var selectorValue = segment.group(3);
        Predicate<JsonNode> selected = element -> selectorField.isEmpty()
                ? element.isTextual() && element.asText().equals(selectorValue)
                : selectorValue.equals(element.path(selectorField).asText(null));
        if (last) {
            array.removeIf(selected);
        } else {
            array.forEach(element -> {
                if (selected.test(element)) {
                    remove(element, segments, index + 1, value);
                }
            });
        }
    }

    /// A realm update through the admin API, which a test makes to create drift, writes `scimApiEnabled=false` where
    /// kcc never did: the one attribute whose default Keycloak materializes on any realm update. It is the only
    /// attribute [#normalized] drops for that reason.
    private static void withoutWrittenDefault(JsonNode attributes) {
        if (attributes instanceof ObjectNode object && "false".equals(object.path("scimApiEnabled").asText(null))) {
            object.remove("scimApiEnabled");
        }
    }

    /// The differences between two normalized exports, for an assertion message: one line per differing leaf, and for
    /// an array the elements only one side holds. Arrays are sorted by serialized element, so elements are compared as
    /// wholes and never by index.
    public static String diff(String expected, String actual) throws IOException {
        var lines = new ArrayList<String>();
        compare("", JSON.readTree(expected), JSON.readTree(actual), lines);
        return String.join("\n", lines);
    }

    private static void compare(String path, JsonNode expected, JsonNode actual, List<String> lines) {
        if (expected instanceof ObjectNode left && actual instanceof ObjectNode right) {
            var keys = new TreeSet<String>();
            left.properties().forEach(entry -> keys.add(entry.getKey()));
            right.properties().forEach(entry -> keys.add(entry.getKey()));
            keys.forEach(key -> compare(path + "/" + key, left.get(key), right.get(key), lines));
        } else if (expected instanceof ArrayNode left && actual instanceof ArrayNode right) {
            compareArrays(path, left, right, lines);
        } else if (expected == null || actual == null || !expected.equals(actual)) {
            lines.add(path + "\n    expected: " + expected + "\n    actual:   " + actual);
        }
    }

    private static final List<String> IDENTITY_FIELDS = List.of("alias", "clientId", "name", "flowAlias",
            "authenticator", "providerId", "subType", "identityProviderAlias");

    /// Elements both sides hold as wholes are equal; the rest is paired by identity fields where that is unambiguous
    /// and compared in depth, and what is left over is reported as only one side's.
    private static void compareArrays(String path, ArrayNode left, ArrayNode right, List<String> lines) {
        var onlyExpected = new ArrayList<JsonNode>();
        left.forEach(onlyExpected::add);
        var onlyActual = new ArrayList<JsonNode>();
        for (var element : right) {
            var match = onlyExpected.stream().filter(candidate -> candidate.equals(element)).findFirst();
            if (match.isPresent()) {
                onlyExpected.remove(match.get());
            } else {
                onlyActual.add(element);
            }
        }
        for (var element : new ArrayList<>(onlyExpected)) {
            var identity = identityOf(element);
            var partners = onlyActual.stream().filter(candidate -> identityOf(candidate).equals(identity)).toList();
            if (!identity.isEmpty() && partners.size() == 1) {
                compare(path + "[" + identity + "]", element, partners.get(0), lines);
                onlyExpected.remove(element);
                onlyActual.remove(partners.get(0));
            }
        }
        onlyExpected.forEach(element -> lines.add(path + "[]\n    expected only: " + element));
        onlyActual.forEach(element -> lines.add(path + "[]\n    actual only:   " + element));
    }

    private static String identityOf(JsonNode element) {
        var identity = new StringBuilder();
        for (var field : IDENTITY_FIELDS) {
            if (element.path(field).isTextual()) {
                identity.append(field).append('=').append(element.path(field).asText()).append(' ');
            }
        }
        return identity.toString().strip();
    }

    /// A copy of the node without volatile fields, with sorted object keys and arrays sorted by serialized element.
    private static JsonNode sorted(JsonNode node) {
        if (node instanceof ObjectNode object) {
            var sortedKeys = new TreeMap<String, JsonNode>();
            object.properties().forEach(entry -> {
                var key = entry.getKey();
                if (!VOLATILE_FIELDS.contains(key) && !key.startsWith(KCC_ATTRIBUTE_PREFIX)) {
                    sortedKeys.put(key, sorted(entry.getValue()));
                }
            });
            var result = JsonNodeFactory.instance.objectNode();
            sortedKeys.forEach(result::set);
            return result;
        }
        if (node instanceof ArrayNode array) {
            var elements = new ArrayList<JsonNode>();
            array.forEach(element -> elements.add(sorted(element)));
            elements.sort(Comparator.comparing(JsonNode::toString));
            var result = JsonNodeFactory.instance.arrayNode();
            result.addAll(elements);
            return result;
        }
        return node;
    }

    /// One skipped difference: the realm, the path below the realm's export, the value the path must hold where the
    /// skip is limited to one value (else null), and why the two realms differ there.
    private record VersionDifference(String realm, String path, @Nullable String value, String reason) {
    }
}
