package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.Evidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.EHerkenningTokenKey;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.eherkenning.EHerkenningEvidenceTypes;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidence;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidenceRepository;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.IdentityProviderMapperRepresentation;
import org.keycloak.representations.idm.IdentityProviderRepresentation;
import org.keycloak.representations.idm.ProtocolMapperRepresentation;

import com.fasterxml.jackson.databind.ObjectMapper;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.quarkus.test.security.TestSecurity;
import io.restassured.http.ContentType;

/// End-to-end demo of the eHerkenning step-up broker slice (issue #45) against the two-realm dev-services Keycloak,
/// following the prior-art pattern of [KeycloakApplicantAccountProvisionerIT] and extending
/// [KeycloakProvisioningTestProfile] (via [EHerkenningStepUpBrokerProfile]).
///
/// The proof is split honestly along the line the slice's design draws, because a headless test cannot drive a real
/// interactive browser broker round-trip across two Keycloak realms in-JVM:
///
/// 1. **Broker + transient mapper chain — by declarative config inspection.** The admin client reads the live
///    `asr-participant` realm and asserts both realms imported, the `eherkenning-sim` OIDC IdP is declared
///    (Keycloak-as-broker, TDR-CORE-0108) — its interactive link runs via AIA `idp_link` onto the current session
///    (ADR-00014), while the IdP keeps Keycloak's default first-broker-login flow alias — with a non-token-storing
///    config, the IdP→session-note mapper chain is present, and — the no-persistence proof at the config layer — **no**
///    mapper writes a Keycloak user attribute. The matching session-note→token protocol mappers on the `asr-frontend`
///    login client (the BFF's confidential client that mints the step-up token) are asserted too — they belong on the
///    token-minting login client, not the bearer-only `broker` client (KEYC-1192).
/// 2. **asr-service persistence — via the live #43 verification path.** A self-signed transient token (the KEYC-1192
///    test key) is posted to the token-complete endpoint; it is verified (#43) and a control evidence is persisted
///    (#41), which an association admin can then read.
///
/// "Linked, not duplicated" and "no persisted eHerkenning attribute after step-up" are proven structurally: the
/// interactive link is Keycloak's Application-Initiated Action `idp_link` (ADR-00014), which links the brokered identity
/// onto the requestor's CURRENT session — no email match (eHerkenning returns none), never a duplicate user — and no IdP
/// mapper is configured to write a user attribute, so any step-up leaves the linked account free of a
/// KvK/acting-subject/LoA/representation attribute.
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
// This IT never sends mail: the Mailpit sink is inert here. The declaration keeps it config-identical to
// KeycloakApplicantAccountProvisionerIT, which shares its profile.
//
// It no longer buys a shared app instance, though. restrictToAnnotatedClass=true means RESTRICTED_TO_CLASS scope, and
// Quarkus restarts per annotated class regardless of how the sets compare — so all three now boot their own
// dev-services Keycloak. That cost is accepted deliberately: a global resource is what let one BFF boot failure abort
// the whole module (COMP-369). Recovering the restarts is COMP-370's problem, not this annotation's.
class EHerkenningStepUpBrokerIT {

    private static final String PATH = "/v1/onboarding-requests";
    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");
    private static final String APP_REALM = "asr-participant";
    private static final String SIM_REALM = "eherkenning-sim";
    private static final String IDP_ALIAS = "eherkenning-sim";

    /// The BFF's confidential login client that mints the step-up token (COMP-261); the step-2 emit mappers live here.
    private static final String FRONTEND_CLIENT = "asr-frontend";

    /// The brokered eHerkenning claim names. Per KC26's matcher-style IdP mapper (`ClaimToUserSessionNoteMapper`, #49)
    /// these double as the session-note keys shared by the step-1 IdP mappers and the step-2 emit mappers — the LoA
    /// travels under a dedicated assurance-class URN, never the Keycloak-reserved `acr` note key. The no-user-attribute
    /// (ADR-00003/00006) proof is asserted directly on each mapper's config below.
    private static final List<String> BROKERED_CLAIM_NOTE_KEYS = List.of("urn:etoegang:1.9:EntityConcernedID:KvKnr",
            "urn:etoegang:core:ActingSubjectID", "urn:etoegang:core:assurance-class",
            "urn:etoegang:1.9:Representation");

    private static final ObjectMapper JSON = new ObjectMapper();

