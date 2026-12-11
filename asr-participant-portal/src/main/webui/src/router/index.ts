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
