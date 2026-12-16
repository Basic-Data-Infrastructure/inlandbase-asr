// The data layer first: the mock module and `@/data` import each other, and the topbar loads this before anything else
// touches `@/data`. Entering through the mock would leave `@/data` reading a mock that is not set up yet.
import '@/data'
import { isMockBuild } from '@/data/dataSource'
import { isMockParticipantBlocked } from '@/data/mock'

/**
 * Whether the signed-in person's own account for this organisation was deactivated: the organisation stays in their
 * organisation switcher, greyed out, but they can no longer open it. MOCK DESIGN: the backend will say this per
 * organisation (backend ask); until then only the mock knows it, so a real build always reads false.
 */
export function isAccessBlocked(participantId: string | undefined): boolean {
  return isMockBuild(import.meta.env) && isMockParticipantBlocked(participantId)
}
