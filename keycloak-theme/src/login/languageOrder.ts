/**
 * The portals' language order (portal-shared LOCALE_OPTIONS): Nederlands, English, Deutsch. A copy,
 * because that module imports Vue; languageOrder.test.ts fails when the two drift apart.
 */
export const PORTAL_LANGUAGE_ORDER = ["nl", "en", "de"];

/**
 * The login's languages in the portals' order, so the language menu looks the same on both sides
 * of the login. The realm's `supportedLocales` lists them en/nl/de. A language the portals do not
 * offer goes last, in the order the realm gave.
 */
export function inPortalOrder<T extends { languageTag: string }>(
    languages: readonly T[]
): T[] {
    return [...languages].sort(
        (a, b) => languageRank(a.languageTag) - languageRank(b.languageTag)
    );
}

function languageRank(languageTag: string): number {
    const rank = PORTAL_LANGUAGE_ORDER.indexOf(languageTag.split("-")[0]);
    return rank === -1 ? PORTAL_LANGUAGE_ORDER.length : rank;
}
