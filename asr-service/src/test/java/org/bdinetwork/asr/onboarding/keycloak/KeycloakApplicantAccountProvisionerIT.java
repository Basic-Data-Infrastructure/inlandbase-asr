package org.bdinetwork.asr.onboarding.keycloak;

import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.config.Roles;
import org.bdinetwork.asr.onboarding.ProvisionedAccount;
import org.bdinetwork.asr.onboarding.internal.keycloak.KeycloakApplicantAccountProvisioner;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.CredentialRepresentation;
import org.keycloak.representations.idm.FederatedIdentityRepresentation;
import org.keycloak.representations.idm.RoleRepresentation;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Proves the live [KeycloakApplicantAccountProvisioner] against the dev-services Keycloak (TDR-CORE-0110 Phase 1): a
/// second `ensureAccount` for the same email reuses the account (the stable `sub`), a claimed account reads as such, and
/// the locale and name land on the account. The invitation is ASR's own mail (TDR-CORE-0076), so nothing here sends one.
///
/// Tagged `requires-database` so it runs via failsafe when a container runtime is available and is skipped under the
/// no-docker `-DskipITs=true` profile, exactly like the other dev-services-backed tests.
///
/// Shares [EHerkenningStepUpBrokerProfile] with [EHerkenningStepUpBrokerIT] rather than the bare
/// [KeycloakProvisioningTestProfile] it structurally needs: the broker profile is a superset (adds only the
/// `eherkenning.token.*` verifier keys, which this test never exercises), so a single profile lets Quarkus run both
/// Keycloak-backed ITs in ONE app instance — one dev-services Keycloak boot (~21s) instead of two. No behavioural
/// difference here; the extra verifier-key config is inert for the provisioning path.
@QuarkusTest
@Tag("requires-database")
@TestProfile(EHerkenningStepUpBrokerProfile.class)
class KeycloakApplicantAccountProvisionerIT {

    @Inject
    KeycloakApplicantAccountProvisioner provisioner;

    /// The admin client the provisioner itself uses; the test reuses it to read accounts back and set up their state.
    @Inject
    Keycloak keycloak;

    @Test
    void ensureAccount_sameEmailTwice_createsThenReusesStableSub() {
        var email = "reuse-" + UUID.randomUUID() + "@applicant.example";

        ProvisionedAccount first = provisioner.ensureAccount(email, null, null);
        // Simulate the applicant claiming the account (setting a password): only then is a reuse `created=false`, since
        // ADR-00025 re-invites a still-password-less account. See the dedicated password-less-reuse test below.
        setPassword(first.sub());
        ProvisionedAccount second = provisioner.ensureAccount(email, null, null);

        assertThat(first.created()).as("first call creates the account").isTrue();
        assertThat(second.created()).as("second call reuses a claimed (password-bearing) account, does not create")
                .isFalse();
        assertThat(second.sub()).as("reuse returns the originally created sub").isEqualTo(first.sub());
    }

    /// ADR-00039: the dev-services realm stores the email as the username, so the provisioner supplies none.
    @Test
    void ensureAccount_inAnEmailAsUsernameRealm_storesTheEmailAsUsername() {
        var email = "as-username-" + UUID.randomUUID() + "@applicant.example";

        var account = provisioner.ensureAccount(email, null, null);

        assertThat(keycloak.realm("asr-participant").toRepresentation().isRegistrationEmailAsUsername()).isTrue();
        assertThat(keycloak.realm("asr-participant").users().get(account.sub().toString()).toRepresentation()
                .getUsername())
                .isEqualTo(email);
    }

