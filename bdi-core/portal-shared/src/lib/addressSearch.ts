/**
 * Address search for the address field: the applicant types a postcode and house number, or a street, and picks the
 * address from a list, as on a webshop.
 *
 * @implNote No address provider is chosen yet, so this searches a fixed list of example addresses in the four intake
 * countries. A provider replaces {@link searchAddresses}; the field and its callers stay as they are.
 */

/** An address in the five parts the register stores. */
export interface Address {
  street: string
  houseNumber: string
  addition: string
  postalCode: string
  city: string
}

/** One suggestion in the list: the address, and its two display lines. */
export interface AddressSuggestion {
  readonly address: Address
  /** Street, number and addition: the bold first part of a row. */
  readonly main: string
  /** Postcode and city: the grey second part. */
  readonly secondary: string
  /** The whole address on one line, as the field shows it once picked. */
  readonly label: string
}

export type AddressCountry = 'NL' | 'BE' | 'DE' | 'CH'

const EXAMPLES: Record<AddressCountry, readonly Address[]> = {
  NL: [
    ['Wilhelminakade', '909', '', '3072 AP', 'Rotterdam'],
    ['Wilhelminakade', '1', '', '3072 AP', 'Rotterdam'],
    ['Wilhelminaplein', '25', '', '3072 DE', 'Rotterdam'],
    ['Coolsingel', '40', '', '3011 AD', 'Rotterdam'],
    ['Coolsingel', '40', 'A', '3011 AD', 'Rotterdam'],
    ['Coolsingel', '42', '', '3011 AD', 'Rotterdam'],
    ['Stationsplein', '1', '', '3013 AJ', 'Rotterdam'],
    ['Waalhaven Zuidzijde', '19', '', '3089 JH', 'Rotterdam'],
    ['Damrak', '1', '', '1012 LG', 'Amsterdam'],
    ['Stationsplein', '15', '', '1012 AB', 'Amsterdam'],
    ['Prins Hendrikkade', '108', '', '1011 AK', 'Amsterdam'],
    ['Bolwerk', '10', '', '5509 MH', 'Veldhoven'],
    ['Industrieweg', '12', '', '6541 TW', 'Nijmegen'],
  ].map(toAddress),
  BE: [
    ['Kattendijkdok-Westkaai', '104', '', '2000', 'Antwerpen'],
    ['Zaha Hadidplein', '1', '', '2030', 'Antwerpen'],
    ['Meir', '50', '', '2000', 'Antwerpen'],
    ['Rue de la Loi', '16', '', '1000', 'Bruxelles'],
    ['Havenlaan', '86', 'C', '1000', 'Brussel'],
  ].map(toAddress),
  DE: [
    ['Am Sandtorkai', '50', '', '20457', 'Hamburg'],
    ['Am Sandtorkai', '54', '', '20457', 'Hamburg'],
    ['Bei St. Annen', '1', '', '20457', 'Hamburg'],
    ['Friedrichstraße', '43', '', '10117', 'Berlin'],
    ['Hafenstraße', '9', '', '47119', 'Duisburg'],
  ].map(toAddress),
  CH: [
    ['Bahnhofstrasse', '10', '', '8001', 'Zürich'],
    ['Bahnhofstrasse', '45', '', '8001', 'Zürich'],
    ['Hochbergerstrasse', '160', '', '4057', 'Basel'],
    ['Rue du Rhône', '42', '', '1204', 'Genève'],
  ].map(toAddress),
}

function toAddress([street, houseNumber, addition, postalCode, city]: string[]): Address {
  return { street, houseNumber, addition, postalCode, city }
}

/** Street, number and addition, as a row's first part shows them: "Coolsingel 40 A". */
export function addressMain(a: Address): string {
  return [a.street, a.houseNumber, a.addition].filter(Boolean).join(' ')
}

/** The whole address on one line: "Coolsingel 40 A, 3011 AD Rotterdam"; empty when nothing is filled in. */
export function formatAddress(a: Address): string {
  const main = addressMain(a)
  const place = [a.postalCode, a.city].filter(Boolean).join(' ')
  return [main, place].filter(Boolean).join(', ')
}

/** Whether all the required parts are there (the addition is optional). */
export function isCompleteAddress(a: Address): boolean {
  return [a.street, a.houseNumber, a.postalCode, a.city].every((part) => part.trim() !== '')
}

export function toSuggestion(address: Address): AddressSuggestion {
  return {
    address,
    main: addressMain(address),
    secondary: [address.postalCode, address.city].filter(Boolean).join(' '),
    label: formatAddress(address),
  }
}

const normalise = (text: string): string => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')

/**
 * The addresses that match every word typed, best first: a postcode typed with or without its space matches, so
 * "3011ad 40" finds Coolsingel 40.
 */
export function searchAddresses(query: string, country: string, limit = 5): AddressSuggestion[] {
  const words = normalise(query).split(/[\s,]+/).filter(Boolean)
  if (words.length === 0) return []
  const list = EXAMPLES[country as AddressCountry] ?? []
  return list
    .filter((address) => {
      const haystack = normalise(
        `${formatAddress(address)} ${address.postalCode.replace(/\s/g, '')}`,
      )
      return words.every((word) => haystack.includes(word))
    })
    .slice(0, limit)
    .map(toSuggestion)
}
