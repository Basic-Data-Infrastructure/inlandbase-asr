package org.bdinetwork.asr.onboarding.keycloak;

import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

import jakarta.inject.Inject;

import org.bdinetwork.asr.onboarding.OnboardingFixtures;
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
import org.keycloak.admin.client.Keycloak;
import org.keycloak.admin.client.resource.UserResource;
import org.keycloak.representations.idm.CredentialRepresentation;

import com.microsoft.playwright.APIResponse;
import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserType;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Playwright;
import com.microsoft.playwright.Route;
import com.microsoft.playwright.TimeoutError;
import com.microsoft.playwright.options.AriaRole;

import static io.restassured.RestAssured.given;
import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.restassured.path.json.JsonPath;
import io.restassured.specification.RequestSpecification;

/// Real-browser e2e for the self-service applicant's account claim (TDR-CORE-0072, ADR-00015). Proves the email-OTP
/// round-trip only the real stack can: the applicant submits the public registration form, the SPA hands off through the
/// BFF into Keycloak's reset-credentials flow for the just-provisioned account, Keycloak mails a one-time access code,
/// and the applicant — in that same tab — enters it, sets a first password and lands signed in on the request's wizard.
///
/// The mail is captured by a sibling [MailpitTestResource] container, and the realm's SMTP server is patched to that
/// sink at runtime. The BFF runs as the packaged jar subprocess ([BffFrontendTestResource]), which also serves the SPA.
///
/// `@Tag("requires-database")` + `@Tag("browser-e2e")`: runs via failsafe on a Docker host, SKIPPED (never green)
/// under `-DskipITs=true`.
@QuarkusTest
@Tag("requires-database")
@Tag("browser-e2e")
@TestProfile(EmailOtpClaimBrowserE2EProfile.class)
@QuarkusTestResource(value = BffFrontendTestResource.class, restrictToAnnotatedClass = true)
@QuarkusTestResource(value = MailpitTestResource.class, restrictToAnnotatedClass = true)
class SelfServiceIntakeEmailOtpBrowserE2EIT {

    private static final long MAIL_TIMEOUT_MILLIS = 30_000;
    private static final long POLL_INTERVAL_MILLIS = 500;
    private static final double LANDING_TIMEOUT_MILLIS = 30_000;

    /// Meets any reasonable realm password policy for the freshly claimed account.
    private static final String NEW_PASSWORD = "Str0ng!Claim-Pw-2026";

    /// A Keycloak action-token link, as Keycloak's execute-actions mail carries it, matched in the decoded text and
    /// html parts of a message; the link ends at the first quote, backslash or whitespace.
    private static final Pattern ACTION_TOKEN_LINK = Pattern
            .compile("https?://[^\"\\\\\\s]+/login-actions/action-token\\?key=[^\"\\\\\\s]+");

    /// The realm the app under test provisions applicant accounts in.
    private static final String REALM = "asr-participant";

    private static Playwright playwright;
    private static Browser browser;

    @Inject
    OnboardingFixtures fixtures;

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
    @DisplayName("real browser: register form -> emailed access code -> set password -> lands signed in on the wizard")
    void selfServiceIntake_emailOtp_claimsAccountAndLandsSignedInOnTheRequest() {
        smtpRestore = MailpitInbox.pointRealmSmtpAtMailpit(keycloak, mailpitSmtpHost, mailpitSmtpPort);
        // A single-segment local part leaves the guessed first name empty, so the realm may ask for it; the name step
        // below is handled either way.
        var applicantEmail = "claim-" + UUID.randomUUID() + "@applicant.example";

        E2EBrowserSupport.runScenario(browser, "selfServiceIntake_emailOtp_claimsAccountAndLandsSignedInOnTheRequest",
                page -> {
                    var intake = submitRegistrationForm(page, applicantEmail);
                    var requestId = UUID.fromString(intake.getString("request.id"));
                    var applicantUserId = intake.getString("request.applicantUserId");
                    assertThat(fixtures.reload(requestId).status()).as("self-service intake lands in Created")
                            .isEqualTo(Status.Created);
                    var account = keycloak.realm(REALM).users().get(applicantUserId);
                    assertThat(credentialTypes(account)).as("the account is unclaimed before the access-code step")
                            .doesNotContain(CredentialRepresentation.PASSWORD);

                    // The SPA has left for Keycloak via the BFF; the flow picked the account by sub and mailed a code.
                    var codeMail = awaitAccessCodeMail(applicantEmail);
                    AccessCodeMail.assertNamesTheProduct(codeMail, AccessCodeMail.PRODUCT_NAME);
                    var accessCode = AccessCodeMail.codeIn(codeMail);
                    assertThat(messagesFor(applicantEmail)).as("a self-service applicant is never mailed a set-password"
                            + " link, only the access code")
                            .noneMatch(message -> ACTION_TOKEN_LINK
                                    .matcher(message.getString("Text") + message.getString("HTML")).find());

                    page.getByLabel(Pattern.compile("six digit code", Pattern.CASE_INSENSITIVE)).fill(accessCode);
                    page.getByRole(AriaRole.BUTTON, new Page.GetByRoleOptions().setName("Submit").setExact(true))
                            .click();

                    page.waitForSelector("#password-new");
                    page.fill("#password-new", NEW_PASSWORD);
                    page.fill("#password-confirm", NEW_PASSWORD);
                    page.click("#kc-passwd-update-form input[type='submit']");

                    var wizardUrl = bffBaseUrl + "/my-requests/apply?requestId=" + requestId;
                    awaitWizardOrProfileStep(page, wizardUrl);
                    if (!page.url().equals(wizardUrl)) {
                        page.fill("#firstName", "Alex");
                        page.fill("#lastName", "Claimer");
                        page.click("input[type='submit']");
                        awaitWizardOrProfileStep(page, wizardUrl);
                    }
                    assertThat(page.url()).as("the applicant landed signed in on the new request's wizard")
                            .isEqualTo(wizardUrl);

                    assertThat(credentialTypes(account)).as("the access-code flow set the account's first password")
                            .contains(CredentialRepresentation.PASSWORD);
                    assertThat(account.toRepresentation().isEmailVerified())
                            .as("entering the emailed code proved the address").isTrue();

                    // The wizard reads its request by id, never through the list, so load the list explicitly: the
                    // first authenticated /mine read promotes Created to InProgress only when the token's sub is the
                    // applicantUserId intake stored — proving the flow authenticated the account intake provisioned.
                    page.waitForResponse(
                            response -> response.url().contains("/v1/onboarding-requests/mine")
                                    && "GET".equals(response.request().method()),
                            () -> page.navigate(bffBaseUrl + "/my-requests"));
                    assertThat(fixtures.reload(requestId).status())
                            .as("the OTP-authenticated applicant owns the request intake created")
                            .isEqualTo(Status.InProgress);
                });
    }

