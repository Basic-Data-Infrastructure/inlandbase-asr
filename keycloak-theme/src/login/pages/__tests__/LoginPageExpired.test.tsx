// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import LoginPageExpired from "../LoginPageExpired";

type Props = ComponentProps<typeof LoginPageExpired>;

const PRIMARY = "marker-primary";
const LOGIN_URL = "https://kc.example/login";

function renderPage(messages: Record<string, string> = {}): HTMLElement {
    const kcContext = { pageId: "login-page-expired.ftl", url: { loginUrl: LOGIN_URL } } as unknown as Props["kcContext"];
    const i18n = { msg: (key: string) => messages[key] ?? key, msgStr: (key: string) => messages[key] ?? key } as unknown as Props["i18n"];
    const Template = (({ children }: { children: ReactNode }) => <>{children}</>) as unknown as Props["Template"];
    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
        <LoginPageExpired kcContext={kcContext} i18n={i18n} doUseDefaultCss={false} Template={Template} classes={{ kcButtonPrimaryClass: PRIMARY }} />
    );
    return host;
}

const I18N_SOURCE = readFileSync("src/login/i18n.ts", "utf8");
const PAGE_SOURCE = readFileSync("src/login/pages/LoginPageExpired.tsx", "utf8");

/** The `asrLinkExpired*` entries of one language block of the real translation table. */
function expiredEntries(lang: "en" | "nl" | "de"): Record<string, string> {
    const opening = new RegExp(`^\\s*${lang}: \\{\\s*$`, "m").exec(I18N_SOURCE);
    if (!opening) throw new Error(`no ${lang} block found in i18n.ts`);
    const rest = I18N_SOURCE.slice(opening.index + opening[0].length);
    const block = rest.slice(0, rest.search(/^\s*\}/m));
    const entries: Record<string, string> = {};
    for (const m of block.matchAll(/(asrLinkExpired\w+):\s*"((?:[^"\\]|\\.)*)"/g)) entries[m[1]] = m[2];
    return entries;
}

describe("expired-link page", () => {
    it("has a single action, an anchor to the login URL, and no disabled control", () => {
        const page = renderPage();

        expect(page.querySelector("[disabled]")).toBeNull();
        expect(page.querySelector("button")).toBeNull();
        expect(page.querySelectorAll("a")).toHaveLength(1);
        expect(page.querySelector("a")?.getAttribute("href")).toBe(LOGIN_URL);
        expect(page.querySelector("a")?.textContent).toBe("asrLinkExpiredBackToLogin");
        expect(page.querySelector("a")?.classList.contains(PRIMARY)).toBe(true);
    });

    it("carries no ticket reference", () => {
        expect(PAGE_SOURCE).not.toMatch(new RegExp(["COMP", "\\d+"].join("-")));
    });

    it.each(["en", "nl", "de"] as const)("%s copy has no resend, activation-link or coming-soon text", (lang) => {
        const entries = expiredEntries(lang);

        expect(Object.keys(entries)).toContain("asrLinkExpiredBackToLogin");
        expect(Object.keys(entries)).not.toContain("asrLinkExpiredResend");
        expect(Object.keys(entries)).not.toContain("asrLinkExpiredResendTooltip");
        for (const value of Object.values(entries)) {
            expect(value).not.toMatch(/activation link|activatielink|aktivierungslink|coming soon|binnenkort beschikbaar|demnächst verfügbar/i);
        }
    });

    it.each(["en", "nl", "de"] as const)("%s primary action reads the real back-to-login copy", (lang) => {
        const entries = expiredEntries(lang);

        expect(entries.asrLinkExpiredBackToLogin).toBeTruthy();
        expect(renderPage(entries).querySelector("a")?.textContent).toBe(entries.asrLinkExpiredBackToLogin);
    });
});