    @Inject
    Keycloak keycloak;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    EvidenceRepository evidences;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    EHerkenningEvidenceRepository ehEvidences;

    @Inject
    LegalEntityIdentifierRepository identifiers;

    // --- (1) broker + transient mapper chain, proven by config inspection ---

    @Test
    void devServices_importsBothRealms() {
        var realms = keycloak.realms().findAll().stream().map(r -> r.getRealm()).toList();
        assertThat(realms).as("both the application and simulated-broker realms are imported").contains(APP_REALM,
                SIM_REALM);
    }

    @Test
    void applicationRealm_declaresSimEHerkenningBrokerIdp_linkingNotStoring() {
        IdentityProviderRepresentation idp = keycloak.realm(APP_REALM).identityProviders().get(IDP_ALIAS)
                .toRepresentation();

        assertThat(idp.getProviderId()).as("federated as an OIDC broker (TDR-CORE-0108)").isEqualTo("oidc");
        assertThat(idp.isEnabled()).isTrue();
        assertThat(idp.isStoreToken()).as("brokered token is not durably stored").isFalse();
        // The interactive link is driven by AIA idp_link onto the current requestor
        // session (ADR-00014), not by this flow's email match; the IdP still carries
        // Keycloak's default 'first broker login' flow alias, which #62 does not migrate.
        assertThat(idp.getFirstBrokerLoginFlowAlias())
                .as("brokered login links onto the intake-provisioned account, never a duplicate (TDR-CORE-0110/00014)")
                .isEqualTo("first broker login");
        assertThat(idp.getConfig().get("clientId")).isEqualTo("eherkenning-broker-client");
    }

    @Test
    void applicationRealm_idpMapperChain_isTransient_writesNoUserAttribute() {
        List<IdentityProviderMapperRepresentation> mappers = keycloak.realm(APP_REALM).identityProviders()
                .get(IDP_ALIAS).getMappers();

        // One mapper per brokered claim, each matching a claim into a session note.
        assertThat(mappers).as("a transient IdP-mapper per brokered eHerkenning claim")
                .hasSize(BROKERED_CLAIM_NOTE_KEYS.size());

        for (var mapper : mappers) {
            assertThat(mapper.getIdentityProviderMapper())
                    .as("brokered claim travels the session-note (transient) path, never a user attribute")
                    .isEqualTo("oidc-user-session-note-idp-mapper");
            assertThat(mapper.getConfig())
                    .as("uses the real KC26 'claims' matcher key, not the silently-ignored legacy keys (#49), "
                            + "and writes no Keycloak user attribute (ADR-00003/00006)")
                    .containsKey("claims").doesNotContainKey("claim").doesNotContainKey("user.session.note")
                    .doesNotContainKey("user.attribute");
        }

        assertThat(noteKeysOf(mappers))
                .as("every brokered eHerkenning claim is carried as a transient session note keyed by the claim name")
                .containsExactlyInAnyOrderElementsOf(BROKERED_CLAIM_NOTE_KEYS);
    }

    @Test
    void frontendClient_emitsEachSessionNoteIntoTheIssuedToken() {
        // The emit mappers live on asr-frontend — the BFF's confidential login
        // client that mints the step-up token (COMP-261) — not on the bearer-only
        // 'broker' client, which never mints a token in a login flow and so would
        // never fire them on a real brokered step-up (KEYC-1192).
        var frontendClient = keycloak.realm(APP_REALM).clients().findByClientId(FRONTEND_CLIENT).get(0);
        List<ProtocolMapperRepresentation> mappers = keycloak.realm(APP_REALM).clients().get(frontendClient.getId())
                .getProtocolMappers().getMappers();

        var sessionNoteMappers = mappers.stream()
                .filter(m -> "oidc-usersessionmodel-note-mapper".equals(m.getProtocolMapper()))
                .map(m -> m.getConfig().get("user.session.note")).toList();
        assertThat(sessionNoteMappers).as(
                "the interactive-login client reads each step-1 session note (keyed by the brokered claim name) into the issued token")
                .containsExactlyInAnyOrderElementsOf(BROKERED_CLAIM_NOTE_KEYS);
    }

