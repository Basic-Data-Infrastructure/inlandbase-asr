import type { Evidence, OnboardingRequest } from '@/data'

/** The address as the applicant entered it, on one line: street and number, then postcode and city. */
export function enteredAddress(request: Pick<OnboardingRequest, 'street' | 'houseNumber' | 'addition' | 'postalCode' | 'city'>): string {
  const street = [request.street, [request.houseNumber, request.addition].filter(Boolean).join('')]
    .filter(Boolean)
    .join(' ')
  const place = [request.postalCode, request.city].filter(Boolean).join(' ')
  return [street, place].filter(Boolean).join(', ')
}

/** The address the register returned, from the live register extract; empty when there is none, or only a file. */
export function registerAddress(documents: readonly Evidence[]): string {
  const extract = documents.find((evidence) => evidence.type === 'RegisterExtract' && !evidence.supersededAt)
  const details = (extract?.details ?? {}) as { address?: string; documentId?: string }
  return details.documentId ? '' : (details.address ?? '')
}

const normalise = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '')

/**
 * Whether the register's address differs from the one entered, ignoring case, spacing and punctuation. Information
 * only: it blocks nothing, the administrator weighs it. No backend check compares the two yet, so the review flags it
 * itself, on the row and in the header.
 */
export function addressDiffers(
  request: Pick<OnboardingRequest, 'street' | 'houseNumber' | 'addition' | 'postalCode' | 'city'>,
  documents: readonly Evidence[],
): boolean {
  const entered = enteredAddress(request)
  const register = registerAddress(documents)
  return !!entered && !!register && normalise(entered) !== normalise(register)
}
