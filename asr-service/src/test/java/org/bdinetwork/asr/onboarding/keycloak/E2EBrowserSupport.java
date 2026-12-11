package org.bdinetwork.asr.onboarding.keycloak;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.function.Consumer;

import org.bdinetwork.asr.testsupport.ModuleFiles;

import com.microsoft.playwright.Browser;
import com.microsoft.playwright.BrowserContext;
import com.microsoft.playwright.Page;
import com.microsoft.playwright.Tracing;

/// Shared Chromium-driving helpers for the real-browser e2e suite (ADR-00015): the `Bff*BrowserE2EIT` classes and the
/// wizard/registration/activation tests all drive the packaged `asr-participant-portal` BFF, so the two-step Keycloak
/// login form, the AIA `idp_link` confirm page and the failure diagnostics live here once rather than duplicated
/// per class.
final class E2EBrowserSupport {

    /// arda's `asr-participant`-realm subject (from asr-participant-realm.json). Owning a seeded request makes the
    /// owner-scoped by-id read succeed for the browser-authenticated requestor.
    static final UUID ARDA_QUARKUS_SUBJECT = UUID.fromString("d25d8f6b-9686-446c-b9dc-1de63581c868");

    /// The request KvK equal to arda's sim-broker `kvk` attribute (#62), so a completed broker round matches and a
    /// positive control evidence is recorded.
    static final String MATCHING_KVK = "90012345";

    /// A request KvK that is NOT arda's sim `kvk`, so a completed broker round proves a different identifier and the
    /// service records a flagged mismatch (the value the broker IT also uses for its non-matching probe).
    static final String MISMATCHING_KVK = "73650110";

    /// Base directory the failure artifacts of every browser-e2e scenario land under, one child per run (issue #172).
    private static final Path ARTIFACT_BASE = ModuleFiles.at("target/e2e-artifacts");

    private static final String RECORD_TRACE_PROPERTY = "e2e.trace";

    /// Whether to record a Playwright trace and a video per scenario.
    ///
    /// @apiNote Opt-in because both are paid on every scenario and discarded on green: `setSnapshots(true)` serialises
    ///          the whole DOM on every Playwright action, and a video is a continuous encode per browser context. The
    ///          diagnostics that make a red run readable — screenshot, page HTML, console log — cost nothing until
    ///          something fails, so they stay unconditional.
    private static final boolean RECORD_TRACE = Boolean.getBoolean(RECORD_TRACE_PROPERTY);

    private E2EBrowserSupport() {
    }

    /// Drives one browser-e2e scenario in an isolated Playwright context: browser console + page-error capture are
    /// wired up before `body` runs, so a failure is diagnosable after the fact (issue #172). A green run discards every
    /// artifact; a red run retains the console log, a screenshot and the page HTML under `target/e2e-artifacts/<name>/`.
    /// `name` must be unique per scenario so concurrent contexts never share a directory. The scenario registers any
    /// extra route interception and its navigation/assertions inside `body`, which receives the ready page.
    ///
    /// Run with `-De2e.trace=true` to add a Playwright trace and a video, retained alongside the rest on red.
    static void runScenario(Browser browser, String name, Consumer<Page> body) {
        var artifacts = E2EArtifacts.forTest(ARTIFACT_BASE, name);
        var console = new ArrayList<String>();
        boolean succeeded = false;
        try (var context = browser.newContext(contextOptions(artifacts))) {
            if (RECORD_TRACE) {
                context.tracing()
                        .start(new Tracing.StartOptions().setScreenshots(true).setSnapshots(true).setSources(true));
            }
            var page = context.newPage();
            captureConsole(page, console);
            try {
                body.accept(page);
                succeeded = true;
            } finally {
                if (RECORD_TRACE) {
                    stopTracing(context, artifacts, succeeded);
                }
                if (!succeeded) {
                    artifacts.writeConsoleLog(console);
                    captureFailure(page, artifacts);
                }
            }
        }
        // The context is closed and any video flushed to the artifact dir; a green run now leaves nothing behind. A red
        // run already threw out of the try-with-resources above, so its artifacts are retained (discard is a no-op).
        artifacts.discardIfSucceeded(succeeded);
    }

    /// Pins the browser locale to English so the anonymous Keycloak pages (identity-first username page) and the SPA
    /// render deterministically regardless of the CI/host machine locale. Note this does NOT govern the known-user
    /// password page: the asr-participant dev realm now has internationalization enabled (supportedLocales en/nl) and
    /// its seeded users carry locale=nl, so once the username is resolved Keycloak applies the *user's* stored locale
    /// over Accept-Language and that page renders in Dutch. The login submit is therefore clicked by its stable button
    /// id (see clickSignIn), not by localized accessible name.
    private static Browser.NewContextOptions contextOptions(E2EArtifacts artifacts) {
        var options = new Browser.NewContextOptions().setLocale("en-US");
        return RECORD_TRACE ? options.setRecordVideoDir(artifacts.dir()) : options;
    }

