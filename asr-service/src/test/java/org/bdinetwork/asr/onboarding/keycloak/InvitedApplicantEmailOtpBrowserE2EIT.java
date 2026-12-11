package org.bdinetwork.asr.onboarding.keycloak;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Predicate;
import java.util.regex.Pattern;

import jakarta.inject.Inject;

import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.IntakeRow;
import org.bdinetwork.asr.onboarding.OnboardingFixtures;
import org.bdinetwork.asr.onboarding.OnboardingIntake;
import org.bdinetwork.asr.onboarding.dto.CreateOnboardingReq;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest.Status;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.jspecify.annotations.Nullable;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.admin.client.resource.UserResource;
import org.keycloak.representations.idm.CredentialRepresentation;

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserType;
import com.microsoft.playwright.Locator;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Playwright;
import com.microsoft.playwright.TimeoutError;
import com.microsoft.playwright.options.AriaRole;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Real-browser e2e for the invited applicant's account claim (TDR-CORE-0076). Proves what only the real stack can: the
/// invitation ASR mails over real SMTP links, through the packaged BFF's `/reset-credentials` and the realm's email-OTP
/// flow, to an access code for that account — and entering it with a first password lands the applicant signed in on the
/// request the admin created.
///
/// The invitation enters through [OnboardingIntake#importAll], the path every admin invitation ends in (the admin
/// single-request form is a one-row import). Both mails land in a sibling [MailpitTestResource] sink read through
/// [MailpitInbox]; [EmailOtpClaimBrowserE2EProfile] un-mocks ASR's mailer so its invitation reaches the same sink.
///
/// `@Tag("requires-database")` + `@Tag("browser-e2e")`: runs via failsafe on a Docker host, SKIPPED (never green)
/// under `-DskipITs=true`.
@QuarkusTest
@Tag("requires-database")
@Tag("browser-e2e")
@TestProfile(EmailOtpClaimBrowserE2EProfile.class)
@QuarkusTestResource(value = BffFrontendTestResource.class, restrictToAnnotatedClass = true)
@QuarkusTestResource(value = MailpitTestResource.class, restrictToAnnotatedClass = true)
class InvitedApplicantEmailOtpBrowserE2EIT {

    private static final long MAIL_TIMEOUT_MILLIS = 30_000;
    private static final long POLL_INTERVAL_MILLIS = 500;
    private static final double LANDING_TIMEOUT_MILLIS = 30_000;

    /// Meets any reasonable realm password policy for the freshly claimed account.
    private static final String NEW_PASSWORD = "Str0ng!Invite-Pw-2026";

    /// The subject of the invitation ASR sends, in the default (English) locale.
    private static final String INVITATION_SUBJECT = "You have been invited to register in the association register";

    /// The invitation's call-to-action, as an HTML `href` (its `&` escaped).
    private static final Pattern INVITATION_LINK = Pattern.compile("href=\"([^\"]*/reset-credentials\\?[^\"]*)\"");

    /// The realm the app under test provisions applicant accounts in.
    private static final String REALM = "asr-participant";

    /// The template a keycloakify page was rendered from, as each served Keycloak document declares it.
    private static final Pattern KEYCLOAK_PAGE_ID = Pattern.compile("kcContext\\.pageId = \"([^\"]+)\"");

    /// Keycloak's info template: the "Perform the following action(s)" interstitial before required actions and the
    /// "Back to Application" dead end after them both render from it.
    private static final String KEYCLOAK_INFO_PAGE = "info.ftl";

    private static Playwright playwright;
    private static Browser browser;

    @Inject
    OnboardingFixtures fixtures;

    @Inject
    OnboardingIntake intake;

    /// The admin client the app under test uses; the test reuses it to patch the realm SMTP and inspect the account.
    @Inject
    Keycloak keycloak;

    @ConfigProperty(name = BffFrontendTestResource.BFF_BASE_URL_KEY)
    String bffBaseUrl;

    @ConfigProperty(name = MailpitTestResource.SMTP_HOST_PROPERTY)
    String mailpitSmtpHost;

    @ConfigProperty(name = MailpitTestResource.SMTP_PORT_PROPERTY)
    int mailpitSmtpPort;

    @ConfigProperty(name = MailpitTestResource.API_HOST_PROPERTY)
    String mailpitApiHost = "";

