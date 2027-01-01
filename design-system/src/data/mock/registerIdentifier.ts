import type { FieldOption, IntakeCountry } from '..'
import { ValidationError } from '../api'
import type { Identifier } from '../types'

export type IdentifierUri = NonNullable<Identifier['identifierUri']>

/**
 * DE's full register-court table, as the intake descriptor serves it: every court and its code from the
 * service's `bris-court-codes.csv`, in the same order, with the `Amtsgericht ` label the backend puts on it.
 */
export const MOCK_REGISTER_COURTS: readonly FieldOption[] = [
  { value: 'Aachen', label: 'Amtsgericht Aachen', code: 'R3101' },
  { value: 'Amberg', label: 'Amtsgericht Amberg', code: 'D3101V' },
  { value: 'Ansbach', label: 'Amtsgericht Ansbach', code: 'D3201V' },
  { value: 'Arnsberg', label: 'Amtsgericht Arnsberg', code: 'R1901' },
  { value: 'Aschaffenburg', label: 'Amtsgericht Aschaffenburg', code: 'D4102V' },
  { value: 'Augsburg', label: 'Amtsgericht Augsburg', code: 'D2102V' },
  { value: 'Aurich', label: 'Amtsgericht Aurich', code: 'P3101' },
  { value: 'Bad Hersfeld', label: 'Amtsgericht Bad Hersfeld', code: 'M1305' },
  { value: 'Bad Homburg v. d. Höhe', label: 'Amtsgericht Bad Homburg v. d. Höhe', code: 'M1202' },
  { value: 'Bad Kreuznach', label: 'Amtsgericht Bad Kreuznach', code: 'T2101V' },
  { value: 'Bad Oeynhausen', label: 'Amtsgericht Bad Oeynhausen', code: 'R2108' },
  { value: 'Bamberg', label: 'Amtsgericht Bamberg', code: 'D4201V' },
  { value: 'Bayreuth', label: 'Amtsgericht Bayreuth', code: 'D4301V' },
  { value: 'Bielefeld', label: 'Amtsgericht Bielefeld', code: 'R2101' },
  { value: 'Bochum', label: 'Amtsgericht Bochum', code: 'R2201' },
  { value: 'Bonn', label: 'Amtsgericht Bonn', code: 'R3201' },
  { value: 'Braunschweig', label: 'Amtsgericht Braunschweig', code: 'P1103' },
  { value: 'Bremen', label: 'Amtsgericht Bremen', code: 'H1101' },
  { value: 'Charlottenburg', label: 'Amtsgericht Charlottenburg', code: 'F1103R' },
  { value: 'Chemnitz', label: 'Amtsgericht Chemnitz', code: 'U1206' },
  { value: 'Coburg', label: 'Amtsgericht Coburg', code: 'D4401V' },
  { value: 'Coesfeld', label: 'Amtsgericht Coesfeld', code: 'R2707' },
  { value: 'Cottbus', label: 'Amtsgericht Cottbus', code: 'G1103' },
  { value: 'Darmstadt', label: 'Amtsgericht Darmstadt', code: 'M1103' },
  { value: 'Deggendorf', label: 'Amtsgericht Deggendorf', code: 'D2201V' },
  { value: 'Dortmund', label: 'Amtsgericht Dortmund', code: 'R2402' },
  { value: 'Dresden', label: 'Amtsgericht Dresden', code: 'U1104' },
  { value: 'Duisburg', label: 'Amtsgericht Duisburg', code: 'R1202' },
  { value: 'Düren', label: 'Amtsgericht Düren', code: 'R3103' },
  { value: 'Düsseldorf', label: 'Amtsgericht Düsseldorf', code: 'R1101' },
  { value: 'Eschwege', label: 'Amtsgericht Eschwege', code: 'M1602' },
  { value: 'Essen', label: 'Amtsgericht Essen', code: 'R2503' },
  { value: 'Flensburg', label: 'Amtsgericht Flensburg', code: 'X1112R' },
  { value: 'Frankfurt (Oder)', label: 'Amtsgericht Frankfurt (Oder)', code: 'G1207' },
  { value: 'Frankfurt am Main', label: 'Amtsgericht Frankfurt am Main', code: 'M1201' },
  { value: 'Freiburg im Breisgau', label: 'Amtsgericht Freiburg im Breisgau', code: 'B8536' },
  { value: 'Friedberg (Hessen)', label: 'Amtsgericht Friedberg (Hessen)', code: 'M1405' },
  { value: 'Fritzlar', label: 'Amtsgericht Fritzlar', code: 'M1603' },
  { value: 'Fulda', label: 'Amtsgericht Fulda', code: 'M1301' },
  { value: 'Fürth', label: 'Amtsgericht Fürth', code: 'D3304V' },
  { value: 'Gelsenkirchen', label: 'Amtsgericht Gelsenkirchen', code: 'R2507' },
  { value: 'Gießen', label: 'Amtsgericht Gießen', code: 'M1406' },
  { value: 'Göttingen', label: 'Amtsgericht Göttingen', code: 'P2204' },
  { value: 'Gütersloh', label: 'Amtsgericht Gütersloh', code: 'R2103' },
  { value: 'Hagen', label: 'Amtsgericht Hagen', code: 'R2602' },
  { value: 'Hamburg', label: 'Amtsgericht Hamburg', code: 'K1101R' },
  { value: 'Hamm', label: 'Amtsgericht Hamm', code: 'R2404' },
  { value: 'Hanau', label: 'Amtsgericht Hanau', code: 'M1502' },
  { value: 'Hannover', label: 'Amtsgericht Hannover', code: 'P2305' },
  { value: 'Hildesheim', label: 'Amtsgericht Hildesheim', code: 'P2408' },
  { value: 'Hof', label: 'Amtsgericht Hof', code: 'D4501V' },
  { value: 'Ingolstadt', label: 'Amtsgericht Ingolstadt', code: 'D5701V' },
  { value: 'Iserlohn', label: 'Amtsgericht Iserlohn', code: 'R2604' },
  { value: 'Jena', label: 'Amtsgericht Jena', code: 'Y1206V' },
  { value: 'Kaiserslautern', label: 'Amtsgericht Kaiserslautern', code: 'T3201V' },
  { value: 'Kassel', label: 'Amtsgericht Kassel', code: 'M1607' },
  { value: 'Kempten (Allgäu)', label: 'Amtsgericht Kempten (Allgäu)', code: 'D2304V' },
  { value: 'Kiel', label: 'Amtsgericht Kiel', code: 'X1517R' },
  { value: 'Kleve', label: 'Amtsgericht Kleve', code: 'R1304' },
  { value: 'Koblenz', label: 'Amtsgericht Koblenz', code: 'T2210V' },
  { value: 'Korbach', label: 'Amtsgericht Korbach', code: 'M1608' },
  { value: 'Krefeld', label: 'Amtsgericht Krefeld', code: 'R1402' },
  { value: 'Köln', label: 'Amtsgericht Köln', code: 'R3306' },
  { value: 'Königstein im Taunus', label: 'Amtsgericht Königstein im Taunus', code: 'M1203' },
  { value: 'Landau in der Pfalz', label: 'Amtsgericht Landau in der Pfalz', code: 'T3304V' },
  { value: 'Landshut', label: 'Amtsgericht Landshut', code: 'D2404V' },
  { value: 'Leipzig', label: 'Amtsgericht Leipzig', code: 'U1308' },
  { value: 'Lemgo', label: 'Amtsgericht Lemgo', code: 'R2307' },
  { value: 'Limburg a. d. Lahn', label: 'Amtsgericht Limburg a. d. Lahn', code: 'M1706' },
  { value: 'Ludwigshafen am Rhein', label: 'Amtsgericht Ludwigshafen am Rhein', code: 'T3104V' },
  { value: 'Lübeck', label: 'Amtsgericht Lübeck', code: 'X1721R' },
  { value: 'Lüneburg', label: 'Amtsgericht Lüneburg', code: 'P2507' },
  { value: 'Mainz', label: 'Amtsgericht Mainz', code: 'T2304V' },
  { value: 'Mannheim', label: 'Amtsgericht Mannheim', code: 'B8535' },
  { value: 'Marburg', label: 'Amtsgericht Marburg', code: 'M1809' },
  { value: 'Memmingen', label: 'Amtsgericht Memmingen', code: 'D2505V' },
  { value: 'Montabaur', label: 'Amtsgericht Montabaur', code: 'T2214V' },
  { value: 'Mönchengladbach', label: 'Amtsgericht Mönchengladbach', code: 'R1504' },
  { value: 'München', label: 'Amtsgericht München', code: 'D2601V' },
  { value: 'Münster', label: 'Amtsgericht Münster', code: 'R2713' },
  { value: 'Neubrandenburg', label: 'Amtsgericht Neubrandenburg', code: 'N1105V' },
  { value: 'Neuruppin', label: 'Amtsgericht Neuruppin', code: 'G1309' },
  { value: 'Neuss', label: 'Amtsgericht Neuss', code: 'R1102' },
  { value: 'Nürnberg', label: 'Amtsgericht Nürnberg', code: 'D3310V' },
  { value: 'Offenbach am Main', label: 'Amtsgericht Offenbach am Main', code: 'M1114' },
  { value: 'Oldenburg (Oldenburg)', label: 'Amtsgericht Oldenburg (Oldenburg)', code: 'P3210' },
  { value: 'Osnabrück', label: 'Amtsgericht Osnabrück', code: 'P3313' },
  { value: 'Paderborn', label: 'Amtsgericht Paderborn', code: 'R2809' },
  { value: 'Passau', label: 'Amtsgericht Passau', code: 'D2803V' },
  { value: 'Pinneberg', label: 'Amtsgericht Pinneberg', code: 'X1321R' },
  { value: 'Potsdam', label: 'Amtsgericht Potsdam', code: 'G1312' },
  { value: 'Recklinghausen', label: 'Amtsgericht Recklinghausen', code: 'R2204' },
  { value: 'Regensburg', label: 'Amtsgericht Regensburg', code: 'D3410V' },
  { value: 'Rostock', label: 'Amtsgericht Rostock', code: 'N1206V' },
  { value: 'Saarbrücken', label: 'Amtsgericht Saarbrücken', code: 'V1109V' },
  { value: 'Schweinfurt', label: 'Amtsgericht Schweinfurt', code: 'D4608V' },
  { value: 'Schwerin', label: 'Amtsgericht Schwerin', code: 'N1308V' },
  { value: 'Siegburg', label: 'Amtsgericht Siegburg', code: 'R3208' },
  { value: 'Siegen', label: 'Amtsgericht Siegen', code: 'R2909' },
  { value: 'Stadthagen', label: 'Amtsgericht Stadthagen', code: 'P2106' },
  { value: 'Steinfurt', label: 'Amtsgericht Steinfurt', code: 'R2706' },
  { value: 'Stendal', label: 'Amtsgericht Stendal', code: 'W1215' },
  { value: 'Stralsund', label: 'Amtsgericht Stralsund', code: 'N1209V' },
  { value: 'Straubing', label: 'Amtsgericht Straubing', code: 'D3413V' },
  { value: 'Stuttgart', label: 'Amtsgericht Stuttgart', code: 'B8534' },
  { value: 'Tostedt', label: 'Amtsgericht Tostedt', code: 'P2613' },
  { value: 'Traunstein', label: 'Amtsgericht Traunstein', code: 'D2910V' },
  { value: 'Ulm', label: 'Amtsgericht Ulm', code: 'B8537' },
  { value: 'Walsrode', label: 'Amtsgericht Walsrode', code: 'P2716' },
  { value: 'Weiden i.d.OPf.', label: 'Amtsgericht Weiden i.d.OPf.', code: 'D3508V' },
  { value: 'Wetzlar', label: 'Amtsgericht Wetzlar', code: 'M1710' },
  { value: 'Wiesbaden', label: 'Amtsgericht Wiesbaden', code: 'M1906' },
  { value: 'Wittlich', label: 'Amtsgericht Wittlich', code: 'T2408V' },
  { value: 'Wuppertal', label: 'Amtsgericht Wuppertal', code: 'R1608' },
  { value: 'Würzburg', label: 'Amtsgericht Würzburg', code: 'D4708V' },
  { value: 'Zweibrücken', label: 'Amtsgericht Zweibrücken', code: 'T3403V' },
]

