import { beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { createPinia, setActivePinia } from 'pinia'

import { routes } from '@/router'
import { i18n } from '@/i18n'

/**
 * COMP-804: pins that the register form's blur-time tier and its submit summary
 * read ONE rule per field — `registrationFieldSpecs`' own `formatError` — rather
 * than each re-encoding the constraint.
 *
 * The proof is a substituted rule: this file mocks the module so `legalName`'s
 * `formatError` yields a sentinel sentence no re-encoded copy could produce, and
 * asserts that sentence shows up in BOTH the inline blur message and the summary
 * entry. A view that kept its own length check would show its own sentence on
 * blur and only the sentinel in the summary — exactly the drift this ticket ends.
 *
 * It lives in its own file because the module mock is file-scoped: substituting
 * the real cap would falsify most of `RegisterView.spec.ts`, which fills names
 * the sentinel rule rejects.
 */

/**
 * A key that exists in no catalog, so it names nothing but this test. vue-i18n
 * echoes an unknown key back, which is all the assertions need: the sentence
 * shown can then only have come from the substituted rule below, and — unlike a
 * borrowed production key such as `common.errors.emailDomainMissing` — it cannot
 * start meaning something real and quietly stop discriminating.
 *
 * Deliberately NOT added to the locale catalogs: localeKeyParity.spec.ts would
 * then require it in all three, putting a test fixture in the shipped bundles.
 */
const SENTINEL_KEY = 'test.sentinel.substitutedLegalNameRule'

vi.mock('@/data/publicIntake', () => ({ submitRegistration: vi.fn() }))
vi.mock('@/auth', () => ({
  reauthenticate: vi.fn(),
  fetchCurrentUser: vi.fn().mockResolvedValue('unauthenticated'),
  updateLocale: vi.fn(),
}))
vi.mock('@/lib/registrationCountries', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/registrationCountries')>()
  return {
    ...actual,
    registrationFieldSpecs: (
      config: Parameters<typeof actual.registrationFieldSpecs>[0],
      values: Parameters<typeof actual.registrationFieldSpecs>[1],
    ) =>
      actual.registrationFieldSpecs(config, values).map((spec) =>
        spec.name === 'legalName'
          ? {
              ...spec,
              // Substituted rule: any name longer than three characters is "wrong".
              // The key is SENTINEL_KEY, repeated verbatim: vi.mock factories are
              // hoisted above every const in this file, so the binding is not in
              // scope here. Keep the two literals in step.
              formatError: (value: string) =>
                value.length > 3 ? { key: 'test.sentinel.substitutedLegalNameRule' } : undefined,
            }
          : spec,
      ),
  }
})

let router: Router

async function mountAt(path: string): Promise<VueWrapper> {
  router.push(path)
  await router.isReady()
  const wrapper = mount(
    { template: '<router-view />' },
    { attachTo: document.body, global: { plugins: [router, i18n] } },
  )
  await flushPromises()
  return wrapper
}

describe('RegisterView validation rules come from registrationFieldSpecs', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
    // SENTINEL_KEY is absent from every catalog on purpose; without this each
    // render of it prints an intlify "key not found" warning that reads like a
    // real missing translation.
    i18n.global.missingWarn = false
    i18n.global.fallbackWarn = false
    document.body.innerHTML = ''
  })

  it('shows the spec rule on blur, not a re-encoded copy of the length cap', async () => {
    const wrapper = await mountAt('/register/nl')
    const sentinel = i18n.global.t(SENTINEL_KEY)

    const legalNameField = wrapper.find('[data-testid="field-legalName"]')
    await legalNameField.setValue('Acme Logistics B.V.')
    await legalNameField.trigger('blur')

    expect(wrapper.find('[data-testid="error-legalName"]').text()).toBe(sentinel)
  })

  it('shows that same one rule in the submit summary, so the two tiers cannot drift', async () => {
    const wrapper = await mountAt('/register/nl')
    const sentinel = i18n.global.t(SENTINEL_KEY)

    const legalNameField = wrapper.find('[data-testid="field-legalName"]')
    await legalNameField.setValue('Acme Logistics B.V.')
    await legalNameField.trigger('blur')
    const blurMessage = wrapper.find('[data-testid="error-legalName"]').text()

    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const summary = wrapper.find('[data-testid="summary-legalName"]').text()
    expect(summary).toContain(sentinel)
    expect(summary).toContain(blurMessage)
  })

  it('clears the spec-sourced blur message once the value satisfies the rule', async () => {
    const wrapper = await mountAt('/register/nl')

    const legalNameField = wrapper.find('[data-testid="field-legalName"]')
    await legalNameField.setValue('Acme Logistics B.V.')
    await legalNameField.trigger('blur')
    expect(wrapper.find('[data-testid="error-legalName"]').exists()).toBe(true)

    await legalNameField.setValue('Ltd')
    await legalNameField.trigger('blur')

    expect(wrapper.find('[data-testid="error-legalName"]').exists()).toBe(false)
  })
})
