// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import SelectOrganization from "../SelectOrganization";

type SelectOrganizationProps = ComponentProps<typeof SelectOrganization>;

const LONG_NAME =
    "Internationale Expeditie- en Logistiekdienstverlening Rotterdam-Antwerpen-Duisburg Coöperatie U.A.";
const GERMAN_EUID_NAME = "Rheinland Spedition GmbH (EUID DEK1101R.HRB12345)";

/** Renders the organisation picker for the given organisations, inside a Template that only renders its children. */
function renderOrganizationPicker(organizations: { alias: string; name?: string }[]): HTMLElement {
    const kcContext = {
        pageId: "select-organization.ftl",
        url: { loginAction: "https://kc.example/login-action" },
        user: { organizations }
    } as unknown as SelectOrganizationProps["kcContext"];
    const i18n = { msg: (key: string) => key, msgStr: (key: string) => key } as unknown as SelectOrganizationProps["i18n"];
    const Template = (({ children }: { children: ReactNode }) => <>{children}</>) as unknown as SelectOrganizationProps["Template"];

    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
        <SelectOrganization kcContext={kcContext} i18n={i18n} doUseDefaultCss={false} Template={Template} classes={{}} />
    );
    return host;
}

describe("organisation picker", () => {
    const page = renderOrganizationPicker([
        { alias: "short-org", name: "Acme BV" },
        { alias: "long-org", name: LONG_NAME },
        { alias: "rheinland", name: GERMAN_EUID_NAME },
        { alias: "nameless" }
    ]);

    it.each([
        ["short-org", "Acme BV"],
        ["long-org", LONG_NAME],
        ["rheinland", GERMAN_EUID_NAME],
        ["nameless", "nameless"]
    ])("names the %s button with its full name, as its accessible name and its title tooltip", (alias, fullName) => {
        const button = page.querySelector<HTMLButtonElement>(`#kc-user-organizations button#organization-${alias}`);

        expect(button).not.toBeNull();
        expect(button?.title).toBe(fullName);
        expect(button?.getAttribute("aria-label")).toBe(fullName);
    });

    it.each([
        ["short-org", "Acme BV", null],
        ["long-org", LONG_NAME, null],
        ["rheinland", "Rheinland Spedition GmbH", "EUID DEK1101R.HRB12345"],
        ["nameless", "nameless", null]
    ])("shows the %s button's legal name, and the register identifier it ends in on a line of its own", (alias, legalName, identifier) => {
        const button = page.querySelector<HTMLButtonElement>(`#kc-user-organizations button#organization-${alias}`);

        expect(button?.querySelector(".kcFormSocialAccountNameClass")?.textContent).toBe(legalName);
        expect(button?.querySelector(".kc-organization-identifier")?.textContent ?? null).toBe(identifier);
    });

    it("keeps the button ids exactly as Keycloak names them", () => {
        const ids = [...page.querySelectorAll("#kc-user-organizations button")].map(button => button.id);

        expect(ids).toEqual(["organization-short-org", "organization-long-org", "organization-rheinland", "organization-nameless"]);
    });

    it("renders the hidden kc.org field Keycloak reads the choice from", () => {
        expect(page.querySelector('input[type="hidden"][name="kc.org"]')).not.toBeNull();
    });
});
