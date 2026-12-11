import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'

import { createParticipantPortalRoutes } from '@basic-data-infrastructure/participant-portal/routes'

describe('participant portal package routes', () => {
  it('lets an association configure intake routes, screens, and error branding', async () => {
    const RegisterView = defineComponent({})
    const ErrorView = defineComponent({})
    const Screen = defineComponent({})
    const routes = createParticipantPortalRoutes(
      {
        register: RegisterView,
        signingIn: Screen,
        myRequests: Screen,
        myRequestDetails: Screen,
        applicationWizard: Screen,
        participantOverview: Screen,
        participantProfile: Screen,
        participantSystems: Screen,
        systemDetail: Screen,
        error: ErrorView,
      },
      {
        countryCodes: ['be'],
        defaultCountry: 'be',
        errorPath: '/error',
        errorBrandKey: 'brand.participantName',
      },
    )
    const router = createRouter({ history: createMemoryHistory(), routes })

    await router.push('/')
    expect(router.currentRoute.value.name).toBe('landing')
    expect(router.currentRoute.value.matched[0]?.components?.default).toBe(RegisterView)
    expect(router.currentRoute.value.matched[0]?.props.default).toEqual({ country: 'be' })

    await router.push('/register/be')
    expect(router.currentRoute.value.name).toBe('register')

    await router.push('/register/nl')
    expect(router.currentRoute.value.name).toBe('not-found')

    expect(routes.find((route) => route.name === 'app-error')?.props).toEqual({
      kind: 'error',
      brand: 'brand.participantName',
    })
  })
})