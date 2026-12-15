import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PORTAL_LANGUAGE_ORDER, inPortalOrder } from "../languageOrder";

const tags = (languages: { languageTag: string }[]) => languages.map(l => l.languageTag);

describe("language menu order", () => {
    it("is the portals' LOCALE_OPTIONS order", () => {
        // Read as text: core-ui's i18n module imports Vue, which this package does not have. core-ui is the package the
        // participant portal installs; vitest runs from keycloak-theme/, so the path resolves from there.
        const source = readFileSync(
            resolve(
                process.cwd(),
                "../asr-participant-portal/src/main/webui/node_modules/@basic-data-infrastructure/core-ui/src/i18n/index.ts",
            ),
            "utf8",
        );
        const options = source.slice(source.indexOf("export const LOCALE_OPTIONS"));
        const labels = [...options.slice(0, options.indexOf("]\n")).matchAll(/label: '([^']+)'/g)].map(m => m[1]);
        expect(labels).toEqual(PORTAL_LANGUAGE_ORDER);
    });

    it("puts the realm's en/nl/de in the portals' order: nl, en, de", () => {
        expect(
            tags(
                inPortalOrder([
                    { languageTag: "en" },
                    { languageTag: "nl" },
                    { languageTag: "de" }
                ])
            )
        ).toEqual(["nl", "en", "de"]);
    });

    it("ranks a regional tag by its language", () => {
        expect(
            tags(inPortalOrder([{ languageTag: "en-GB" }, { languageTag: "nl-NL" }]))
        ).toEqual(["nl-NL", "en-GB"]);
    });

    it("puts a language the portals do not offer last, in the realm's order", () => {
        expect(
            tags(
                inPortalOrder([
                    { languageTag: "fr" },
                    { languageTag: "de" },
                    { languageTag: "es" },
                    { languageTag: "nl" }
                ])
            )
        ).toEqual(["nl", "de", "fr", "es"]);
    });
});
