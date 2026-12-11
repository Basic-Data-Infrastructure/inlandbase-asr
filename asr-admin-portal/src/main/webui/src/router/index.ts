import { createRouter, createWebHistory, type Router, type RouteRecordRaw } from 'vue-router'

import { createAdminPortalRoutes } from '@basic-data-infrastructure/admin-portal/routes'
import DashboardView from '@/views/admin/DashboardView.vue'
import RequestsListView from '@/views/admin/RequestsListView.vue'
import RequestDetailsView from '@/views/admin/RequestDetailsView.vue'
import NewRequestView from '@/views/admin/NewRequestView.vue'
import SettingsView from '@/views/admin/SettingsView.vue'
import UsersView from '@/views/admin/UsersView.vue'
import ParticipantsListView from '@/views/admin/ParticipantsListView.vue'
import ParticipantDetailView from '@/views/admin/ParticipantDetailView.vue'
import SystemsListView from '@/views/admin/SystemsListView.vue'
import AppErrorView from '@/views/AppErrorView.vue'
import { APP_ERROR_PATH } from '@/router/paths'

export type { Layout } from '@basic-data-infrastructure/admin-portal/routes'

export const routes: RouteRecordRaw[] = createAdminPortalRoutes(
  {
    dashboard: DashboardView,
    requests: RequestsListView,
    requestDetails: RequestDetailsView,
    newRequest: NewRequestView,
    settings: SettingsView,
    users: UsersView,
    participants: ParticipantsListView,
    participantDetail: ParticipantDetailView,
    systems: SystemsListView,
    error: AppErrorView,
  },
  { errorPath: APP_ERROR_PATH, errorBrandKey: 'adminNav.title' },
)

/** A failed navigation otherwise ends silently; at minimum it reaches the console. */
export function installNavigationErrorLogging(router: Router): void {
  router.onError((error) => {
    console.error('Navigation failed', error)
  })
}

export const router = createRouter({
  // '/' in the product; /mock/<portal>/ in the hosted mock build (tools/design-preview).
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
})

installNavigationErrorLogging(router)