    @ConfigProperty(name = MailpitTestResource.API_PORT_PROPERTY)
    int mailpitApiPort;

    /// Puts the shared realm's SMTP settings back after each test.
    private MailpitInbox.@Nullable SmtpRestore smtpRestore;

    @BeforeAll
    static void launchChromium() {
        playwright = Playwright.create();
        browser = playwright.chromium().launch(new BrowserType.LaunchOptions().setHeadless(true));
    }

    @BeforeEach
    @AfterEach
    void clearRequests() {
        fixtures.deleteAllOnboardingData();
    }

    @AfterEach
    void restoreRealmSmtp() {
        if (smtpRestore != null) {
            smtpRestore.close();
        }
    }

    @AfterAll
    static void closeChromium() {
        if (browser != null) {
            browser.close();
        }
        if (playwright != null) {
            playwright.close();
        }
    }

    @Test
    @DisplayName("real browser: admin invitation -> ASR invitation mail -> emailed access code -> set password -> lands"
            + " signed in on the wizard; the same link replayed elsewhere demands a fresh code")
    void adminInvitation_emailOtp_claimsAccountAndLandsSignedInOnTheRequest() {
        smtpRestore = MailpitInbox.pointRealmSmtpAtMailpit(keycloak, mailpitSmtpHost, mailpitSmtpPort);
        var inbox = new MailpitInbox(mailpitApiHost, mailpitApiPort);
        var applicantEmail = "invited-" + UUID.randomUUID() + "@applicant.example";

        E2EBrowserSupport.runScenario(browser, "adminInvitation_emailOtp_claimsAccountAndLandsSignedInOnTheRequest",
                page -> {
                    var invited = intake.importAll(List.of(new IntakeRow(2, invitation(), applicantEmail)),
                            UUID.randomUUID());
                    assertThat(invited).as("the admin invitation created one request").hasSize(1);
                    var requestId = invited.getFirst().id();
                    var applicantUserId = String.valueOf(invited.getFirst().applicantUserId());
                    var account = keycloak.realm(REALM).users().get(applicantUserId);
                    assertThat(credentialTypes(account)).as("the account is unclaimed before the access-code step")
                            .doesNotContain(CredentialRepresentation.PASSWORD);

                    // ASR's invitation, not a Keycloak action-token mail, is what the applicant receives first.
                    var invitation = awaitMail(inbox, applicantEmail,
                            mail -> INVITATION_SUBJECT.equals(mail.subject()));
                    var link = invitationLink(invitation.html());
                    assertThat(link).as("the invitation links into the BFF's access-code hand-off for this account")
                            .isEqualTo(bffBaseUrl + "/reset-credentials?request-id=" + requestId + "&sub="
                                    + applicantUserId);
                    assertThat(invitation.html()).as("the invitation tells the applicant a code follows")
                            .contains("one-time access code").doesNotContain("action-token");

                    // Opening it hands off through the BFF into Keycloak, which picks the account by sub and mails the
                    // code the invitation announced.
                    var keycloakScreens = recordKeycloakScreens(page);
                    page.navigate(link);
                    var codeMail = awaitMail(inbox, applicantEmail,
                            mail -> AccessCodeMail.SUBJECT.equals(mail.subject()));
                    AccessCodeMail.assertNamesTheProduct(codeMail, AccessCodeMail.PRODUCT_NAME);
                    var code = AccessCodeMail.codeIn(codeMail);

                    accessCodeField(page).fill(code);
                    assertNoKeycloakInfoScreen(page);
                    submitAccessCode(page);

                    page.waitForSelector("#password-new");
                    assertNoKeycloakInfoScreen(page);
                    page.fill("#password-new", NEW_PASSWORD);
                    page.fill("#password-confirm", NEW_PASSWORD);
                    page.click("#kc-passwd-update-form input[type='submit']");

                    var wizardUrl = bffBaseUrl + "/my-requests/apply?requestId=" + requestId;
                    awaitWizardOrProfileStep(page, wizardUrl);
                    if (!page.url().equals(wizardUrl)) {
                        page.fill("#firstName", "Ivy");
                        page.fill("#lastName", "Invited");
                        page.click("input[type='submit']");
                        awaitWizardOrProfileStep(page, wizardUrl);
                    }
                    assertThat(page.url()).as("the invited applicant landed signed in on the new request's wizard")
                            .isEqualTo(wizardUrl);
                    assertNoKeycloakInfoScreen(page);
                    assertThat(keycloakScreens)
                            .as("Keycloak showed the code form, then the password form, and never its info page")
                            .containsSubsequence("otp-form.ftl", "login-update-password.ftl")
                            .doesNotContain(KEYCLOAK_INFO_PAGE);

                    assertThat(credentialTypes(account)).as("the access-code flow set the account's first password")
                            .contains(CredentialRepresentation.PASSWORD);
                    assertThat(account.toRepresentation().isEmailVerified())
                            .as("entering the emailed code proved the address").isTrue();

                    // The first authenticated /mine read promotes Created to InProgress only when the token's sub is
                    // the applicantUserId the import stored — proving the flow authenticated the invited account.
                    page.waitForResponse(
                            response -> response.url().contains("/v1/onboarding-requests/mine")
                                    && "GET".equals(response.request().method()),
                            () -> page.navigate(bffBaseUrl + "/my-requests"));
                    assertThat(fixtures.reload(requestId).status())
                            .as("the OTP-authenticated invited applicant owns the request the admin created")
                            .isEqualTo(Status.InProgress);

                    // The link never expires and carries no secret, so whoever else opens it — a second browser with
                    // no session — must still prove the mailbox: a fresh code is demanded, and the spent one is no key.
                    E2EBrowserSupport.runScenario(browser, "adminInvitation_replayedLink_demandsAFreshCode",
                            replay -> {
                                replay.navigate(link);
                                var freshCode = AccessCodeMail.codeIn(awaitMail(inbox, applicantEmail,
                                        mail -> AccessCodeMail.SUBJECT.equals(mail.subject())
                                                && !code.equals(AccessCodeMail.codeIn(mail))));
                                assertThat(freshCode).as("the replay mails a new code").isNotEqualTo(code);

                                accessCodeField(replay).fill(code);
                                replay.waitForResponse(
                                        response -> "POST".equals(response.request().method())
                                                && response.url().contains("/login-actions/"),
                                        () -> submitAccessCode(replay));
                                accessCodeField(replay).waitFor();
                                assertThat(replay.locator("#password-new").count())
                                        .as("the spent code does not unlock the password step").isZero();

                                replay.navigate(wizardUrl);
                                replay.waitForSelector("#username");
                                assertThat(replay.url()).as("the replayed link left no session: the wizard demands"
                                        + " a login").doesNotStartWith(wizardUrl);
                            });
                });
    }