    /// A realm that keeps separate usernames gets an account under a generated `applicant-<uuid>` username. The flag is
    /// switched off for this one account and restored afterwards.
    @Test
    void ensureAccount_inARealmWithSeparateUsernames_generatesAnApplicantUsername() {
        var email = "separate-" + UUID.randomUUID() + "@applicant.example";
        var realm = keycloak.realm("asr-participant");
        setEmailAsUsername(false);
        try {
            var account = provisioner.ensureAccount(email, null, null);

            assertThat(realm.users().get(account.sub().toString()).toRepresentation().getUsername())
                    .matches("applicant-[0-9a-f-]{36}");
        } finally {
            setEmailAsUsername(true);
        }
    }

    private void setEmailAsUsername(boolean value) {
        var realm = keycloak.realm("asr-participant");
        var representation = realm.toRepresentation();
        representation.setRegistrationEmailAsUsername(value);
        realm.update(representation);
    }

    /// TDR-CORE-0076: ASR mails the invitation itself, so the account carries no invitation-steering attributes for a
    /// Keycloak mail to read — neither on create nor on reuse; only the locale Keycloak's own mails are written in.
    @Test
    void ensureAccount_stampsNoInvitationAttributes() {
        var email = "uninvited-" + UUID.randomUUID() + "@applicant.example";
        provisioner.ensureAccount(email, null, null);

        var account = provisioner.ensureAccount(email, "nl", null);

        assertThat(attributesOf(account.sub())).containsEntry("locale", List.of("nl"))
                .doesNotContainKey("initialInvitation").doesNotContainKey("organisationName");
    }

    /// The account's Keycloak attributes as the admin API reports them, empty when it carries none.
    private Map<String, List<String>> attributesOf(UUID sub) {
        var attributes = keycloak.realm("asr-participant").users().get(sub.toString()).toRepresentation()
                .getAttributes();
        return attributes == null ? Map.of() : attributes;
    }

    /// A reuse with no locale and no prior attributes leaves the attribute map the account already carries (both
    /// empty), so the write is a genuine no-op. Asserting only the end-state attributes cannot tell a skip from an
    /// implementation that always writes: both leave the account attribute-less. Counting the actual admin-API writes
    /// via the realm's admin-event log is what tells them apart.
    @Test
    void ensureAccount_selfServiceReuseWithNoLocaleAndNoPriorAttributes_writesNothing() {
        enableAdminEvents();
        var email = "noop-" + UUID.randomUUID() + "@applicant.example";
        var created = provisioner.ensureAccount(email, null, null);
        assertThat(attributesOf(created.sub())).as("a fresh self-service account carries no attributes").isEmpty();

        provisioner.ensureAccount(email, null, null);

        assertThat(userProfileUpdateCount(created.sub()))
                .as("no attribute changed, so the reuse path must not write the user's profile at all").isZero();
    }

    /// The mirror case: a reuse that DOES change the locale takes exactly one profile write.
    @Test
    void ensureAccount_reuseThatChangesAttributes_writesTheUserProfileExactlyOnce() {
        enableAdminEvents();
        var email = "onewrite-" + UUID.randomUUID() + "@applicant.example";
        var created = provisioner.ensureAccount(email, null, null);

        provisioner.ensureAccount(email, "nl", null);

        assertThat(userProfileUpdateCount(created.sub()))
                .as("the locale changed, in one write").isEqualTo(1);
    }

    /// Turns admin events on for the realm — off by default (`asr-participant-realm.json`) — and returns how many
    /// `UPDATE` admin events the account's own user-representation resource (`users/{sub}`, not a sub-resource such as
    /// its role mappings) has recorded. Filtering on that exact resource path is what excludes the unconditional
    /// role-mapping top-up `ensureAccount` also performs on every call, which admin-events records against a different
    /// resource path.
    private void enableAdminEvents() {
        var realm = keycloak.realm("asr-participant");
        var rep = realm.toRepresentation();
        if (Boolean.TRUE.equals(rep.isAdminEventsEnabled())) {
            return;
        }
        rep.setAdminEventsEnabled(true);
        realm.update(rep);
    }

