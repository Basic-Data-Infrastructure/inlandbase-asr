import { beforeEach, describe, expect, it } from 'vitest'

import { mockOnboardingDataSource, resetMockOnboardingData } from '@/data/mock'
import { PARTICIPANT_ID } from '@/data/mock/participantFixtures'

/**
 * The systems list and the system detail page show the same Client ID
 * (`system-<id>`); Keycloak's internal client UUID is a different value.
 */
describe('mock systems', () => {
  beforeEach(() => resetMockOnboardingData())

  it('lists a newly created system under the Client ID its detail page shows', async () => {
    const created = await mockOnboardingDataSource.createMySystem(PARTICIPANT_ID, 'New system')

    const listed = (await mockOnboardingDataSource.listMySystems(PARTICIPANT_ID))?.find((s) => s.id === created.id)
    const details = await mockOnboardingDataSource.getMySystemDetails(created.id!)

    expect(listed?.clientId).toBe(`system-${created.id}`)
    expect(listed?.clientId).toBe(details?.clientId)
    expect(listed?.keycloakClientId).not.toBe(listed?.clientId)
  })

  it('seeds a system suspended by the association, for the locked Unsuspend button', async () => {
    const systems = await mockOnboardingDataSource.listMySystems(PARTICIPANT_ID)

    const held = systems?.filter((s) => s.suspended && s.suspendedByAssociation)
    expect(held?.map((s) => s.name)).toEqual(['Logiflow Sandbox'])
  })

  it('records the reason given to suspend, unsuspend and archive in the system audit trail, newest first', async () => {
    const created = await mockOnboardingDataSource.createMySystem(PARTICIPANT_ID, 'Reasoned system')
    const id = created.id!

    await mockOnboardingDataSource.suspendMySystem(id, 'maintenance window')
    await mockOnboardingDataSource.unsuspendMySystem(id, 'issue resolved')
    await mockOnboardingDataSource.archiveMySystem(id, 'decommissioned')

    const trail = await mockOnboardingDataSource.getSystemAuditTrail(id)
    expect(trail.map(({ action, entityKey, reason, payload }) => ({ action, entityKey, reason, payload }))).toEqual([
      { action: 'Deleted', entityKey: id, reason: 'decommissioned', payload: { reason: 'decommissioned' } },
      { action: 'Unsuspended', entityKey: id, reason: 'issue resolved', payload: { reason: 'issue resolved' } },
      { action: 'Suspended', entityKey: id, reason: 'maintenance window', payload: { reason: 'maintenance window' } },
    ])
  })

  it('refuses a second archive as the API does (409 system-archived) and writes no second Deleted record', async () => {
    const created = await mockOnboardingDataSource.createMySystem(PARTICIPANT_ID, 'Archived once')
    const id = created.id!
    await mockOnboardingDataSource.archiveMySystem(id, 'decommissioned')

    await expect(mockOnboardingDataSource.archiveMySystem(id, 'again')).rejects.toMatchObject({
      status: 409,
      code: 'system-archived',
    })

    const deleted = (await mockOnboardingDataSource.getSystemAuditTrail(id)).filter((e) => e.action === 'Deleted')
    expect(deleted.map((e) => e.reason)).toEqual(['decommissioned'])
  })

  it('refuses to archive a system it does not know, as the API does (404), and records nothing', async () => {
    const unknown = '00000000-0000-4000-8000-0000000fffff'

    await expect(mockOnboardingDataSource.archiveMySystem(unknown, 'nope')).rejects.toMatchObject({ status: 404 })

    expect(await mockOnboardingDataSource.getSystemAuditTrail(unknown)).toEqual([])
  })

  it('names no actor in the system audit trail, as the API does for a requestor', async () => {
    const created = await mockOnboardingDataSource.createMySystem(PARTICIPANT_ID, 'Anonymous system')
    await mockOnboardingDataSource.suspendMySystem(created.id!, 'maintenance window')

    const recorded = await mockOnboardingDataSource.getSystemAuditTrail(created.id!)
    const fixture = await mockOnboardingDataSource.getSystemAuditTrail('00000000-0000-4000-8000-000000000c01')

    for (const entry of [...recorded, ...fixture]) {
      expect(entry.performedBy).toBeUndefined()
      expect(entry.performedByName).toBeUndefined()
    }
    expect(fixture.map((entry) => entry.performedByAdmin)).toEqual([false, true, true, false])
  })
})
