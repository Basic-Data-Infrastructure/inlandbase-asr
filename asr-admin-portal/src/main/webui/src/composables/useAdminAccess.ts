import { computed, type ComputedRef } from 'vue'

import { useAuthStore } from '@/stores/auth'

/** The role asr-service honours for administration, and only on Admin Realm tokens (ADR-00033). */
export const ASSOCIATION_ADMIN_ROLE = 'association-admin'

/**
 * Where the signed-in caller stands in the admin portal:
 *   - `pending`   — the identity is not known yet (or there is none, and a re-login is on its way);
 *   - `admin`     — the caller holds association-admin;
 *   - `no-access` — signed in to the Admin Realm without the role.
 *
 * The Admin Realm grants the role per account rather than as a default role, so `no-access` is a
 * real case, not a hypothetical one: every admin endpoint would refuse such a caller.
 */
export type AdminAccess = 'pending' | 'admin' | 'no-access'

export function useAdminAccess(): ComputedRef<AdminAccess> {
  const auth = useAuthStore()
  return computed(() => {
    if (auth.status !== 'authenticated') return 'pending'
    return auth.user?.roles?.includes(ASSOCIATION_ADMIN_ROLE) ? 'admin' : 'no-access'
  })
}
