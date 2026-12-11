package org.bdinetwork.asr.participant.internal.keycloak;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.Actor;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.onboarding.DevSeedFixture;
import org.bdinetwork.asr.onboarding.keycloak.EHerkenningStepUpBrokerProfile;
import org.bdinetwork.asr.participant.Caller;
import org.bdinetwork.asr.testsupport.AuthorizationCodeLogin;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.OrganizationDomainRepresentation;
import org.keycloak.representations.idm.OrganizationRepresentation;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Characterizes the `organization` claim the dev realm actually mints, straight from Keycloak's token endpoint — no
/// browser, no BFF, no admission run.
///
/// The reason this exists: the participant profile read authorizes through [Caller#organizationIds], which needs the
/// claim to carry organization **ids**, not just aliases. Whether it does is a property of the realm export's
/// `oidc-organization-membership-mapper` (`multivalued` + `addOrganizationId`) plus the requested scope — and nothing
/// asserted that end to end. [org.bdinetwork.asr.participant.CallerTest] pins the parser against *handwritten* claim
/// shapes, so it stays green even when the realm mints a shape the guard cannot use. Since COMP-612 this is the ONLY
/// coverage of the realm's real claim: the browser suite that used to re-prove it surfaced a wrong claim as a Playwright
/// timeout on a "not found" page and said nothing about why. This test fails with the actual claim in the message.
///
/// Signs in through `quarkus-app` rather than the real `asr-frontend` client because the shape under test is a property
/// of the shared `organization` client scope, not of the client. The final test asserts `asr-frontend` really does carry
/// that same optional scope, so the characterization transfers.
///
/// Shares [EHerkenningStepUpBrokerProfile] with the other Keycloak-backed ITs so all of them run in ONE app instance — a
/// profile of its own would cost another dev-services Keycloak boot (~20s) for no behavioural difference. Declares
/// [MailpitTestResource] even though it never sends mail: Quarkus validates the `mailpit.*` config injection points of
/// the sibling ITs sharing this profile at augmentation, so without the sink up this class cannot boot on its own
/// (`-Dit.test=OrganizationClaimRealmIT` fails on `mailpit.api.port` is required). Keeping it runnable in isolation is
/// the point — the whole value here is a 20-second answer to "what does the realm actually mint".
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class OrganizationClaimRealmIT {

    private static final String REALM = "asr-participant";

    /// The client the tests sign in through, with `organization` among its optional scopes.
    private static final String CLIENT_ID = "quarkus-app";
    private static final String CLIENT_SECRET = "secret";

    /// Seeded users' passwords equal their usernames in the dev realm.
    private static final String ARDA = "arda";

    /// `arda` is a seeded UNMANAGED member of exactly this one organization; both values are pinned by the realm export
    /// (`asr-service/src/dev-services/keycloak/asr-participant-realm.json`), so a drifting export fails here loudly.
    private static final String COMPANY_A_ALIAS = "participant-00000000-0000-4000-8000-000000000f01";
    private static final UUID COMPANY_A_ID = UUID.fromString("05afe388-6a52-4d3b-a7f2-5a836dfe7ba1");

    /// The scope these characterizations request. `*` is load-bearing HERE and only here: this test signs in through an
    /// impersonated session, which shows no login form, so nothing can select an organization for it and bare
    /// `organization` would yield no claim at all for a multi-organization user (keycloak#43635). The BFF requests bare
    /// `organization` instead (`asr-participant-portal/src/main/resources/application.properties`), because its browser
    /// flow DOES select one, in the login flow itself.
    private static final String ORGANIZATION_SCOPE = "openid organization:*";

    /// The seeded member of BOTH organizations. Their existence is the precondition for the login-flow organization
    /// choice (COMP-670): with every user in exactly one organization, the selection screen can never appear.
    private static final String MIRA = "mira";

    private static final String COMPANY_B_ALIAS = "participant-76bc0629-463b-4b2b-a7d9-875698b08f79";

    private static final ObjectMapper JSON = new ObjectMapper();

    private static final Actor SOME_ACTOR = new Actor(UUID.randomUUID());

    @Inject
    Keycloak keycloak;

    /// The REAL Keycloak adapter by concrete type, deliberately NOT the [ParticipantOrganizations] port: the port
    /// resolves to `FakeParticipantOrganizations`, whose `@Mock` makes it a globally auto-selected CDI alternative for
    /// every `@QuarkusTest` in this module. The fake fabricates a `UUID.randomUUID()` and never calls Keycloak, so
    /// injecting the port here would characterize an in-memory stub rather than the realm.
    @Inject
    KeycloakParticipantOrganizations organizations;

    /// Dev-services wires this to the container it started; the token endpoint hangs off it.
    @SuppressWarnings("NullAway.Init") // Quarkus injects the config value before each test
    @ConfigProperty(name = "quarkus.keycloak.admin-client.server-url")
    String keycloakServerUrl;

    @Test
    void organizationStarScope_mintsAnIdCarryingClaimKeyedByAlias() {
        var claim = organizationClaimOf(ARDA, ORGANIZATION_SCOPE);

        assertThat(claim).as("a member of an organization gets an 'organization' claim at all").isNotNull();
        assertThat(claim).as(
                "the claim must be an object keyed by alias, not a bare alias string or array — only the object shape "
                        + "carries the organization id the profile guard matches on. Got: %s",
                claim).isInstanceOf(Map.class);

        assertThat(asMap(claim)).as("the claim names the organization arda is seeded into")
                .containsKey(COMPANY_A_ALIAS);
        assertThat(asMap(asMap(claim).get(COMPANY_A_ALIAS))).as(
                "each membership carries its organization id — this is what 'addOrganizationId' is for, and what the "
                        + "guard needs")
                .containsEntry("id", COMPANY_A_ID.toString());
    }

    /// The money assertion: the realm's real claim, fed through the real parser, must yield the id the ownership guard
    /// matches on. A green [org.bdinetwork.asr.participant.CallerTest] plus a green realm import do not imply this.
    @Test
    void theRealClaim_parsesIntoTheOrganizationIdTheGuardMatchesOn() {
        var caller = Caller.parse(SOME_ACTOR, organizationClaimOf(ARDA, ORGANIZATION_SCOPE));

        assertThat(caller.unparseable()).as("the realm mints a shape Caller.parse recognises").isFalse();
        assertThat(caller.organizationIds()).as(
                "the parsed ids are what OwnParticipantGuard compares against Participant.keycloakOrganizationId; empty "
                        + "here means no caller can ever read their own profile")
                .containsExactlyInAnyOrder(COMPANY_A_ID, DevSeedFixture.SEED_ARDA_SUSPENDED_ORGANIZATION_ID);
    }

    /// COMP-670 moved the organization choice into the login flow, and a login flow can only offer a choice to a user
    /// who has one. This pins the seed the choice rests on: a drifting realm export that drops `mira`, or her second
    /// membership, silently turns the selection screen into dead code that no browser will ever reach.
    @Test
    void theRealmSeedsAUserInMoreThanOneOrganization() {
        var claim = asMap(organizationClaimOf(MIRA, ORGANIZATION_SCOPE));

        assertThat(claim).as("the seeded multi-organization user belongs to both. Got: %s", claim)
                .containsKeys(COMPANY_A_ALIAS, COMPANY_B_ALIAS);
    }

    @Test
    void withoutTheOrganizationScope_thereIsNoClaimAtAll() {
        var claim = organizationClaimOf(ARDA, "openid");

        assertThat(claim).as("the claim rides on the requested scope, so an unscoped token carries none").isNull();
    }

    /// A caller holding two organizations must get BOTH ids, otherwise the multi-participant selector can only ever
    /// offer a subset of what the caller actually holds.
    @Test
    void twoMemberships_carryBothOrganizationIds() {
        var arda = keycloak.realm(REALM).users().search(ARDA).getFirst();
        // Alias derivation mirrors OrganizationAliasSchemes' escaping (no colons — a colon silently breaks
        // 'organization:<alias>' resolution, see the Keycloak org-resolution research).
        var extraAlias = "urn_iso6523_0106_" + uniqueSuffix();
        var extraId = organizations.createOrganization(extraAlias, extraAlias, "Second Holding B.V.",
                List.of());
        try {
            organizations.addUnmanagedMember(extraId, UUID.fromString(arda.getId()));

            // Keycloak's own view first, so a failure below cannot be blamed on the membership not existing.
            var all = keycloak.realm(REALM).organizations().list(0, 100);
            assertThat(all).as("the realm now holds the organization just created; realm contents: %s",
                    all.stream().map(o -> o.getAlias() + "=" + o.getId()).toList()).anyMatch(
                            o -> extraAlias.equals(o.getAlias()) && extraId.toString().equals(o.getId()));

            // A fresh token: the claim is minted per login, so it only sees memberships that already existed.
            var claim = organizationClaimOf(ARDA, ORGANIZATION_SCOPE);
            assertThat(asMap(claim)).as("the raw claim names every membership. Got: %s", claim).containsKey(extraAlias);

            assertThat(Caller.parse(SOME_ACTOR, claim).organizationIds())
                    .as("every organization the caller belongs to is named, ids included")
                    .containsExactlyInAnyOrder(COMPANY_A_ID, DevSeedFixture.SEED_ARDA_SUSPENDED_ORGANIZATION_ID,
                            extraId);
        } finally {
            organizations.deleteOrganization(extraId);
        }
    }

    /// One-variable control for [#twoMemberships_carryBothOrganizationIds]: the same runtime-created organization, the
    /// same runtime-added unmanaged member, differing ONLY in that this one carries an e-mail domain. If this passes
    /// while the domain-less sibling fails, the missing claim entry is caused by the absent domain — i.e., by
    /// [KeycloakParticipantOrganizations#bareOrganization]'s deliberate no-domain choice, not by the mapper.
    @Test
    void anOrganizationWithAnEmailDomain_appearsInTheClaim() {
        var arda = keycloak.realm(REALM).users().search(ARDA).getFirst();
        var suffix = uniqueSuffix();
        var representation = new OrganizationRepresentation();
        representation.setName("Domained Holding B.V.");
        representation.setAlias("domained_" + suffix);
        representation.setEnabled(true);
        // A domain name, not the alias: underscores are legal in an alias but Keycloak 400s an invalid hostname.
        representation.addDomain(new OrganizationDomainRepresentation("d" + suffix + ".example.com"));

        UUID withDomain;
        try (var created = keycloak.realm(REALM).organizations().create(representation)) {
            assertThat(created.getStatus()).as("Keycloak accepted the domained organization").isEqualTo(201);
            var location = created.getLocation().getPath();
            withDomain = UUID.fromString(location.substring(location.lastIndexOf('/') + 1));
        }
        try {
            organizations.addUnmanagedMember(withDomain, UUID.fromString(arda.getId()));

            var caller = Caller.parse(SOME_ACTOR, organizationClaimOf(ARDA, ORGANIZATION_SCOPE));

            assertThat(caller.organizationIds()).as("a domained organization is named in the claim")
                    .contains(withDomain);
        } finally {
            organizations.deleteOrganization(withDomain);
        }
    }

    /// The other tests authenticate as `quarkus-app`; this one proves the claim they characterize is also reachable by
    /// the client the BFF actually uses, so the characterization is not an artefact of the test client.
    @Test
    void theBffClient_alsoOffersTheOrganizationScope() {
        var asrFrontend = keycloak.realm(REALM).clients().findByClientId("asr-frontend").getFirst();

        assertThat(asrFrontend.getOptionalClientScopes())
                .as("asr-frontend must be able to request organization:*, or the BFF's configured scope is inert")
                .contains("organization");
    }

    /// The BFF's `CurrentUser.locale` and `/api/me` read the `locale` claim of the access token, so the claim must
    /// exist for the client the BFF uses. Keycloak's own "evaluate" endpoint renders the token `asr-frontend` would
    /// receive for the user, without a client secret for it. `dieter` carries `locale=de` in the realm export.
    @Test
    void theBffClient_accessTokenCarriesTheUsersLocale() {
        var frontend = keycloak.realm(REALM).clients().findByClientId("asr-frontend").getFirst();
        var dieter = keycloak.realm(REALM).users().search("dieter").getFirst();

        var claims = exampleAccessTokenClaims(frontend.getId(), dieter.getId());

        assertThat(claims.get("locale")).as("the account's locale attribute rides in the token. Claims: %s", claims)
                .isEqualTo("de");
    }

    @Test
    void theBffClient_alsoOffersTheLegalIdentifiersScope() {
        var asrFrontend = keycloak.realm(REALM).clients().findByClientId("asr-frontend").getFirst();

        assertThat(asrFrontend.getOptionalClientScopes())
                .as("asr-frontend must be able to request legal_identifiers, or the portal's token request will fail")
                .contains("legal_identifiers");
    }

    @Test
    void organizationMembership_carriesLegalIdentifiersClaim() {
        var arda = keycloak.realm(REALM).users().search(ARDA).getFirst();
        var identifier = "urn:iso6523:0106:12345678";
        var orgAlias = "legal_org";
        var orgId = organizations.createOrganization(orgAlias, orgAlias, "Legal Org",
                List.of(IdentifierUri.of(identifier)));
        try {
            organizations.addUnmanagedMember(orgId, UUID.fromString(arda.getId()));

            // 1. Request with organization scope (legal_identifiers scope is only for M2M)
            var scope = "openid organization:" + orgAlias;
            var token = accessToken(ARDA, scope);
            var claims = claimsOf(token);

            assertThat(claims).containsKey("organization");
            @SuppressWarnings("unchecked")
            var organizationClaim = (Map<String, Object>) Objects.requireNonNull(claims.get("organization"));
            @SuppressWarnings("unchecked")
            var orgClaim = (Map<String, Object>) Objects.requireNonNull(organizationClaim.get(orgAlias));
            @SuppressWarnings("unchecked")
            var legalIdentifiers = (List<String>) Objects.requireNonNull(orgClaim.get("legal_identifiers"));
            assertThat(legalIdentifiers).containsExactly(identifier);

            // 2. Request without organization scope
            var claimsNoScope = claimsOf(accessToken(ARDA, "openid"));
            assertThat(claimsNoScope).doesNotContainKey("organization");

        } finally {
            organizations.deleteOrganization(orgId);
        }
    }

    /// Fetches an access token through the authorization code flow and returns its `organization` claim as plain
    /// `String`/`List`/`Map` — exactly the representation [Caller#parse] dispatches on — or `null` when the claim
    /// is absent.
    private @Nullable Object organizationClaimOf(String username, String scope) {
        var claims = claimsOf(accessToken(username, scope));
        return claims.get("organization");
    }

    /// The access token Keycloak would issue to `clientUuid` for `userId`, as plain claims.
    private Map<String, Object> exampleAccessTokenClaims(String clientUuid, String userId) {
        var url = keycloakServerUrl + "/admin/realms/" + REALM + "/clients/" + clientUuid
                + "/evaluate-scopes/generate-example-access-token?scope=openid&userId=" + userId;
        var request = HttpRequest.newBuilder(URI.create(url))
                .header("Authorization", "Bearer " + keycloak.tokenManager().getAccessTokenString()).GET().build();
        try (var http = HttpClient.newHttpClient()) {
            HttpResponse<String> response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw new IllegalStateException("Keycloak refused the example access token: HTTP "
                        + response.statusCode() + " " + response.body());
            }
            return JSON.readValue(response.body(), new TypeReference<>() {
            });
        } catch (IOException cannotReach) {
            throw new IllegalStateException("Cannot reach the Keycloak admin endpoint", cannotReach);
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Interrupted while fetching an example token", interrupted);
        }
    }

    private Map<String, Object> claimsOf(String accessToken) {
        var payload = accessToken.split("\\.")[1];
        var json = new String(Base64.getUrlDecoder().decode(payload), StandardCharsets.UTF_8);
        try {
            return JSON.readValue(json, new TypeReference<>() {
            });
        } catch (JsonProcessingException cannotParse) {
            throw new IllegalStateException("Keycloak returned a token whose payload is not JSON: " + json,
                    cannotParse);
        }
    }

    private String accessToken(String username, String scope) {
        return AuthorizationCodeLogin.accessToken(keycloak, keycloakServerUrl, REALM, CLIENT_ID, CLIENT_SECRET,
                username, scope);
    }

    /// A fresh lowercase-alphanumeric suffix, legal in BOTH an organization alias and a DNS hostname (Keycloak 400s an
    /// invalid domain). Unsigned on purpose: `Math.abs` on a hash is negative for `Integer.MIN_VALUE`, which would put a
    /// `-` in an alias and a hostname on the one run in four billion that hits it.
    private static String uniqueSuffix() {
        return Integer.toUnsignedString(UUID.randomUUID().hashCode(), 36);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(@Nullable Object value) {
        assertThat(value).as("expected a JSON object here, got: %s", value).isInstanceOf(Map.class);
        return (Map<String, Object>) Objects.requireNonNull(value);
    }
}
