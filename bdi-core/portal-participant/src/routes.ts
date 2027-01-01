import type { Component } from 'vue'
import type { RouteRecordRaw } from 'vue-router'

export type Layout = 'public' | 'applicant' | 'participant'

declare module 'vue-router' {
  interface RouteMeta {
    layout?: Layout
    /** The terminal cards and the dispatch hop render bare — no shell chrome at all. */
    bare?: boolean
    /**
     * The screen's one name, shown in the mock toolbar and used in Jira, test notes and conversation. Written only
     * on the route; how a name is chosen: `portal-shared/design/DESIGN.md` § Names.
     */
    screenName?: string
    /** A route that hands over to another at once and paints no screen of its own, so it has no screen name. */
    hop?: boolean
  }
}

export interface ParticipantPortalScreens {
  register: Component
  signingIn: Component
  myRequests: Component
  myRequestDetails: Component
  applicationWizard: Component
  participantOverview: Component
  participantProfile: Component
  participantSystems: Component
  systemDetail: Component
  error: Component
}

export interface ParticipantPortalRouteOptions {
  countryCodes: readonly string[]
  defaultCountry: string
  errorPath: string
  errorBrandKey: string
  extensionRoutes?: RouteRecordRaw[]
}

/** Create the standard participant route table with association-owned page components. */
export function createParticipantPortalRoutes(
  screens: ParticipantPortalScreens,
  options: ParticipantPortalRouteOptions,
): RouteRecordRaw[] {
  const countryCodes = [...new Set(options.countryCodes)]
  if (countryCodes.length === 0 || countryCodes.some((code) => !/^[a-z]{2}$/.test(code))) {
    throw new Error('Participant portal countryCodes must contain lowercase two-letter codes')
  }
  if (!countryCodes.includes(options.defaultCountry)) {
    throw new Error('Participant portal defaultCountry must be one of countryCodes')
  }

  const countryPattern = countryCodes.join('|')

  return [
    { path: '/', name: 'landing', component: screens.register, props: { country: options.defaultCountry }, meta: { layout: 'public', screenName: 'Public register' } },
    {
      path: `/register/:country(${countryPattern})`,
      name: 'register',
      component: screens.register,
      props: true,
      meta: { layout: 'public' },
    },
    {
      path: '/home',
      name: 'home',
      component: screens.signingIn,
      meta: { bare: true, hop: true },
    },
    {
      path: '/my-requests',
      name: 'my-requests',
      component: screens.myRequests,
      meta: { layout: 'applicant', screenName: 'My requests' },
    },
    {
      path: '/my-requests/apply',
      name: 'my-request-apply',
      component: screens.applicationWizard,
      props: (route) => ({
        id: route.query.requestId,
        stepParam: route.query.step,
        stepUpOutcome: route.query.stepup,
        // MOCK DESIGN: the invited signatory opens the same request. The BFF will say who the viewer is on the
        // request (backend ask); the mock carries it in the query, as it does the step-up outcome.
        asSignatory: route.query.as === 'signatory',
        // The requestor confirmed "Ik teken zelf" on the status page: Step 2 opens with the switch already made.
        signSelf: route.query.signatory === 'self',
      }),
      meta: { layout: 'applicant', screenName: 'Request wizard' },
    },
    {
      path: '/my-requests/:id',
      name: 'my-request-details',
      component: screens.myRequestDetails,
      props: true,
      meta: { layout: 'applicant', screenName: 'My request details' },
    },
    {
      path: '/participant',
      name: 'participant-overview',
      component: screens.participantOverview,
      meta: { layout: 'participant', screenName: 'Overview' },
    },
    {
      path: '/participant/profile/:participantId?',
      name: 'participant-profile',
      component: screens.participantProfile,
      props: true,
      meta: { layout: 'participant', screenName: 'My organisation' },
    },
    {
      path: '/participant/systems/:participantId?',
      name: 'participant-systems',
      component: screens.participantSystems,
      props: true,
      meta: { layout: 'participant', screenName: 'My systems' },
    },
    {
      path: '/participant/systems/detail/:systemId',
      name: 'system-detail',
      component: screens.systemDetail,
      props: true,
      meta: { layout: 'participant', screenName: 'System details' },
    },
    ...(options.extensionRoutes ?? []),
    {
      path: options.errorPath,
      name: 'app-error',
      component: screens.error,
      props: { kind: 'error', brand: options.errorBrandKey },
      meta: { bare: true, screenName: 'Error page' },
    },
    {
      path: '/:pathMatch(.*)*',
      name: 'not-found',
      component: screens.error,
      props: { kind: 'not-found', brand: options.errorBrandKey },
      meta: { bare: true, screenName: 'Page not found' },
    },
  ]
}