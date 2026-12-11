package org.bdinetwork.asr.onboarding.keycloak;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserType;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Playwright;
import com.microsoft.playwright.options.WaitForSelectorState;

import static org.assertj.core.api.Assertions.assertThat;

import io.quarkus.test.common.QuarkusTestResource;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;

/// Real-browser e2e for the Keycloak org-selection login flow (COMP-670, COMP-673). Only a real Chromium against the
/// packaged `asr-participant-portal` BFF and a real Keycloak can prove this: the realm's
/// `quarkus.oidc.authentication.scopes` (bare `organization`, not `organization:*`) arms the "Browser - Conditional
/// Organization" login-flow subflow so that a member of more than one organization is shown Keycloak's own
/// select-organization screen and must choose one before completing login, rather than silently receiving a token scoped
/// to every organization at once.
///
/// This was disputed: an older claim on COMP-385/COMP-389 said bare `organization` returns *nothing* for a
/// multi-organization user. That claim predates the KC26 "Browser - Conditional Organization" authenticator COMP-670
/// wired into the realm; a live device-authorization-grant run against this same dev realm (recorded on COMP-673) showed
/// the opposite is now true: `organization:*` is what silently returns every membership with no prompt, while bare
/// `organization` is what correctly arms the picker. This test is the automated, repeatable proof of that same
/// behaviour, driven through the browser rather than a raw token exchange.
///
/// mira is the dev-seed fixture for this scenario (`asr-participant-realm.json`): she is the only seeded user who
/// belongs to both `North Sea Logistics` and `Alpine Logistics`, so logging in as her is the one login that can exercise
/// the picker rather than the single-organization fast path every other seeded user takes.
///
/// `@Tag("requires-database")` + `@Tag("browser-e2e")`: runs via failsafe on a Docker host, SKIPPED (never green)
/// under `-DskipITs=true`.
@QuarkusTest
@Tag("requires-database")
@Tag("browser-e2e")
@TestProfile(EHerkenningBrowserE2EProfile.class)
@QuarkusTestResource(value = BffFrontendTestResource.class, restrictToAnnotatedClass = true)
class OrgSelectionLoginBrowserE2EIT {

    private static Playwright playwright;
    private static Browser browser;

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

    @Test
    @DisplayName("real browser: a multi-organization member is shown Keycloak's real organization picker and the resulting session is scoped to the one chosen")
    void multiOrganizationMember_selectsOrganization_sessionIsScopedToThatOrganization() {
        E2EBrowserSupport.runScenario(browser,
                "multiOrganizationMember_selectsOrganization_sessionIsScopedToThatOrganization", page -> {
                    page.navigate(bffBaseUrl + "/my-requests");

                    E2EBrowserSupport.submitUsername(page, "mira");

                    // mira belongs to both organizations (dev seed): Keycloak's real select-organization screen
                    // is shown, offering both, rather than silently picking one or aggregating both into a single token.
                    // Both buttons are waited for individually so a slower-rendering one can't read as "not offered".
                    page.waitForSelector("#organization-participant-00000000-0000-4000-8000-000000000f01");
                    page.waitForSelector("#organization-participant-76bc0629-463b-4b2b-a7d9-875698b08f79");
                    assertThat(page.locator("#organization-participant-00000000-0000-4000-8000-000000000f01")
                            .isEnabled())
                            .as("North Sea Logistics is offered and selectable on the real picker")
                            .isTrue();
                    assertThat(page.locator("#organization-participant-00000000-0000-4000-8000-000000000f01")
                            .innerText())
                            .as("North Sea Logistics displays its legal name on the picker")
                            .contains("North Sea Logistics B.V.");
                    assertThat(page.locator("#organization-participant-76bc0629-463b-4b2b-a7d9-875698b08f79")
                            .isEnabled())
                            .as("Alpine Logistics is offered and selectable on the real picker")
                            .isTrue();
                    assertThat(page.locator("#organization-participant-76bc0629-463b-4b2b-a7d9-875698b08f79")
                            .innerText())
                            .as("Alpine Logistics displays its legal name on the picker")
                            .contains("Alpine Logistics SA");

                    E2EBrowserSupport.selectOrganizationAndLogin(page,
                            "participant-76bc0629-463b-4b2b-a7d9-875698b08f79", "mira");

                    page.waitForSelector("[data-testid=applicant-shell]",
                            new Page.WaitForSelectorOptions().setState(WaitForSelectorState.VISIBLE));

                    // The claim proven so far is only "login completed" -- picking Alpine and picking North Sea would look
                    // identical from the shell alone. `/api/me` (COMP-673) surfaces the token's organization claim as a
                    // display-level fact (ADR-00027: no token crosses to the browser), so this is the check that the
                    // resulting session is actually scoped to the ORGANIZATION CHOSEN -- not both, and not the other one.
                    page.navigate(bffBaseUrl + "/api/me");
                    page.waitForFunction(
                            "() => document.body.innerText.includes('participant-76bc0629-463b-4b2b-a7d9-875698b08f79')");
                    var meBody = page.locator("body").innerText();
                    assertThat(meBody).as("the session is scoped to the chosen Alpine")
                            .contains("participant-76bc0629-463b-4b2b-a7d9-875698b08f79");
                    assertThat(meBody).as("the session is scoped to Alpine alone, not also North Sea")
                            .doesNotContain("participant-00000000-0000-4000-8000-000000000f01");
                });
    }
}
