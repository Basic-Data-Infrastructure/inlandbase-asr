import { describe, expect, it } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { defineComponent } from 'vue'

import { createAdminPortalRoutes } from '@basic-data-infrastructure/admin-portal/routes'
import { routes } from '@/router'

// The admin portal's route table (ADR-00033): only the admin space, under the
// /admin prefix it had in the single portal app.
describe('admin portal routes', () => {
  it('sends the bare root to the dashboard', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })

    await router.push('/')

    expect(router.currentRoute.value.name).toBe('admin-dashboard')
  })

  it('renders every named route inside the admin shell, except the bare terminal cards', () => {
    const framed = routes.filter((route) => route.name && !route.meta?.bare)

    expect(framed.length).toBeGreaterThan(0)
    expect(framed.every((route) => route.meta?.layout === 'admin')).toBe(true)
  })

  // A caller without association-admin gets AdminShell's no-access card, whatever the route.
  it('has no forbidden route: access is decided by the shell, not the URL', () => {
    expect(routes.some((route) => String(route.name ?? '').includes('forbidden'))).toBe(false)
  })

  it('carries none of the participant portal routes', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })

    for (const path of ['/my-requests', '/participant', '/register/nl', '/home']) {
      await router.push(path)
      expect(router.currentRoute.value.name, path).toBe('not-found')
    }
  })

  it('lets an association provide its own screens and error branding', () => {
    const participantDetail = defineComponent({})
    const ErrorView = defineComponent({})
    const screens = defineComponent({})
    const packageRoutes = createAdminPortalRoutes(
      {
        dashboard: screens,
        requests: screens,
        newRequest: screens,
        requestDetails: screens,
        users: screens,
        participants: screens,
        participantDetail,
        systems: screens,
        settings: screens,
        error: ErrorView,
      },
      { errorPath: '/error', errorBrandKey: 'brand.adminName' },
    )

    expect(packageRoutes.find((route) => route.name === 'admin-participant-detail')?.component).toBe(
      participantDetail,
    )
    expect(packageRoutes.find((route) => route.name === 'app-error')?.props).toEqual({
      kind: 'error',
      brand: 'brand.adminName',
    })
  })
})