    /// Fills and submits the public NL registration form, returning the body of the intake's 201 once the SPA has
    /// handed its ids to the BFF's `/reset-credentials`.
    ///
    /// @implNote The intake is routed through the test to capture its body: the SPA leaves the page as soon as the 201
    ///           arrives, and Chromium discards the old page's response bodies on that navigation.
    private JsonPath submitRegistrationForm(Page page, String applicantEmail) {
        var intake = new AtomicReference<APIResponse>();
        page.route(bffBaseUrl + "/api/v1/onboarding/ctn-nl", route -> {
            var response = route.fetch();
            intake.set(response);
            route.fulfill(new Route.FulfillOptions().setResponse(response));
        });
        page.navigate(bffBaseUrl + "/register/nl");
        page.getByTestId("field-legalName").fill("Claim Test B.V.");
        page.getByTestId("field-kvkNumber").fill("70145679");
        page.getByTestId("field-applicantEmail").fill(applicantEmail);
        var handoff = page.waitForRequest(request -> request.url().startsWith(bffBaseUrl + "/reset-credentials"),
                () -> page.getByTestId("submit").click());

        assertThat(intake.get().status()).as("the anonymous intake was created (201)").isEqualTo(201);
        var body = JsonPath.from(intake.get().text());
        var requestId = body.getString("request.id");
        var applicantUserId = body.getString("request.applicantUserId");
        assertThat(applicantUserId).as("intake returns a fresh account's sub").isNotBlank();
        assertThat(handoff.url()).as("the SPA hands the intake's own ids to reset-credentials")
                .contains("request-id=" + requestId)
                .contains("sub=" + applicantUserId);
        return body;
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

    /// Polls Mailpit until the access-code mail for `recipient` arrives carrying a code, and returns it.
    private MailpitInbox.Mail awaitAccessCodeMail(String recipient) {
        var deadline = System.currentTimeMillis() + MAIL_TIMEOUT_MILLIS;
        do {
            for (var message : messagesFor(recipient)) {
                var mail = new MailpitInbox.Mail(message.getString("Subject"), message.getString("Text"),
                        message.getString("HTML"), message.getString("From.Name"));
                if (AccessCodeMail.SUBJECT.equals(mail.subject()) && AccessCodeMail.carriesCode(mail)) {
                    return mail;
                }
            }
            try {
                Thread.sleep(POLL_INTERVAL_MILLIS);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Interrupted while awaiting the access-code mail", e);
            }
        } while (System.currentTimeMillis() < deadline);
        throw new AssertionError("No access-code mail captured for " + recipient);
    }

    /// Every captured message addressed to `recipient` as parsed JSON, empty when none has arrived yet.
    private List<JsonPath> messagesFor(String recipient) {
        var list = mailpit().get("/api/v1/messages").then().statusCode(200).extract().jsonPath();
        var ids = list.getList("messages.ID", String.class);
        var recipients = list.getList("messages.To[0].Address", String.class);
        var messages = new ArrayList<JsonPath>();
        for (int i = 0; i < ids.size(); i++) {
            if (recipient.equalsIgnoreCase(recipients.get(i))) {
                messages.add(mailpit().get("/api/v1/message/" + ids.get(i)).then().statusCode(200).extract()
                        .jsonPath());
            }
        }
        return messages;
    }

    /// A request against the running Mailpit sink's HTTP API.
    private RequestSpecification mailpit() {
        return given().baseUri("http://" + mailpitApiHost).port(mailpitApiPort).when();
    }
}