    private long userProfileUpdateCount(UUID sub) {
        var events = keycloak.realm("asr-participant").getAdminEvents(List.of("UPDATE"), null, null, null, null,
                "users/" + sub, null, null, null, null);
        return events.size();
    }

    /// The read-only lookup by e-mail returns the stored locale, and for an unknown e-mail returns empty without
    /// creating a user.
    @Test
    void localeForEmail_returnsStoredLocale_andCreatesNothingForAnUnknownEmail() {
        var email = "lookup-" + UUID.randomUUID() + "@applicant.example";
        var unknown = "unknown-" + UUID.randomUUID() + "@applicant.example";
        provisioner.ensureAccount(email, "nl", null);
        var usersBefore = keycloak.realm("asr-participant").users().count();

        assertThat(provisioner.localeForEmail(email)).contains(Locale.forLanguageTag("nl"));
        assertThat(provisioner.localeForEmail(unknown)).isEmpty();

        assertThat(keycloak.realm("asr-participant").users().count()).isEqualTo(usersBefore);
        assertThat(keycloak.realm("asr-participant").users().searchByEmail(unknown, true)).isEmpty();
    }

    /// An account-backed contact (TDR-CORE-0084) reads the account as it is now: a changed e-mail is what the next read
    /// returns, and an account that no longer exists reads as empty rather than failing.
    @Test
    void accountDetails_readsTheAccountAsItIsNow_andAGoneAccountAsEmpty() {
        var email = "details-" + UUID.randomUUID() + "@applicant.example";
        var sub = provisioner.ensureAccount(email, "de", "Dora Details").sub();
        var resource = keycloak.realm("asr-participant").users().get(sub.toString());
        var user = resource.toRepresentation();
        var changed = "changed-" + UUID.randomUUID() + "@applicant.example";
        user.setEmail(changed);
        resource.update(user);

        assertThat(provisioner.accountDetails(sub)).hasValueSatisfying(account -> {
            assertThat(account.email()).isEqualTo(changed);
            assertThat(account.fullName()).isEqualTo("Dora Details");
            assertThat(account.locale()).isEqualTo(Locale.forLanguageTag("de"));
        });
        assertThat(provisioner.accountDetails(UUID.randomUUID())).isEmpty();
    }

    @Test
    void ensureAccount_withLocale_persistsLocaleAttribute() {
        var email = "locale-" + UUID.randomUUID() + "@applicant.example";

        ProvisionedAccount account = provisioner.ensureAccount(email, "nl", null);

        assertThat(provisioner.getLocale(account.sub())).contains(Locale.forLanguageTag("nl"));

        // Updating locale on reuse
        provisioner.ensureAccount(email, "en", null);
        assertThat(provisioner.getLocale(account.sub())).contains(Locale.forLanguageTag("en"));
    }

    /// An anonymous filer's intake locale must not overwrite the owner's stored locale on a claimed account: the owner
    /// chose the language their mail is in, and the filer is not the owner.
    @Test
    void ensureAccount_reuseOfClaimedAccount_keepsStoredLocale() {
        var email = "claimed-locale-" + UUID.randomUUID() + "@applicant.example";
        ProvisionedAccount account = provisioner.ensureAccount(email, "nl", null);
        setPassword(account.sub());

        provisioner.ensureAccount(email, "de", null);

        assertThat(provisioner.getLocale(account.sub())).contains(Locale.forLanguageTag("nl"));
    }

    /// ADR-00025: a reused account that has never been claimed (no password credential) is reported `created=true` so
    /// the caller re-invites it — repairing an orphan a rolled-back batch left behind, or an account whose earlier
    /// invitation was lost. The freshly created account here is password-less until the applicant claims it, so the
    /// immediate reuse still reads as created.
    @Test
    void ensureAccount_reuseOfPasswordlessAccount_returnsCreated() {
        var email = "unclaimed-" + UUID.randomUUID() + "@applicant.example";

        ProvisionedAccount created = provisioner.ensureAccount(email, null, null);
        ProvisionedAccount reused = provisioner.ensureAccount(email, null, null);

        assertThat(created.created()).as("a fresh email yields a created account").isTrue();
        assertThat(reused.created()).as("reusing a still-password-less account reads as created (re-invite)").isTrue();
        assertThat(reused.sub()).as("reuse returns the stable sub").isEqualTo(created.sub());
    }

