package org.bdinetwork.asr.onboarding.keycloak;

import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;

import org.bdinetwork.asr.onboarding.FakeApplicantAccountProvisioner;
import org.bdinetwork.asr.onboarding.FakeEmailProvider;

/// Profile for the two email-OTP claim e2es — [SelfServiceIntakeEmailOtpBrowserE2EIT] and
/// [InvitedApplicantEmailOtpBrowserE2EIT]: the shared browser-e2e profile plus the real account provisioner, ASR's real
/// mail transport, and the Keycloak jars the claim path (TDR-CORE-0072, TDR-CORE-0076) needs. One profile, so Quarkus
/// runs both in one app instance.
///
/// @implNote The jar mappings in `application.properties` are `%dev`-scoped, so without them here the e2e Keycloak
///           renders the stock theme and cannot run the realm's email-OTP `resetCredentialsFlow` at all. The applicant
///           returns via the `redirect_uri` the BFF's `/reset-credentials` builds from its own base URI; only the
///           invitation's link needs the BFF's address, so the portal base URL is pinned at the packaged BFF under test,
///           whose port is known only at runtime ([BffFrontendTestResource#BFF_BASE_URL_KEY]).
public class EmailOtpClaimBrowserE2EProfile extends EHerkenningBrowserE2EProfile {

    @Override
    public Map<String, String> getConfigOverrides() {
        var overrides = new HashMap<>(super.getConfigOverrides());
        // The e2e proves a real intake mints the Keycloak account the email-OTP flow then claims, so the global @Mock
        // fake must not shadow the real provisioner. Via excludeBean, not a plain put: the parent profile already
        // excludes a fake of its own, and assigning the property would silently drop that exclusion.
        excludeBean(overrides, FakeApplicantAccountProvisioner.class);
        // The invitation is ASR's own mail (TDR-CORE-0076): send it for real, into the same Mailpit sink Keycloak's access
        // code lands in, so the e2e follows the link the applicant actually receives.
        excludeBean(overrides, FakeEmailProvider.class);
        overrides.put("quarkus.mailer.mock", "false");
        overrides.put("asr.onboarding.participant-portal.base-uri",
                "${" + BffFrontendTestResource.BFF_BASE_URL_KEY + "}");
        mapProvider(overrides, "login-theme", "keycloak-login-theme.jar", "keycloak-theme.jar");
        // Supplies the `ext-email-otp` authenticator that mails the access code.
        mapProvider(overrides, "keycloak-magic-link", "keycloak-magic-link-0.82.jar", "keycloak-magic-link-0.82.jar");
        // Selects the just-provisioned account from the `sub` the BFF passes, instead of asking for a username.
        mapProvider(overrides, "kc-reset-credentials-user-by-id", "kc-reset-credentials-user-by-id.jar",
                "kc-reset-credentials-user-by-id.jar");
        return overrides;
    }

    /// Maps `src/dev-services/keycloak/<source>` to the container's `/opt/keycloak/providers/<target>`.
    private static void mapProvider(Map<String, String> overrides, String alias, String source, String target) {
        var jar = Path.of(System.getProperty("user.dir"), "src", "dev-services", "keycloak", source)
                .toAbsolutePath().toString();
        overrides.put("quarkus.keycloak.devservices.resource-aliases." + alias, jar);
        overrides.put("quarkus.keycloak.devservices.resource-mappings." + alias, "/opt/keycloak/providers/" + target);
    }
}
