/**
 * A Keycloak organisation name split into what a person picks by and what tells two of them apart.
 *
 * @implNote The ASR mints the name once, at admission, as the legal name followed by the primary register
 * identifier in brackets (TDR-CORE-0054): `North Sea Logistics B.V. (KvK 12345678)`, `Nordwind Fracht GmbH (Hamburg
 * HRB 88221)`. Keycloak keeps it as one unique string; the picker splits it back to show the identifier on a
 * line of its own.
 */
export interface OrganizationName {
    readonly legalName: string;
    /** The register identifier the name ends in, without its brackets; absent when the name ends in none. */
    readonly identifier?: string;
}

/** Text that may hold one bracketed part of its own, as a court name does: `Frankfurt (Oder)`. */
const TEXT = String.raw`(?:[^()]|\([^()]*\))+`;

/** A German register type and its number, with Berlin's optional letter: `HRB 88221`, `HRB 247469 B`. */
const ENTRY = String.raw`(?:HRA|HRB|GnR|PR|VR|GsR) \d+(?: [A-Z])?`;

/**
 * The bracketed tail the ASR appends. Only a register label counts, so a legal name that itself ends in brackets
 * ("… (handelend onder de naam Rijnmond Cargo Services)") stays whole. Three shapes:
 * - a scheme prefix and its value, as the backend's scheme display writes it: `KvK 12345678`, `EUID DEK1101R.HRB12345`;
 * - a German entry, court first (the proposed label): `Hamburg HRB 88221`, `Frankfurt (Oder) HRA 1234`;
 * - a German entry, court last (the label option still on the table): `HRB 88221 · Amtsgericht Hamburg`.
 */
const IDENTIFIER_SUFFIX = new RegExp(
    String.raw`^(.*\S)\s+\(((?:KvK|KBO|EUID|LEI|EORI|VAT|RSIN) [^()]+|${TEXT} ${ENTRY}|${ENTRY}(?:,| ·) ${TEXT})\)$`
);

export function splitOrganizationName(name: string): OrganizationName {
    const match = IDENTIFIER_SUFFIX.exec(name);
    return match ? { legalName: match[1], identifier: match[2] } : { legalName: name };
}