    /// Stops the trace, writing it out only on a red run — a green run's trace is discarded unread.
    private static void stopTracing(BrowserContext context, E2EArtifacts artifacts, boolean succeeded) {
        if (succeeded) {
            context.tracing().stop();
        } else {
            context.tracing().stop(new Tracing.StopOptions().setPath(artifacts.dir().resolve("trace.zip")));
        }
    }

    /// Mirrors every browser console message and uncaught page error to stdout (visible in the CI build log) and into a
    /// sink retained as `console.log` on failure.
    private static void captureConsole(Page page, List<String> sink) {
        page.onConsoleMessage(msg -> {
            var line = "[browser console] " + msg.type() + ": " + msg.text();
            System.out.println(line);
            sink.add(line);
        });
        page.onPageError(err -> {
            var line = "[browser pageerror] " + err;
            System.out.println(line);
            sink.add(line);
        });
    }

    /// Fills and submits a Keycloak login form (both the asr-participant-realm login and the broker-realm login use the
    /// default Keycloak form). Handles both the single-page username+password form and the identity-first variant (this
    /// realm's browser flow carries an Organization step that renders username first, then the password on a second
    /// page): the password is filled on whichever page exposes the `#password` field.
    static void loginKeycloak(Page page, String username, String password) {
        page.waitForSelector("#username");
        page.fill("#username", username);
        if (page.querySelector("#password") == null) {
            // Identity-first: submit the username, then the password page appears.
            clickSignIn(page);
            // After submitting the username, it could be the organization selection screen (COMP-673)
            // or the password page. Wait for either to appear.
            page.waitForSelector("#password, [id^=organization-]");
            if (page.locator("[id^=organization-]").count() > 0) {
                // For users in multiple organizations (like arda), pick the primary one.
                page.locator("#organization-participant-00000000-0000-4000-8000-000000000f01").click();
                page.waitForSelector("#password");
            }
        }
        page.fill("#password", password);
        clickSignIn(page);
    }

    /// Fills the identity-first username page and submits it, landing on whichever page Keycloak resolves next: the
    /// password page for a single-organization user, or the KC26 select-organization screen (COMP-673) for a
    /// multi-organization one. Shared with the org-picker flow, which needs to assert on the picker itself before
    /// [#selectOrganizationAndLogin] completes login -- something [#loginKeycloak]'s single-call shape can't expose.
    static void submitUsername(Page page, String username) {
        page.waitForSelector("#username");
        page.fill("#username", username);
        clickSignIn(page);
    }

    /// Picks `organizationAlias` on the KC26 select-organization screen already showing (COMP-673), then completes
    /// login on the password page that follows. Callers that need to assert on the picker itself (e.g. that a sibling
    /// organization is also offered) do so between [#submitUsername] and this call.
    static void selectOrganizationAndLogin(Page page, String organizationAlias, String password) {
        page.locator("#organization-" + organizationAlias).click();
        page.waitForSelector("#password");
        page.fill("#password", password);
        clickSignIn(page);
    }

    /// Confirms the AIA `idp_link` "Link account" page (Continue/Cancel) that Keycloak shows before redirecting to the
    /// broker. The Continue submit is located by its stable `#kc-continue` id rather than by visible label: this page is
    /// shown to the already-resolved user, so it renders in that user's stored locale (e.g. Dutch — see
    /// [#runScenario]) and an accessible-name match on "continue" would miss it.
    static void confirmAccountLink(Page page) {
        page.locator("#kc-continue").click();
    }

    /// Clicks the Keycloak login form's primary submit. Both the identity-first username page and the password page
    /// render the default theme's submit as `#kc-login`, so the button is located by that stable id rather than by its
    /// visible label — the label is localized (the known-user password page renders in the user's stored locale, e.g.
    /// Dutch "Inloggen"; see [#runScenario]), which an accessible-name match would miss.
    private static void clickSignIn(Page page) {
        page.locator("#kc-login").click();
    }

    /// Captures the failing page's URL (to stdout), a full-page screenshot and the rendered HTML into the run's
    /// artifact directory so a timed-out selector can be diagnosed from the retained CI artifacts. Each capture is
    /// guarded on its own so a screenshot failure never hides the HTML (or the original test failure being rethrown).
    private static void captureFailure(Page page, E2EArtifacts artifacts) {
        System.out.println("[e2e diagnostics] url=" + page.url() + " artifacts=" + artifacts.dir().toAbsolutePath());
        try {
            page.screenshot(
                    new Page.ScreenshotOptions().setPath(artifacts.dir().resolve("failure.png")).setFullPage(true));
        } catch (RuntimeException e) {
            System.out.println("[e2e diagnostics] screenshot failed: " + e.getMessage());
        }
        try {
            Files.writeString(artifacts.dir().resolve("page.html"), page.content());
        } catch (IOException | RuntimeException e) {
            System.out.println("[e2e diagnostics] page html capture failed: " + e.getMessage());
        }
    }
}