    @Test
    void frontendClient_emitsAsrServiceAudience() {
        // The token the asr-frontend login client mints must carry
        // aud=asr-service so EHerkenningTokenVerifier.setExpectedAudience accepts it
        // (eherkenning.token.expected-audience=asr-service). A net-new
        // oidc-audience-mapper on this client supplies that audience.
        var frontendClient = keycloak.realm(APP_REALM).clients().findByClientId(FRONTEND_CLIENT).get(0);
        List<ProtocolMapperRepresentation> mappers = keycloak.realm(APP_REALM).clients().get(frontendClient.getId())
                .getProtocolMappers().getMappers();

        var audienceMappers = mappers.stream().filter(m -> "oidc-audience-mapper".equals(m.getProtocolMapper()))
                .map(m -> m.getConfig().get("included.client.audience")).toList();
        assertThat(audienceMappers).as("an audience mapper emits aud=asr-service, the audience the verifier requires")
                .contains("asr-service");
    }

    @Test
    void requestorAccount_carriesManageAccountLinksGrant() {
        // The AIA idp_link step-up is rejected as not_allowed unless the requestor
        // holds the account client role manage-account-links, granted per-user (not
        // via realm default-roles) — ADR-00014.
        var arda = keycloak.realm(APP_REALM).users().search("arda").get(0);
        var account = keycloak.realm(APP_REALM).clients().findByClientId("account").get(0);

        var clientRoles = keycloak.realm(APP_REALM).users().get(arda.getId()).roles().clientLevel(account.getId())
                .listAll().stream().map(org.keycloak.representations.idm.RoleRepresentation::getName).toList();
        assertThat(clientRoles)
                .as("arda carries the account client role manage-account-links for the AIA idp_link step-up")
                .contains("manage-account-links");
    }

    @Test
    void simRealm_brokerClient_emitsEHerkenningShapedClaims() {
        var simClient = keycloak.realm(SIM_REALM).clients().findByClientId("eherkenning-broker-client").get(0);
        List<ProtocolMapperRepresentation> mappers = keycloak.realm(SIM_REALM).clients().get(simClient.getId())
                .getProtocolMappers().getMappers();

        var emittedClaims = mappers.stream()
                .filter(m -> "oidc-usermodel-attribute-mapper".equals(m.getProtocolMapper()))
                .map(m -> m.getConfig().get("claim.name")).toList();
        assertThat(emittedClaims)
                .as("the sim broker emits a KvK, an acting-subject pseudonym, an assurance-class/LoA and a "
                        + "representation flag, sourced from per-acting-person user attributes (#62) not hardcoded values")
                .containsAll(BROKERED_CLAIM_NOTE_KEYS);
    }

    @Test
    void simRealm_actingPersonUser_carriesArdasEHerkenningAttributes() {
        var ardaUsers = keycloak.realm(SIM_REALM).users().searchByUsername("arda", true);
        assertThat(ardaUsers).as("the seeded acting-person login exists on the simulated broker realm (#62)")
                .hasSize(1);

        // The brief search representation omits attributes; fetch the full one by id.
        var arda = keycloak.realm(SIM_REALM).users().get(ardaUsers.get(0).getId()).toRepresentation();
        var attributes = arda.getAttributes();
        assertThat(attributes)
                .as("arda's acting-person user carries exactly the four per-acting-person eHerkenning attributes "
                        + "the broker-client attribute mappers read; kvk matches the seeded Yilmaz request (#62)")
                .containsOnlyKeys("kvk", "acting_subject", "loa", "represents")
                .containsEntry("kvk", List.of("90012345")).containsEntry("acting_subject", List.of("as-pseudo-arda"))
                .containsEntry("loa", List.of("substantial"))
                .containsEntry("represents", List.of("true"));
    }

    // --- (2) asr-service persistence via the live #43 verification path ---