/**
 * The register identifier's parts, under the names every per-country intake and edit body gives them. A body
 * carries only its own country's names; a part it leaves out is `undefined`.
 */
export interface RegisterParts {
  readonly kvkNumber?: string | null
  readonly enterpriseNumber?: string | null
  readonly registerCourt?: string | null
  readonly registerType?: string | null
  readonly registerNumber?: string | null
}

/** The parts each country's register identifier is made of, in the order {@link registerIdentifierUri} reads them. */
const REGISTER_PARTS = {
  NL: ['kvkNumber'],
  BE: ['enterpriseNumber'],
  DE: ['registerCourt', 'registerType', 'registerNumber'],
} as const satisfies Record<IntakeCountry, readonly (keyof RegisterParts)[]>

/**
 * The identifier the service mints from a country's register parts: the KvK number, the Belgian enterprise
 * number without its dots, or the German EUID from the court's code, the register type and the number.
 */
export function registerIdentifierUri(country: IntakeCountry, parts: readonly string[]): IdentifierUri {
  const [first = '', registerType = '', registerNumber = ''] = parts
  switch (country) {
    case 'NL':
      return { scheme: { value: 'urn:iso6523:0106' }, value: first }
    case 'BE':
      return { scheme: { value: 'urn:iso6523:0208' }, value: first.replace(/\./g, '') }
    case 'DE': {
      const courtCode = MOCK_REGISTER_COURTS.find((court) => court.value === first)?.code ?? ''
      return { scheme: { value: 'urn:bdi:legal-id:euid' }, value: `DE${courtCode}.${registerType}${registerNumber}` }
    }
  }
}

/**
 * The identifier an intake or an edit mints, as the per-country DTO does: undefined when the body carries none,
 * and a 400 when it carries one it cannot mint — a blank part, or a German triple with a part missing — because
 * the identifier can be changed but never emptied.
 */
export function mintedRegisterIdentifier(country: IntakeCountry, body: RegisterParts): IdentifierUri | undefined {
  const parts = REGISTER_PARTS[country].map((name) => body[name])
  if (parts.every((part) => part === undefined || part === null)) return undefined
  const filled = parts.filter((part): part is string => !!part?.trim())
  if (filled.length < parts.length) {
    throw new ValidationError('Validation failed: the register identifier must not be empty')
  }
  return registerIdentifierUri(country, filled)
}
