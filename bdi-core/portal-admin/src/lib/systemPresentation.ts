import type { System, SystemListItem } from '@/data'

export type SystemStatus = 'Active' | 'Suspended' | 'Archived'

/** The little of a system a screen needs to name it and open its activity. */
export type SystemRef = { id: string; name: string | null }

const STATUS_LABEL: Record<System['status'], SystemStatus> = {
  ACTIVE: 'Active',
  SUSPENDED: 'Suspended',
  ARCHIVED: 'Archived',
}

/** The chip label for a system's status, as the service reports it on every system. */
export function systemStatus(system: Pick<System, 'status'>): SystemStatus {
  return STATUS_LABEL[system.status]
}

export function systemTypeLabel(system: SystemListItem, t: (key: string) => string): string {
  return system.kind ? t(`systemsList.kinds.${system.kind}`) : t(`systemsList.relationshipTypes.${system.relationshipType}`)
}
