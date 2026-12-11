import { computed, type ComputedRef } from 'vue'
import { storeToRefs } from 'pinia'

import { useAuthStore } from '@/stores/auth'

/**
 * The signed-in address, shown read-only as the applicant's contact email on
 * Step 1 and in the Step 3 summary. It is display only, never a field the
 * request saves; empty when no address is known.
 */
export function useContactEmail(): ComputedRef<string> {
  const { user } = storeToRefs(useAuthStore())
  return computed(() => user.value?.email?.trim() || '')
}
