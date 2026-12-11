import type { RegistrationCountryCode } from '@/lib/registrationCountries'

export const REGISTRATION_INTAKE_ENDPOINTS: Record<RegistrationCountryCode, string> = {
  NL: '/api/v1/onboarding/ctn-nl',
  DE: '/api/v1/onboarding/ctn-de',
  BE: '/api/v1/onboarding/ctn-be',
}