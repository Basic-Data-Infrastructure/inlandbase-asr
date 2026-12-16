import { describe, expect, it } from 'vitest'

import type { UserListItem } from '@/data'
import {
  emptyUserFilters,
  hasMfa,
  matchesUserSearch,
  passesUserFilters,
  shownMembership,
  userKpiMatches,
  type UserFilters,
} from '@/lib/userFilters'
import { participantOptions } from '@/lib/listFilters'
import { actionBlockedBy } from '@/lib/userPresentation'

const ACME = 'p-acme'
const BOLT = 'p-bolt'

function user(extra: Partial<UserListItem> = {}): UserListItem {
  return {
    id: 'u-1',
    fullName: 'Jonas Becker',
    email: 'jonas.becker@acme.de',
    status: 'ACTIVE',
    memberships: [{ participantId: ACME, participantName: 'Acme GmbH', roles: ['PARTICIPANT_ADMIN'] }],
    lastSignInAt: '2026-11-10T08:00:00Z',
    invitedAt: null,
    credentials: ['AUTHENTICATOR', 'RECOVERY_CODES'],
    passwordResetPending: false,
    ...extra,
  }
}

/** Signs at Acme, runs the IT at Bolt. */
const twoPlaces = user({
  memberships: [
    { participantId: ACME, participantName: 'Acme GmbH', roles: ['SIGNATORY'] },
    { participantId: BOLT, participantName: 'Bolt BV', roles: ['IT_RESPONSIBLE'] },
  ],
})

const filters = (extra: Partial<UserFilters>): UserFilters => ({ ...emptyUserFilters(), ...extra })

describe('matchesUserSearch', () => {
  it('finds a user by part of their name or email address, in any case', () => {
    expect(matchesUserSearch(user(), 'BECK')).toBe(true)
    expect(matchesUserSearch(user(), ' acme.de ')).toBe(true)
    expect(matchesUserSearch(user(), 'bolt')).toBe(false)
  })

  it('finds an invited user without a name by their email address', () => {
    expect(matchesUserSearch(user({ fullName: null }), 'jonas')).toBe(true)
  })

  it('lets every user through a blank search', () => {
    expect(matchesUserSearch(user(), '   ')).toBe(true)
  })
})

describe('passesUserFilters', () => {
  it('holds participant and role to the same membership', () => {
    expect(passesUserFilters(twoPlaces, filters({ participant: new Set([ACME]), role: new Set(['SIGNATORY']) }))).toBe(true)
    // Signs at Acme, not at Bolt.
    expect(passesUserFilters(twoPlaces, filters({ participant: new Set([BOLT]), role: new Set(['SIGNATORY']) }))).toBe(false)
  })

  it('matches a user at any of their participants', () => {
    expect(passesUserFilters(twoPlaces, filters({ participant: new Set([BOLT]) }))).toBe(true)
  })

  it('leaves out the filter a menu counts for', () => {
    const narrow = filters({ participant: new Set([BOLT]), role: new Set(['SIGNATORY']) })
    expect(passesUserFilters(twoPlaces, narrow, 'participant')).toBe(true)
  })

  it('narrows by account status', () => {
    expect(passesUserFilters(user({ status: 'INVITED' }), filters({ status: new Set(['ACTIVE']) }))).toBe(false)
    expect(passesUserFilters(user({ status: 'INVITED' }), filters({ status: new Set(['INVITED', 'ACTIVE']) }))).toBe(true)
  })
})

describe('the quick-filter cards', () => {
  it('count open invitations, unfinished password resets and active users without MFA', () => {
    expect(userKpiMatches(user({ status: 'INVITED', credentials: [] }), 'invited')).toBe(true)
    expect(userKpiMatches(user({ passwordResetPending: true }), 'resetPending')).toBe(true)
    expect(userKpiMatches(user({ credentials: ['RECOVERY_CODES'] }), 'noMfa')).toBe(true)
    expect(userKpiMatches(user(), 'noMfa')).toBe(false)
  })

  it('leave inactive users out: they cannot sign in, so there is nothing to help with', () => {
    const inactive = user({ status: 'INACTIVE', credentials: [], passwordResetPending: true })
    expect(userKpiMatches(inactive, 'resetPending')).toBe(false)
    expect(userKpiMatches(inactive, 'noMfa')).toBe(false)
  })
})

describe('hasMfa', () => {
  it('counts an authenticator app or a passkey, never recovery codes alone', () => {
    expect(hasMfa({ credentials: ['PASSKEY'] })).toBe(true)
    expect(hasMfa({ credentials: ['RECOVERY_CODES'] })).toBe(false)
  })
})

describe('shownMembership', () => {
  it('shows the membership the filters ask for, so a row never shows a role it was not found by', () => {
    expect(shownMembership(twoPlaces, filters({ participant: new Set([BOLT]) }))?.participantId).toBe(BOLT)
    expect(shownMembership(twoPlaces, filters({ role: new Set(['IT_RESPONSIBLE']) }))?.participantId).toBe(BOLT)
    expect(shownMembership(twoPlaces, emptyUserFilters())?.participantId).toBe(ACME)
  })
})

describe('the Participant filter options', () => {
  it('offers every participant a user belongs to once, by name, plus a ticked one no longer listed', () => {
    const memberships = [twoPlaces, user()].flatMap((candidate) => candidate.memberships)
    const options = participantOptions(memberships, new Set(['p-gone']), 'en-GB')
    expect(options.map((option) => option.name)).toEqual(['Acme GmbH', 'Bolt BV', 'p-gone'])
  })
})

describe('actionBlockedBy', () => {
  it('offers both support actions to an active user with sign-in methods', () => {
    expect(actionBlockedBy(user(), 'passwordReset')).toBeNull()
    expect(actionBlockedBy(user(), 'credentialsReset')).toBeNull()
  })

  it('says why an action is off: invited, inactive, or nothing set up to reset', () => {
    expect(actionBlockedBy(user({ status: 'INVITED' }), 'passwordReset')).toBe('notForInvited')
    expect(actionBlockedBy(user({ status: 'INACTIVE' }), 'credentialsReset')).toBe('notForInactive')
    expect(actionBlockedBy(user({ credentials: [] }), 'credentialsReset')).toBe('noCredentials')
    expect(actionBlockedBy(user({ credentials: [] }), 'passwordReset')).toBeNull()
  })
})
