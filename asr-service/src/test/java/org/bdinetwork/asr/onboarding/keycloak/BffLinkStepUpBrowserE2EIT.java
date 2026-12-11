package org.bdinetwork.asr.onboarding.keycloak;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.UUID;

import jakarta.inject.Inject;

import org.bdinetwork.asr.attribute.AttributeWithEvidence;
import org.bdinetwork.asr.attribute.entity.LegalEntityIdentifier;
import org.bdinetwork.asr.attribute.internal.persistence.AttestationRepository;
import org.bdinetwork.asr.attribute.internal.persistence.EvidenceRepository;
import org.bdinetwork.asr.attribute.internal.persistence.LegalEntityIdentifierRepository;
import org.bdinetwork.asr.attribute.internal.persistence.RegisterExtractRepository;
import org.bdinetwork.asr.common.IdentifierUri;
import org.bdinetwork.asr.common.SchemeUri;
import org.bdinetwork.asr.onboarding.entity.OnboardingRequest;
import org.bdinetwork.asr.onboarding.internal.persistence.EnrichmentRunRecordRepository;
import org.bdinetwork.asr.onboarding.internal.persistence.OnboardingRequestRepository;
import org.bdinetwork.marketplace.asr.eherkenning.internal.persistence.EHerkenningEvidenceRepository;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserType;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Playwright;
import com.microsoft.playwright.options.LoadState;
import com.microsoft.playwright.options.WaitForSelectorState;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Real-browser e2e for the BFF eHerkenning one-shot step-up (COMP-261, D4; ADR-00014/00015). The
/// [org.bdinetwork.asrparticipantportal.LinkStepUpResourceTest] unit test proves the callback's server-side token
/// forward and outcome mapping in isolation, but only a real Chromium against the packaged `asr-participant-portal` BFF
/// proves what `./mvnw verify` alone never can (#70): that the interactive `@Tenant("link")` redirect dance actually
/// runs — the BFF (not the browser) drives the `kc_action=idp_link:eherkenning-sim` authorize-redirect + code exchange,
/// the requestor completes the eherkenning-sim broker round, and the BFF forwards the fresh realm-signed token
/// server-side, landing the browser back on the SPA wizard Step 2 with the outcome.
///
/// The flow deliberately runs through the confidential `asr-frontend` BFF client: the browser never runs OIDC nor holds
/// a token (ADR-00027).
///
/// The flow exercised end-to-end in a real browser:
/// 1. arda logs into the BFF main session (code+PKCE) and lands in the applicant shell;
/// 2. the browser full-page-navigates to the BFF `/link/{requestId}` start path;
/// 3. that 302s to `/link/callback`, whose `@Tenant("link")` `@Authenticated` challenge (under
///    `quarkus.http.auth.proactive=false`) redirects to Keycloak carrying the `idp_link:eherkenning-sim` AIA;
/// 4. arda confirms the account link and completes the eherkenning-sim broker login (kvk=90012345 → match);
/// 5. the BFF callback forwards the realm-minted token to `/eherkenning/token` and 302s to
///    `/my-requests/apply?requestId={id}&step=2&stepup=matched` (the COMP-289 descriptor-editUrl route: the request id
///    rides as a `requestId` query param, not a path segment).
///
/// Asserts the 302 lands on the SPA wizard Step-2 route with `stepup=matched`, that the transient step-up session cookie
/// is scoped to `/link` (so the brokered claims never touch the main session — ADR-00014), and that the main-session
/// applicant pages still work afterwards under the non-proactive auth mode.
///
/// `@Tag("requires-database")` + `@Tag("browser-e2e")`; runs via failsafe on a Docker host and is SKIPPED (never green)
/// under `-DskipITs=true`.
@QuarkusTest
@Tag("requires-database")
@Tag("browser-e2e")
@TestProfile(EHerkenningBrowserE2EProfile.class)
@QuarkusTestResource(value = BffFrontendTestResource.class, restrictToAnnotatedClass = true)
class BffLinkStepUpBrowserE2EIT {

    private static final SchemeUri SCHEME_0106 = new SchemeUri("urn:iso6523:0106");

    /// The transient step-up session cookie Quarkus mints for the `link` tenant is scoped to this path, so it never
    /// rides on requests to the main session surface.
    private static final String LINK_COOKIE_PATH = "/link";

    private static Playwright playwright;
    private static Browser browser;

    @Inject
    OnboardingRequestRepository repository;

    @Inject
    LegalEntityIdentifierRepository identifiers;

    @Inject
    EvidenceRepository evidences;

    @Inject
    AttestationRepository attestations;

    @Inject
    EHerkenningEvidenceRepository eherkenningEvidences;

    @Inject
    EnrichmentRunRecordRepository enrichmentRuns;

