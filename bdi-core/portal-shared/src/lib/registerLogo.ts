import kboLogo from '../assets/logos/kbo.svg'
import kvkLogo from '../assets/logos/kvk.svg'

/** The national business register's own logo per country, so the extract's source is recognised at a glance. */
const REGISTER_LOGOS: Readonly<Record<string, string>> = {
  NL: kvkLogo,
  BE: kboLogo,
}

/** The register logo for a country, or undefined so the card falls back to its drawing. */
export function registerLogo(countryCode: string | null | undefined): string | undefined {
  return countryCode ? REGISTER_LOGOS[countryCode] : undefined
}