    /// A brokered holder (linked to an identity provider) may never set a password, yet owns the account: a reuse must
    /// read as claimed, so an anonymous intake neither re-invites it nor learns its `sub`.
    @Test
    void ensureAccount_reuseOfIdpLinkedPasswordlessAccount_readsAsClaimed() {
        var email = "brokered-" + UUID.randomUUID() + "@applicant.example";
        ProvisionedAccount created = provisioner.ensureAccount(email, null, null);
        linkIdp(created.sub());

        ProvisionedAccount reused = provisioner.ensureAccount(email, null, null);

        assertThat(reused.created()).as("an IdP-linked account is claimed even without a password").isFalse();
        assertThat(reused.sub()).isEqualTo(created.sub());
    }

    @Test
    void ensureAccount_grantsRequestorRole_onCreateAndIdempotentlyOnReuse() {
        var email = "role-" + UUID.randomUUID() + "@applicant.example";

        ProvisionedAccount created = provisioner.ensureAccount(email, null, null);
        assertThat(created.created()).as("a fresh email yields a created account").isTrue();
        assertThat(requestorRoleCount(created.sub())).as("create grants the requestor realm role exactly once")
                .isEqualTo(1);

        setPassword(created.sub());
        ProvisionedAccount reused = provisioner.ensureAccount(email, null, null);
        assertThat(reused.created()).as("second call reuses a claimed account, does not create").isFalse();
        assertThat(requestorRoleCount(reused.sub()))
                .as("the unconditional reuse-path top-up stays idempotent: still exactly one requestor mapping")
                .isEqualTo(1);
    }

    /// Sets a (non-temporary) password credential on the user, standing in for the applicant claiming the account with
    /// the access code. Only then does a reuse read as `created=false` (ADR-00025).
    private void setPassword(UUID sub) {
        var credential = new CredentialRepresentation();
        credential.setType(CredentialRepresentation.PASSWORD);
        credential.setValue("claimed-" + UUID.randomUUID());
        credential.setTemporary(false);
        keycloak.realm("asr-participant").users().get(sub.toString()).resetPassword(credential);
    }

    /// Links the user to the realm's `eherkenning-sim` broker, standing in for a holder who signed in through it.
    private void linkIdp(UUID sub) {
        var link = new FederatedIdentityRepresentation();
        link.setIdentityProvider("eherkenning-sim");
        link.setUserId("broker-" + sub);
        link.setUserName("broker-" + sub);
        keycloak.realm("asr-participant").users().get(sub.toString()).addFederatedIdentity("eherkenning-sim", link);
    }

    /// How many realm-level role mappings named [Roles#REQUESTOR] the user carries directly. The provisioner must grant
    /// it on create and keep it at one across repeated reuse top-ups (Keycloak add is idempotent).
    private long requestorRoleCount(UUID sub) {
        List<RoleRepresentation> mapped = keycloak.realm("asr-participant").users().get(sub.toString()).roles()
                .realmLevel()
                .listAll();
        return mapped.stream().filter(role -> Roles.REQUESTOR.equals(role.getName())).count();
    }

    /// A newly created applicant account carries the guessed first and last name, read back through the admin API — not
    /// just written and forgotten.
    @Test
    void ensureAccount_newAccount_carriesGuessedFirstAndLastName() {
        // The uniqueness suffix rides the domain, not the local part: the local part is what the name guess reads, and
        // a suffix glued onto its last segment would corrupt the very assertion below.
        var email = "jan.van.dam@" + UUID.randomUUID() + ".applicant.example";

        var account = provisioner.ensureAccount(email, null, null);

        var user = keycloak.realm("asr-participant").users().get(account.sub().toString()).toRepresentation();
        assertThat(user.getFirstName()).isEqualTo("Jan");
        assertThat(user.getLastName()).isEqualTo("Van Dam");
    }

