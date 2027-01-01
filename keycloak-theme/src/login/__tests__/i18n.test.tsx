// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { useI18n } from "../i18n";

// Tells React this is a test environment, so act() flushes effects instead of warning.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** The theme's texts for the given language, once Keycloakify has loaded them. */
async function loadI18n(languageTag: string) {
    const kcContext = {
        themeName: "keycloakify-starter",
        realm: { internationalizationEnabled: true },
        locale: { currentLanguageTag: languageTag, supported: [] },
        "x-keycloakify": { messages: {} }
    };
    let i18n: ReturnType<typeof useI18n>["i18n"] | undefined;
    const Probe = () => {
        i18n = useI18n({ kcContext }).i18n;
        return null;
    };
    const root = createRoot(document.createElement("div"));

    await act(async () => root.render(<Probe />));
    await vi.waitFor(() => expect(i18n?.isFetchingTranslations).toBe(false));
    act(() => root.unmount());

    return i18n!;
}

describe("locked user", () => {
    it.each([
        ["en", "Invalid username or password."],
        ["nl", "Ongeldige gebruikersnaam of wachtwoord."],
        ["de", "Ungültiger Benutzername oder Passwort."]
    ])(
        "gets the wrong-password text in %s, so the lock is not revealed",
        async (languageTag, text) => {
            const { msgStr } = await loadI18n(languageTag);

            expect(msgStr("invalidUserMessage")).toBe(text);
            expect(msgStr("accountTemporarilyDisabledMessage")).toBe(text);
            expect(msgStr("accountPermanentlyDisabledMessage")).toBe(text);
        }
    );
});
