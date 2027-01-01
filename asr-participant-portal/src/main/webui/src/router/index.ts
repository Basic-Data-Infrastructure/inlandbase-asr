import {
  createRouter,
  createWebHistory,
  type Router,
  type RouteRecordRaw,
} from 'vue-router'

import { installParticipantPortalAuthGuard } from '@basic-data-infrastructure/participant-portal/authGuard'
import { createParticipantPortalRoutes } from '@basic-data-infrastructure/participant-portal/routes'
import AppErrorView from '@/views/AppErrorView.vue'
import SigningInView from '@/views/SigningInView.vue'
import RegisterView from '@/views/public/RegisterView.vue'
import MyRequestsView from '@/views/applicant/MyRequestsView.vue'
import MyRequestDetailsView from '@/views/applicant/MyRequestDetailsView.vue'
import ApplicationWizardView from '@/views/applicant/wizard/ApplicationWizardView.vue'
import ParticipantOverviewView from '@/views/participant/ParticipantOverviewView.vue'
import ParticipantProfileView from '@/views/participant/ParticipantProfileView.vue'
import ParticipantSystemsView from '@/views/participant/ParticipantSystemsView.vue'
import SystemDetailView from '@/views/participant/SystemDetailView.vue'
import ParticipantUsersView from '@/views/participant/ParticipantUsersView.vue'
import NoAccessView from '@/views/NoAccessView.vue'
import { APP_ERROR_PATH } from '@/router/paths'
import { useParticipantsStore } from '@/stores/participants'
export type { Layout } from '@basic-data-infrastructure/participant-portal/routes'

/** Exported for test routers; association screens and branded copy stay app-owned. */
export const routes: RouteRecordRaw[] = createParticipantPortalRoutes(
  {
    register: RegisterView,
    signingIn: SigningInView,
    myRequests: MyRequestsView,
    myRequestDetails: MyRequestDetailsView,
    applicationWizard: ApplicationWizardView,
    participantOverview: ParticipantOverviewView,
    participantProfile: ParticipantProfileView,
    participantSystems: ParticipantSystemsView,
    systemDetail: SystemDetailView,
    error: AppErrorView,
  },
  {
    countryCodes: ['nl', 'de', 'be'],
    defaultCountry: 'nl',
    errorPath: APP_ERROR_PATH,
    errorBrandKey: 'applicant.brand',
    extensionRoutes: [
      {
        path: '/participant/users/:participantId?',
        name: 'participant-users',
        component: ParticipantUsersView,
        props: true,
        meta: { layout: 'participant', screenName: 'Users' },
      },
      {
        // A participant admin deactivated the caller's access to this participant: the org switcher and sign-in lead here
        // (backend ask: the participant list says which ones).
        path: '/no-access/:participantId?',
        name: 'no-access',
        component: NoAccessView,
        props: true,
        meta: { bare: true, screenName: 'No access' },
      },
      {
        // An invited signatory's link that was withdrawn (the requestor chose someone else): the link check sends them here (backend ask).
        path: '/invitation-ended',
        name: 'invitation-ended',
        component: AppErrorView,
        props: { kind: 'invitation-ended', brand: 'applicant.brand' },
        meta: { bare: true, screenName: 'Invitation ended' },
      },
      {
        // An invited signatory's link that ran out: they can ask for a new link to the same address (backend ask).
        path: '/invitation-expired',
        name: 'invitation-expired',
        component: AppErrorView,
        props: { kind: 'invitation-expired', brand: 'applicant.brand' },
        meta: { bare: true, screenName: 'Invitation expired' },
      },
      {
        // A colleague's invitation link that expired, was revoked or was replaced: only the participant admin sends a new
        // one, so the page offers no new link (the link check sends them here, backend ask).
        path: '/user-invitation-ended',
        name: 'user-invitation-ended',
        component: AppErrorView,
        props: { kind: 'user-invitation-ended', brand: 'applicant.brand' },
        meta: { bare: true, screenName: 'User invitation ended' },
      },
    ],
  },
)

export function installAuthGuard(router: Router): void {
  installParticipantPortalAuthGuard(router, () => {
    const participants = useParticipantsStore()
    return {
      loaded: participants.status === 'ready',
      soleParticipantId: participants.soleParticipantId,
    }
  }, APP_ERROR_PATH)
}

export const router = createRouter({
  // '/' in the product; /mock/<portal>/ in the hosted mock build (tools/design-preview).
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

installAuthGuard(router)