    @Inject
    RegisterExtractRepository registerExtracts;

    @ConfigProperty(name = BffFrontendTestResource.BFF_BASE_URL_KEY)
    String bffBaseUrl;

    @BeforeAll
    static void launchChromium() {
        playwright = Playwright.create();
        browser = playwright.chromium().launch(new BrowserType.LaunchOptions().setHeadless(true));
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

    @BeforeEach
    @AfterEach
    void clearRequests() {
        QuarkusTransaction.requiringNew().run(() -> {
            registerExtracts.deleteAll();
            enrichmentRuns.deleteAll();
            eherkenningEvidences.deleteAll();
            attestations.deleteAll();
            evidences.deleteAll();
            identifiers.deleteAll();
            repository.deleteAll();
        });
    }

    /// The other suites this claim used to lean on (`BffMyRequestsBrowserE2EIT`, `BffApplicantBrowserE2EIT`,
    /// `BffAppShellBrowserE2EIT`) were migrated away under COMP-477 (COMP-609/610/611), each on the strength that a
    /// sibling browser suite still proved a real Keycloak login through the BFF lands a member in the applicant shell.
    /// [login] already exercises exactly that as setup for the step-up scenarios below; this test makes it an explicit,
    /// standalone claim so the sweep's end state still carries the evidence.
    @Test
    @DisplayName("real browser: a real Keycloak login through the BFF main session lands the member in the applicant shell")
    void memberLogin_landsInApplicantShell() {
        E2EBrowserSupport.runScenario(browser, "memberLogin_landsInApplicantShell", page -> {
            login(page);

            assertThat(page.locator("[data-testid=applicant-shell]").isVisible())
                    .as("a real Keycloak login through the BFF lands the member in the applicant shell")
                    .isTrue();
        });
    }

    @Test
    @DisplayName("real browser: BFF /link step-up matches and 302s to wizard Step 2 with stepup=matched, cookie scoped to /link")
    void linkStepUp_matchingKvk_redirectsToStepTwoMatched() {
        var requestId = seedSubmitted("Yilmaz Container Services B.V.", E2EBrowserSupport.MATCHING_KVK);

        E2EBrowserSupport.runScenario(browser, "linkStepUp_matchingKvk_redirectsToStepTwoMatched", page -> {
            login(page);

            // Full-page navigate to the BFF one-shot step-up start path. The BFF — not the browser — drives the OIDC
            // idp_link dance from here on.
            page.navigate(bffBaseUrl + "/link/" + requestId);

            // The AIA idp_link action confirms the link, then the eherkenning-sim broker login completes as arda
            // (kvk=90012345 → match). arda already holds a asr-participant-realm SSO session from login(), so Keycloak does not
            // re-prompt the realm password; only the broker leg needs credentials.
            E2EBrowserSupport.confirmAccountLink(page);
            E2EBrowserSupport.loginKeycloak(page, "arda", "arda");

            // The callback forwarded the realm-signed token server-side and 302'd back to the SPA wizard Step 2 with the
            // matched outcome. This is the cross-ticket contract COMP-262 consumes.
            page.waitForURL(url -> url.contains("/my-requests/apply") && url.contains("requestId=" + requestId)
                    && url.contains("step=2") && url.contains("stepup=matched"));
            assertThat(page.url())
                    .as("the BFF step-up callback lands the SPA on wizard Step 2 signalling the matched outcome")
                    .contains("stepup=matched");

            // The SPA reads that outcome and renders the KvK-number-confirmed state on Step 2 — this is the COMP-262
            // outcome mapping proven end-to-end in a real browser, not just the callback URL. The page language is
            // Dutch here: arda's stored locale (nl) sets it after sign-in, so the browser's en-US pin does not
            // apply to this page (COMP-1531). // ticket-tag-ok
            page.waitForSelector("[data-testid=stepup-matched]",
                    new Page.WaitForSelectorOptions().setState(WaitForSelectorState.VISIBLE));
            assertThat(page.locator("[data-testid=stepup-matched]").textContent())
                    .as("the matched step-up renders the Dutch KvK-number-confirmed verification state on wizard Step 2")
                    .contains("KvK-nummer bevestigd");

            // The transient step-up session cookie is scoped to /link — the brokered eHerkenning claims never touch the
            // main portal session (ADR-00014).
            var linkScoped = page.context().cookies().stream().anyMatch(cookie -> LINK_COOKIE_PATH.equals(cookie.path));
            assertThat(linkScoped).as(
                    "the one-shot step-up cookie is scoped to /link, keeping brokered claims out of the main session")
                    .isTrue();

            // The main session still works under proactive=false: the applicant shell reloads without a re-login.
            page.navigate(bffBaseUrl + "/my-requests");
            page.waitForSelector("[data-testid=applicant-shell]");
        });
    }

    @Test
    @DisplayName("real browser: BFF /link step-up with a non-matching KvK 302s to Step 2 with stepup=mismatch and renders the mismatch state")
    void linkStepUp_mismatchingKvk_redirectsToStepTwoMismatch() {
        // Seed the request's identifier with a KvK that differs from arda's sim-broker KvK, so the brokered claim does
        // not match: the service flags the control and the BFF maps the outcome to mismatch.
        var requestId = seedSubmitted("Yilmaz Container Services B.V.", E2EBrowserSupport.MISMATCHING_KVK);

        E2EBrowserSupport.runScenario(browser, "linkStepUp_mismatchingKvk_redirectsToStepTwoMismatch", page -> {
            login(page);

            page.navigate(bffBaseUrl + "/link/" + requestId);

            E2EBrowserSupport.confirmAccountLink(page);
            E2EBrowserSupport.loginKeycloak(page, "arda", "arda");

            page.waitForURL(url -> url.contains("/my-requests/apply") && url.contains("requestId=" + requestId)
                    && url.contains("step=2") && url.contains("stepup=mismatch"));
            assertThat(page.url())
                    .as("a non-matching step-up lands the SPA on wizard Step 2 signalling the mismatch outcome")
                    .contains("stepup=mismatch");

            // The SPA renders the mismatch state — the flagged counterpart of the matched happy path (COMP-262).
            page.waitForSelector("[data-testid=stepup-mismatch]",
                    new Page.WaitForSelectorOptions().setState(WaitForSelectorState.VISIBLE));
        });
    }

    /// Logs arda into the BFF main session and lands inside the applicant shell at /my-requests.
    private void login(Page page) {
        page.navigate(bffBaseUrl + "/my-requests");
        E2EBrowserSupport.loginKeycloak(page, "arda", "arda");
        page.waitForSelector("[data-testid=applicant-shell]",
                new Page.WaitForSelectorOptions().setState(WaitForSelectorState.VISIBLE));
    }

    /// Seeds an InProgress request owned by arda with an address and a verified KvK identifier equal to arda's
    /// sim-broker kvk, so the step-up broker round matches and the service records a positive control evidence. The
    /// step-up start endpoint requires an editable request (COMP-410: Created, InProgress or SentBack).
    private UUID seedSubmitted(String legalName, String kvkNumber) {
        var request = new OnboardingRequest();
        request.legalName = legalName;
        request.applicantName = "Arda Yilmaz";
        request.applicantEmail = "arda@yilmaz-container.example";
        request.applicantUserId = E2EBrowserSupport.ARDA_QUARKUS_SUBJECT;
        request.intakeCountry = "NL";
        request.street = "Kanaaldijk";
        request.houseNumber = "12";
        request.postalCode = "5611AA";
        request.city = "Eindhoven";
        request.submittedAt = Instant.now();

        var identifier = new LegalEntityIdentifier();
        identifier.identifierUri = new IdentifierUri(SCHEME_0106, kvkNumber);
        identifier.validationStatus = AttributeWithEvidence.Status.Verified;
        request.addIdentifier(identifier);

        request.markCreated();
        request.transitionTo(OnboardingRequest.Status.InProgress);
        QuarkusTransaction.requiringNew().run(() -> {
            identifiers.persist(identifier);
            repository.persist(request);
        });
        return request.id;
    }

    // ---------------------------------------------------------------------------------------------------------------
    // The browser Back button over a completed step-up.
    //
    // Every hop of this flow answers a redirect, so none of them leaves a history entry: the entry behind the outcome
    // page is Keycloak's broker authorize URL, and Back replays it with a consumed authorization code. That replay is
    // Keycloak's to own and cannot be prevented from here. What these scenarios pin is that traversing it costs the
    // applicant neither their place in the wizard nor the result of the round -- a claim that needs the real IdP,
    // because the whole mechanism IS the real redirect chain and a stubbed backend has no history to replay.
    // ---------------------------------------------------------------------------------------------------------------

    /// The broker-realm password that is not arda's, so the eHerkenning login fails the way the reported one did.
    private static final String WRONG_BROKER_PASSWORD = "definitely-not-arda";

    /// A settled flow costs far fewer main-frame navigations than this. The URL assertions below are what catch the
    /// reported defect; this is a secondary guard against the other shape the symptom could take -- an unbounded
    /// redirect chain, which no URL assertion would ever reach to judge.
    private static final int NAVIGATION_CAP = 40;

    @Test
    @DisplayName("real browser: Back from the step-up outcome keeps the applicant on their wizard step")
    void backFromOutcomePage_keepsTheApplicantOnTheirWizardStep() {
        var requestId = seedSubmitted("Yilmaz Container Services B.V.", E2EBrowserSupport.MATCHING_KVK);

        E2EBrowserSupport.runScenario(browser, "backFromOutcome_keepsWizardStep", page -> {
            var nav = NavigationLog.attach(page);
            login(page);

            page.navigate(bffBaseUrl + "/link/" + requestId);
            E2EBrowserSupport.confirmAccountLink(page);
            E2EBrowserSupport.loginKeycloak(page, "arda", "arda");
            page.waitForURL(url -> url.contains("/my-requests/apply") && url.contains("stepup="));

            // Twice, because one Back proving the point would not show that Back cannot dig itself deeper: each press
            // replays the same consumed round, and each must land the applicant back on their own step.
            for (var press = 1; press <= 2; press++) {
                page.goBack();
                page.waitForLoadState(LoadState.NETWORKIDLE);
                nav.dump("after Back press " + press);

                assertThat(page.url())
                        .as("Back press %d keeps the applicant on their wizard step; hops were:%n%s", press,
                                nav.render())
                        .contains("/my-requests/apply")
                        .contains("requestId=" + requestId)
                        .contains("stepup=matched");
            }

            assertSettled(nav, page);
        });
    }

    /// The reported sequence verbatim: the eHerkenning login fails, the applicant presses Back on Keycloak's error and
    /// tries again. Only the real broker can show that the second attempt still reaches a real outcome rather than
    /// inheriting the failed round's state.
    @Test
    @DisplayName("real browser: a failed eHerkenning login can be retried after Back and still matches")
    void wrongBrokerPasswordThenBackThenRetry_stillReachesAnOutcome() {
        var requestId = seedSubmitted("Yilmaz Container Services B.V.", E2EBrowserSupport.MATCHING_KVK);

        E2EBrowserSupport.runScenario(browser, "wrongBrokerPasswordThenBackThenRetry", page -> {
            var nav = NavigationLog.attach(page);
            login(page);

            page.navigate(bffBaseUrl + "/link/" + requestId);
            E2EBrowserSupport.confirmAccountLink(page);
            E2EBrowserSupport.loginKeycloak(page, "arda", WRONG_BROKER_PASSWORD);

            // Keycloak re-renders its login form carrying the error; that redisplay is the signal the attempt failed.
            page.waitForSelector("#password");
            nav.dump("after the failed broker login");

            page.goBack();
            page.waitForLoadState(LoadState.NETWORKIDLE);
            nav.dump("after pressing Back");

            retryBrokerLogin(page);
            page.waitForURL(url -> url.contains("/my-requests/apply") && url.contains("stepup="));

            assertThat(page.url())
                    .as("the retried step-up reaches a real outcome; hops were:%n%s", nav.render())
                    .contains("requestId=" + requestId)
                    .contains("stepup=matched");
            assertSettled(nav, page);
        });
    }

    /// Fails with the whole navigation chain attached when the chain never settled. A cycle IS an unbounded hop count,
    /// so this is the one symptom shape a URL assertion cannot express.
    private static void assertSettled(NavigationLog nav, Page page) {
        assertThat(page.url())
                .as("the browser did not end on a redirect-cycle error page; chain was:%n%s", nav.render())
                .doesNotContain("ERR_TOO_MANY_REDIRECTS");
        assertThat(nav.count())
                .as("the eHerkenning step-up settled instead of cycling; chain was:%n%s", nav.render())
                .isLessThan(NAVIGATION_CAP);
    }

    /// Re-drives the eHerkenning login after a Back, with the correct password this time. Back may land on the broker
    /// login or on the link-confirm page ahead of it, so the confirm is clicked when present -- but a page offering
    /// NEITHER is a broken scenario, not a pass, so the wait for the password field is left to throw.
    private void retryBrokerLogin(Page page) {
        if (page.querySelector("#kc-continue") != null) {
            page.locator("#kc-continue").click();
        }
        page.waitForSelector("#username");
        E2EBrowserSupport.loginKeycloak(page, "arda", "arda");
    }

    /// Records every main-frame navigation request, one entry per hop including each server redirect inside a chain.
    private static final class NavigationLog {

        private final List<String> hops = Collections.synchronizedList(new ArrayList<>());

        static NavigationLog attach(Page page) {
            var log = new NavigationLog();
            page.onRequest(request -> {
                if (request.isNavigationRequest()) {
                    log.hops.add(request.method() + " " + request.url());
                }
            });
            return log;
        }

        int count() {
            return hops.size();
        }

        String render() {
            synchronized (hops) {
                var out = new StringBuilder();
                for (var index = 0; index < hops.size(); index++) {
                    out.append(String.format("  %3d  %s%n", index + 1, hops.get(index)));
                }
                return out.toString();
            }
        }

        void dump(String stage) {
            System.out.printf("[step-up back] %s -- %d main-frame navigations so far:%n%s", stage, count(), render());
        }
    }
}