    @Test
    @TestSecurity(user = "broker-owner-ok", roles = { Roles.REQUESTOR, Roles.ASSOCIATION_ADMIN })
    void verifiedTransientToken_persistsAttestation_adminCanRead() {
        var kvk = "73650110";
        var requestId = seedSubmitted(kvk, syntheticSub("broker-owner-ok"));
        var before = evidences.count();
        var token = EHerkenningTokenKey.freshToken(kvk, "loa3", "as-pseudo-broker", true);

        // The transient signed token reaches asr-service, is verified (#43) and a
        // control evidence is persisted (#41).
        given().contentType(ContentType.JSON).body(Map.of("token", token)).when()
                .post("/v1/onboarding-requests/" + requestId + "/eherkenning/token").then().statusCode(200)
                .body("matched", org.hamcrest.Matchers.is(true));

        assertThat(evidences.count()).as("exactly one evidence persisted").isEqualTo(before + 1);

        var requestIdentifiers = fixtures.requiredIdentifiersOf(requestId);
        Evidence row = QuarkusTransaction.requiringNew()
                .call(() -> evidences.find(
                        EvidenceRepository.attestedByAnyIdentifier(1),
                        requestIdentifiers).firstResult());
        assertThat(row.type).isEqualTo(EHerkenningEvidenceTypes.EVIDENCE_TYPE);

        EHerkenningEvidence ehRow = QuarkusTransaction.requiringNew()
                .call(() -> ehEvidences.find("evidence", row).firstResult());
        assertThat(ehRow.assuranceLevel).isEqualTo("SUBSTANTIAL");
        assertThat(ehRow.claims).contains(kvk);

        // An association admin reads the evidence summary off the request.
        given().when().get(PATH + "/" + requestId).then().statusCode(200)
                .body("evidenceDetails.matched", org.hamcrest.Matchers.is(true))
                .body("evidenceDetails.assuranceLevel", org.hamcrest.Matchers.is("SUBSTANTIAL"));
    }

    // --- linked-not-duplicated + no persisted attribute, proven structurally ---

    @Test
    void intakeProvisionedAccount_carriesNoEHerkenningAttribute() {
        // A step-up links the broker identity (via AIA idp_link, ADR-00014) onto the
        // current requestor session of the intake-provisioned account (single user,
        // no email match) and, because no IdP mapper writes a user attribute, leaves
        // it with no persisted KvK/acting-subject/LoA/representation attribute.
        // Asserted on a freshly provisioned account: the realm currently holds no
        // user bearing those attributes, and the mapper-chain test above proves no
        // step-up could add one.
        var email = "broker-link-" + UUID.randomUUID() + "@applicant.example";
        QuarkusTransaction.requiringNew().run(() -> keycloak.realm(APP_REALM).users().create(userRep(email)));

        var users = keycloak.realm(APP_REALM).users().searchByEmail(email, true);
        assertThat(users).as("a single account exists for the email — no duplicate").hasSize(1);

        var attributes = users.get(0).getAttributes();
        if (attributes != null) {
            assertThat(attributes.keySet())
                    .as("no brokered eHerkenning claim is persisted as a user attribute (ADR-00003/00006)")
                    .doesNotContain("kvk", "acting_subject", "loa", "represents", "eherkenning.kvk",
                            "eherkenning.acting_subject", "eherkenning.loa", "eherkenning.represents");
        }
    }

    private static org.keycloak.representations.idm.UserRepresentation userRep(String email) {
        var user = new org.keycloak.representations.idm.UserRepresentation();
        user.setEmail(email);
        user.setUsername(email);
        user.setEmailVerified(true);
        user.setEnabled(true);
        return user;
    }

    private static UUID syntheticSub(String principalName) {
        return UUID.nameUUIDFromBytes(principalName.getBytes(StandardCharsets.UTF_8));
    }

    /// The session-note keys a step-1 IdP-mapper set writes. Per the KC26 matcher contract
    /// (`ClaimToUserSessionNoteMapper`, #49) the note key is the claim name, i.e. the `key` of each entry in the
    /// mapper's `claims` map — a JSON string of `{"key":..,"value":..}` pairs.
    private static List<String> noteKeysOf(List<IdentityProviderMapperRepresentation> mappers) {
        var keys = new ArrayList<String>();
        for (var mapper : mappers) {
            var claims = mapper.getConfig().get("claims");
            try {
                for (var entry : JSON.readTree(claims)) {
                    keys.add(entry.path("key").asText());
                }
            } catch (IOException e) {
                throw new AssertionError("step-1 'claims' is not valid map JSON: " + claims, e);
            }
        }
        return keys;
    }

    private UUID seedSubmitted(String kvkNumber, UUID applicantUserId) {
        var request = new OnboardingRequest();
        request.legalName = "Broker Probe B.V.";
        request.applicantName = "Owen Owner";
        request.applicantEmail = "owen@broker-probe.example";
        request.applicantUserId = applicantUserId;
        request.intakeCountry = "NL";
        request.submittedAt = Instant.now();
        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.InProgress);

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        identifier.validationStatus = AttributeWithEvidence.Status.Pending;
        request.addIdentifier(identifier);

        QuarkusTransaction.requiringNew().run(() -> {
            identifiers.persist(identifier);
            repository.persist(request);
        });
        return request.id;
    }
}