    /// The invited account's stored locale, not the browser's, picks the language Keycloak mails the access code in and
    /// renders its pages in: the browser asks for English (`en-US`), the account was invited in `locale`.
    @ParameterizedTest(name = "{0}")
    @CsvSource({
            "nl, U bent uitgenodigd om u te registreren in het associatieregister, Uw toegangscode voor het associatieregister,"
                    + " het associatieregister, Verzenden",
            "de, 'Sie wurden eingeladen, sich im Assoziationsregister zu registrieren', Ihr Zugangscode für das"
                    + " Assoziationsregister, das Assoziationsregister, Absenden" })
    void adminInvitation_inApplicantLocale_mailsAndRendersTheAccessCodeStepInIt(
            String locale,
            String invitationSubject,
            String accessCodeSubject,
            String productName,
            String submitLabel) {
        smtpRestore = MailpitInbox.pointRealmSmtpAtMailpit(keycloak, mailpitSmtpHost, mailpitSmtpPort);
        var inbox = new MailpitInbox(mailpitApiHost, mailpitApiPort);
        var applicantEmail = "invited-" + locale + "-" + UUID.randomUUID() + "@applicant.example";

        var invited = intake.importAll(List.of(new IntakeRow(2, invitation(locale), applicantEmail)),
                UUID.randomUUID());
        var account = keycloak.realm(REALM).users().get(String.valueOf(invited.getFirst().applicantUserId()));
        assertThat(account.toRepresentation().getAttributes()).as("the invitation stored the applicant's locale")
                .containsEntry("locale", List.of(locale));

        E2EBrowserSupport.runScenario(browser, "adminInvitation_inApplicantLocale_" + locale, page -> {
            var invitation = awaitMail(inbox, applicantEmail, mail -> invitationSubject.equals(mail.subject()));
            page.navigate(invitationLink(invitation.html()));

            var codeMail = awaitMail(inbox, applicantEmail,
                    mail -> accessCodeSubject.equals(mail.subject()));
            AccessCodeMail.assertNamesTheProduct(codeMail, productName);
            assertThat(AccessCodeMail.codeIn(codeMail)).as("the localized access-code mail still carries the code")
                    .isNotBlank();
            page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName(submitLabel).setExact(true))
                    .waitFor();
        });
    }

    /// A minimal NL intake request for the invited organisation, made in English so the mails this flow asserts on are
    /// English whatever the NL intake country would otherwise pick; the applicant's email travels separately.
    private static CreateOnboardingReq invitation() {
        return invitation("en");
    }

    /// As [#invitation()], made in `locale`.
    private static CreateOnboardingReq invitation(String locale) {
        return CreateOnboardingReq.builder("Invitation Test B.V.",
                List.of(new IdentifierUri(new SchemeUri("urn:iso6523:0106"), "70145679")), "Ivy Invited")
                .intakeCountry("NL").locale(locale).build();
    }

    /// Records the template of every Keycloak document the main frame renders, transient ones included, so a test can
    /// assert which screens the applicant was shown — not only where the flow ended.
    private static List<String> recordKeycloakScreens(Page page) {
        var screens = new ArrayList<String>();
        page.onRequestFinished(request -> {
            var response = request.response();
            if (request.isNavigationRequest() && request.frame().parentFrame() == null && response != null
                    && response.status() == 200) {
                var pageId = KEYCLOAK_PAGE_ID.matcher(response.text());
                if (pageId.find()) {
                    screens.add(pageId.group(1));
                }
            }
        });
        return screens;
    }

    /// Neither of the info page's texts — the interstitial before required actions, the link after them — is on screen.
    private static void assertNoKeycloakInfoScreen(Page page) {
        assertThat(page.getByText("Perform the following action").count())
                .as("no 'Perform the following action(s)' interstitial (at " + page.url() + ")").isZero();
        assertThat(page.getByText("Back to Application").count())
                .as("no 'Back to Application' dead end (at " + page.url() + ")").isZero();
    }

    private static Locator accessCodeField(Page page) {
        return page.getByLabel(Pattern.compile("six digit code", Pattern.CASE_INSENSITIVE));
    }

    private static void submitAccessCode(Page page) {
        page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName("Submit").setExact(true)).click();
    }

    /// Polls the inbox until the newest mail to `recipient` satisfies `wanted`, and returns it.
    private static MailpitInbox.Mail awaitMail(
            MailpitInbox inbox,
            String recipient,
            Predicate<MailpitInbox.Mail> wanted) {
        var deadline = System.currentTimeMillis() + MAIL_TIMEOUT_MILLIS;
        do {
            var mail = inbox.partsFor(recipient);
            if (mail != null && wanted.test(mail)) {
                return mail;
            }
            try {
                Thread.sleep(POLL_INTERVAL_MILLIS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Interrupted while awaiting mail for " + recipient, e);
            }
        } while (System.currentTimeMillis() < deadline);
        throw new AssertionError("No matching mail captured for " + recipient);
    }

    /// The invitation's call-to-action target, with the HTML escaping of its query separator undone.
    private static String invitationLink(String html) {
        var matcher = INVITATION_LINK.matcher(html);
        assertThat(matcher.find()).as("the invitation carries a reset-credentials link").isTrue();
        return matcher.group(1).replace("&amp;", "&");
    }

    /// Waits until the flow reaches the wizard or Keycloak's optional name step, failing on anything else — notably a
    /// login form, which would mean the flow left no session.
    private static void awaitWizardOrProfileStep(Page page, String wizardUrl) {
        try {
            page.waitForCondition(
                    () -> page.url().equals(wizardUrl) || page.locator("#firstName").isVisible()
                            || page.locator("#username").isVisible(),
                    new Page.WaitForConditionOptions().setTimeout(LANDING_TIMEOUT_MILLIS));
        } catch (TimeoutError neither) {
            throw new AssertionError("Neither the wizard nor the name step appeared; stuck at " + page.url(), neither);
        }
        assertThat(page.locator("#username").isVisible()).as("no login form: the access-code flow signs the applicant"
                + " in (at " + page.url() + ")").isFalse();
    }

    private static List<String> credentialTypes(UserResource account) {
        return account.credentials().stream().map(CredentialRepresentation::getType).toList();
    }
}
