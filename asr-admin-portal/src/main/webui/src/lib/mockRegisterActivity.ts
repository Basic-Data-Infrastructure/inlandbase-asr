import { onboardingDataSource, type RecentActivity, type UserListItem } from '@/data'
import { actorLabel } from '@/lib/actorLabel'

/** The mock has last sign-ins. Production needs a daily activity counter and audit feed. */
export async function mockSignInsToday(now = new Date()): Promise<(UserListItem & { lastSignInAt: string })[]> {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const users = await onboardingDataSource.listAllUsers()
  return (users ?? []).filter((user): user is UserListItem & { lastSignInAt: string } => {
    if (!user.lastSignInAt) return false
    const signIn = new Date(user.lastSignInAt).getTime()
    return signIn >= start && signIn <= now.getTime()
  })
}

export function recentActivityActor(t: (key: string, args?: Record<string, unknown>) => string, event: RecentActivity): string {
  return actorLabel(t, { id: event.actor, name: event.actorName, resolution: event.actorResolution }) ?? t('dashboard.actorUnknown')
}
