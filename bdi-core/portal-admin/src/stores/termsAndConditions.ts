import { ref } from 'vue'
import { defineStore } from 'pinia'

import { onboardingDataSource, type TermsAndConditions, SessionExpiredError } from '@/data'

export const useTermsAndConditionsStore = defineStore('termsAndConditions', () => {
  const terms = ref<TermsAndConditions[]>([])
  const loaded = ref(false)
  /** Why the list or the last upload failed, as the caught error itself; the tab translates it through `errorMessage`. */
  const loadError = ref<unknown>(null)
  const uploadError = ref<unknown>(null)

  async function load(options?: { force?: boolean }) {
    if (loaded.value && !options?.force) return
    loadError.value = null
    try {
      terms.value = await onboardingDataSource.listTermsAndConditions()
      loaded.value = true
    } catch (error) {
      if (error instanceof SessionExpiredError) return
      loadError.value = error
    }
  }

  async function create(version: string, locale: string, file: File) {
    uploadError.value = null
    try {
      const created = await onboardingDataSource.createTermsAndConditions(version, locale, file)
      terms.value.unshift(created)
    } catch (error) {
      if (error instanceof SessionExpiredError) throw error
      uploadError.value = error
      throw error
    }
  }

  async function update(id: string, version: string) {
    const updated = await onboardingDataSource.updateTermsAndConditions(id, version)
    const index = terms.value.findIndex((t) => t.id === id)
    if (index !== -1) terms.value[index] = updated
  }

  async function setCurrent(id: string) {
    await onboardingDataSource.setCurrentTermsAndConditions(id)
    const match = terms.value.find((t) => t.id === id)
    if (match) {
      terms.value.filter((t) => t.locale === match.locale).forEach((t) => (t.isCurrent = false))
      match.isCurrent = true
    }
  }

  return {
    terms,
    loaded,
    loadError,
    uploadError,
    load,
    create,
    update,
    setCurrent,
  }
})
