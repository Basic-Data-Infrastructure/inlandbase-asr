import { computed, type ComputedRef } from 'vue'

import type { OnboardingRequest } from '@/data'
import { useMyRequestsStore } from '@/stores/myRequests'
import { useParticipantsStore } from '@/stores/participants'

/**
 * One entry of the participant sidebar. `labelKey` rather than a rendered label
 * so the entry stays locale-agnostic and the shell does the translating; the
 * builder is a pure decision, not a presentation step.
 */
export interface SidebarEntry {
  key: 'overview' | 'profile' | 'systems' | 'users'
  labelKey: string
  /** Which glyph the entry shows before its label. */
  icon: 'overview' | 'organisation' | 'systems' | 'users'
  to: string
  testId: string
  /** The route names on which the entry reads as the current section. */
  activeRouteNames: readonly string[]
}

/** The Requests icon in the topbar, and whether a request awaits the applicant's answer. */
export interface RequestsEntry {
  labelKey: string
  to: string
  testId: string
  dot: boolean
}

/** What the signed-in shell shows, decided from what the caller holds and nothing else. */
export interface ShellNav {
  /** Whether the participant sidebar is rendered at all. */
  showSidebar: boolean
  sidebarEntries: readonly SidebarEntry[]
  requests: RequestsEntry
}

/** What {@link buildNavEntries} decides from. */
export interface NavEntryInput {
  /** Activated participants the caller holds. */
  participantCount: number
  /** Requests that wait for the applicant, see {@link awaitsApplicantAnswer}. */
  awaitingAnswerCount: number
}

const SIDEBAR_ENTRIES: readonly SidebarEntry[] = [
  {
    key: 'overview',
    labelKey: 'participant.nav.overview',
    icon: 'overview',
    to: '/participant',
    testId: 'participant-nav-overview',
    activeRouteNames: ['participant-overview'],
  },
  {
    key: 'profile',
    labelKey: 'participant.nav.profile',
    icon: 'organisation',
    to: '/participant/profile',
    testId: 'participant-nav-profile',
    activeRouteNames: ['participant-profile'],
  },
  {
    key: 'systems',
    labelKey: 'participant.nav.systems',
    icon: 'systems',
    to: '/participant/systems',
    testId: 'participant-nav-systems',
    // System detail is still inside the systems section.
    activeRouteNames: ['participant-systems', 'system-detail'],
  },
  {
    key: 'users',
    labelKey: 'participant.nav.users',
    icon: 'users',
    to: '/participant/users',
    testId: 'participant-nav-users',
    activeRouteNames: ['participant-users'],
  },
]

/**
 * Whether the applicant has to act on `request`: it was sent back to them, or it
 * was filed against their claimed account and waits for them to confirm or
 * decline it. A request that is in progress or under review waits for someone
 * else.
 */
export function awaitsApplicantAnswer(request: OnboardingRequest): boolean {
  return request.status === 'SentBack' || request.awaitingHolderConfirmation === true
}

/**
 * The shell's frame for a caller.
 *
 * Every caller gets the Requests icon, because a request may exist before any
 * organisation does. Only a caller who holds an accepted organisation gets the
 * participant sidebar: an organisation-scoped entry has nothing to point at
 * for anyone else.
 */
export function buildNavEntries({ participantCount, awaitingAnswerCount }: NavEntryInput): ShellNav {
  const showSidebar = participantCount >= 1
  return {
    showSidebar,
    sidebarEntries: showSidebar ? SIDEBAR_ENTRIES : [],
    requests: {
      labelKey: 'nav.requests',
      to: '/my-requests',
      testId: 'nav-my-requests',
      dot: awaitingAnswerCount >= 1,
    },
  }
}

/**
 * The store-driven view of {@link buildNavEntries}, for the shell. Reactive so
 * the frame changes the moment the request list or the participant list
 * arrives; the shell mounts before either load resolves.
 */
export function useNavEntries(): ComputedRef<ShellNav> {
  const requests = useMyRequestsStore()
  const participants = useParticipantsStore()
  return computed(() =>
    buildNavEntries({
      participantCount: participants.summaries.length,
      awaitingAnswerCount: requests.requests.filter(awaitsApplicantAnswer).length,
    }),
  )
}