    /// The administrator-entered name reaches the account: the name particles stay with the last name.
    @Test
    void ensureAccount_invitedWithEnteredName_namesTheAccountFromIt() {
        var email = "info@" + UUID.randomUUID() + ".applicant.example";

        var account = provisioner.ensureAccount(email, null, "Jan van der Berg");

        var user = keycloak.realm("asr-participant").users().get(account.sub().toString()).toRepresentation();
        assertThat(user.getFirstName()).isEqualTo("Jan");
        assertThat(user.getLastName()).isEqualTo("van der Berg");
    }

    /// Separate first and last names are used verbatim, even when the single name would split differently.
    @Test
    void ensureAccount_separateNames_areUsedVerbatim() {
        var email = "info@" + UUID.randomUUID() + ".applicant.example";

        var account = provisioner.ensureAccount(email, null, "Anna Maria de Vries", "Anna", "Maria de Vries");

        var user = keycloak.realm("asr-participant").users().get(account.sub().toString()).toRepresentation();
        assertThat(user.getFirstName()).isEqualTo("Anna");
        assertThat(user.getLastName()).isEqualTo("Maria de Vries");
    }

    /// A name that is the email address, or blank, is a placeholder: the account falls back to the email guess.
    @ParameterizedTest
    @ValueSource(strings = { "SAME_AS_EMAIL", "", "   " })
    void ensureAccount_placeholderName_fallsBackToTheEmailGuess(String enteredName) {
        var email = "jan.van.dam@" + UUID.randomUUID() + ".applicant.example";
        var name = "SAME_AS_EMAIL".equals(enteredName) ? email : enteredName;

        var account = provisioner.ensureAccount(email, null, name);

        var user = keycloak.realm("asr-participant").users().get(account.sub().toString()).toRepresentation();
        assertThat(user.getFirstName()).isEqualTo("Jan");
        assertThat(user.getLastName()).isEqualTo("Van Dam");
    }

    /// Provisioning against an existing account must never overwrite a name it already has — proven with an account
    /// whose name deliberately differs from what the guess would produce.
    @Test
    void ensureAccount_reuseOfExistingAccount_leavesItsNameUntouched() {
        var email = "reuse-name-" + UUID.randomUUID() + "@applicant.example";
        var created = provisioner.ensureAccount(email, null, null);
        var resource = keycloak.realm("asr-participant").users().get(created.sub().toString());
        var user = resource.toRepresentation();
        user.setFirstName("Deliberately");
        user.setLastName("Different");
        resource.update(user);

        provisioner.ensureAccount(email, null, "Entered Name");

        var reread = resource.toRepresentation();
        assertThat(reread.getFirstName()).isEqualTo("Deliberately");
        assertThat(reread.getLastName()).isEqualTo("Different");
    }

    /// Characterization: reuse with separate first/last names supplied still leaves the existing name untouched.
    @Test
    void ensureAccount_reuseWithSeparateNames_leavesItsNameUntouched() {
        var email = "reuse-sep-" + UUID.randomUUID() + "@applicant.example";
        var created = provisioner.ensureAccount(email, null, null);
        var resource = keycloak.realm("asr-participant").users().get(created.sub().toString());
        var user = resource.toRepresentation();
        user.setFirstName("Deliberately");
        user.setLastName("Different");
        resource.update(user);

        provisioner.ensureAccount(email, null, "Entered Name", "Entered", "Name");

        var reread = resource.toRepresentation();
        assertThat(reread.getFirstName()).isEqualTo("Deliberately");
        assertThat(reread.getLastName()).isEqualTo("Different");
    }
}
