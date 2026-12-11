// @vitest-environment jsdom
import { renderToStaticMarkup } from "react-dom/server";
import type { ComponentProps, ReactNode } from "react";
import { describe, expect, it } from "vitest";
import OtpForm from "../OtpForm";

type OtpFormProps = ComponentProps<typeof OtpForm>;

/** Renders the OTP page with the given `totp` field error, inside a Template that only renders its children. */
function renderOtpPageWithTotpError(totpError: string): HTMLElement {
    const kcContext = {
        pageId: "otp-form.ftl",
        url: { loginAction: "https://kc.example/login-action", loginRestartFlowUrl: "https://kc.example/restart" },
        messagesPerField: {
            existsError: (field: string) => field === "totp",
            get: (field: string) => (field === "totp" ? totpError : "")
        }
    } as unknown as OtpFormProps["kcContext"];
    const i18n = { msg: (key: string) => key, msgStr: (key: string) => key } as unknown as OtpFormProps["i18n"];
    const Template = (({ children }: { children: ReactNode }) => <>{children}</>) as unknown as OtpFormProps["Template"];

    const host = document.createElement("div");
    host.innerHTML = renderToStaticMarkup(
        <OtpForm kcContext={kcContext} i18n={i18n} doUseDefaultCss={false} Template={Template} classes={{}} />
    );
    return host;
}

describe("OTP page field error", () => {
    it("drops script-bearing markup from the totp error, as the login page does", () => {
        const page = renderOtpPageWithTotpError('Invalid code<script>alert(1)</script><img src="x" onerror="alert(2)">');

        const error = page.querySelector("#input-error-otp-code");
        expect(error?.textContent).toBe("Invalid code");
        expect(error?.querySelector("script")).toBeNull();
        expect(error?.querySelector("[onerror]")).toBeNull();
    });

    it("keeps the plain text of an ordinary totp error", () => {
        const page = renderOtpPageWithTotpError("Invalid authenticator code.");

        expect(page.querySelector("#input-error-otp-code")?.textContent).toBe("Invalid authenticator code.");
    });
});
