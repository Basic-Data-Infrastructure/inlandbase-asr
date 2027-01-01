<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'

import euFlag from '@/assets/logos/eu-flag.svg'
import { registerLogo } from '@/lib/registerLogo'
import { extractDetailsOf, identifierRow, registerExtractRows, type IdentifierKey, type IdentifierState } from '@/lib/registerCards'
import DetailHeaderCard from '@/components/DetailHeaderCard.vue'
import type { ActivityCardItem } from '@/components/ActivityCard.vue'
import ActivityTimeline, { type TimelineEvent } from '@/components/ActivityTimeline.vue'
import ColumnSplitter from '@/components/ColumnSplitter.vue'
import DataCard, { type DataCardRow } from '@/components/DataCard.vue'
import type { DetailsCardRow } from '@/components/DetailsCard.vue'
import DetailsModal from '@/components/DetailsModal.vue'
import DocumentPreviewModal from '@/components/DocumentPreviewModal.vue'
import EvidenceDetailsModal from '@/components/EvidenceDetailsModal.vue'
import LucideIcon from '@/components/icons/LucideIcon.vue'
import MoreActionsItem from '@/components/MoreActionsItem.vue'
import MoreActionsMenu from '@/components/MoreActionsMenu.vue'
import ControlButton from '@/components/ControlButton.vue'
import ParticipantAssessmentsTable from '@/components/participants/ParticipantAssessmentsTable.vue'
import ParticipantStatusDialog, { type ParticipantStatusAction } from '@/components/participants/ParticipantStatusDialog.vue'
import TerminateParticipantDialog, { type ParticipantTerminationAction } from '@/components/participants/TerminateParticipantDialog.vue'
import ParticipantSystemsTable from '@/components/participants/ParticipantSystemsTable.vue'
import ReviewDocumentCard from '@/components/ReviewDocumentCard.vue'
import SectionCard from '@/components/SectionCard.vue'
import ShowAllToggle from '@/components/ShowAllToggle.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import SourceHead from '@/components/SourceHead.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import StatusChip from '@/components/StatusChip.vue'
import SystemDetailsModal from '@/components/systems/SystemDetailsModal.vue'
import SystemSuspendDialog, { type SystemSuspendAction } from '@/components/systems/SystemSuspendDialog.vue'
import AppToast from '@/components/Toast.vue'
import UserActionsMenu from '@/components/users/UserActionsMenu.vue'
import UsersTable from '@/components/users/UsersTable.vue'
import UserSupportDialog from '@/components/users/UserSupportDialog.vue'
import type { UsersTableColumn } from '@/components/users/usersTable'
import { useDocumentKinds } from '@/composables/useDocumentKinds'
import { useToasts } from '@/composables/useToasts'
import { onboardingDataSource } from '@/data'
import type {
  Evidence,
  IntakeCountry,
  ParticipantActivityItem,
  ParticipantAssessment,
  ParticipantContact,
  ParticipantDetailAsks,
  ParticipantProfile,
  ParticipantShownStatus,
  ParticipantTermination,
  ParticipantUserEvent,
  ProfileFieldChange,
  SystemListItem,
  UserListItem,
  UserRole,
} from '@/data'
import { actorLabel } from '@/lib/actorLabel'
import { formatAddress } from '@/lib/addressSearch'
import { readNoteTag } from '@/lib/documentNotes'
import { formatDate, formatTime, regionName, shortId } from '@/lib/format'
import { activityLabelKey } from '@/lib/participantActivityPresentation'
import { toneLabelKey, type ReviewTone } from '@/lib/reviewSteps'
import { useActivityTime } from '@/lib/useActivityTime'
import { hasMfa } from '@/lib/userFilters'
import { rolesText, userChipStatus, userDisplayName, waitsOnInvitation, type UserSupportAction } from '@/lib/userPresentation'
import DocumentKindsPanel from '@/views/admin/DocumentKindsPanel.vue'
import NotesTab from '@/views/admin/NotesTab.vue'
import { identifierRows } from '@/views/participant/profileRows'

/**
 * The admin's page on one participant, reached from the Participants list: everything on one page that scrolls,
 * the most useful first. People, systems, documents and activity are on the left. Company details and registration
 * sit in a sticky column on the right.
 *
 * Suspend and Reactivate sit in the header's ⋮ menu, each asking for a reason; a suspended participant gets a banner
 * with the reason, and its systems cannot be lifted until it is active again. The register's extract heads the
 * Registration card and is fetched again from there, as in the review.
 *
 * An id that resolves to no participant shows a not-found state without Retry. A load failure shows the shared
 * ServiceUnavailable with Retry.
 *
 * @implNote users, a system's kind and last activity, document context and some company details are backend asks:
 * on the real stack those reads answer nothing and their rows stay away.
 */
const props = defineProps<{ participantId: string }>()

const { t, locale } = useI18n()
const activityTime = useActivityTime()
const { push: pushToast, update: updateToast } = useToasts()
const day = (iso: string) => formatDate(iso, locale.value)
const activityDate = (iso: string) => `${day(iso)} · ${formatTime(iso, locale.value)}`

type LoadStatus = 'loading' | 'ready' | 'error' | 'not-found'
const status = ref<LoadStatus>('loading')
const profile = ref<ParticipantProfile | undefined>()
const activities = ref<ParticipantActivityItem[]>([])
const asks = ref<ParticipantDetailAsks>({})
/** The participant's systems with the systems list's extra fields; the profile's own systems when that list fails. */
const listedSystems = ref<SystemListItem[] | undefined>()
/** The participant's users; `undefined` where no users listing exists (the real stack today). */
const users = ref<UserListItem[] | undefined>()
/** Notes on the participant's documents, by evidence id, for the count on each closed row. */
const noteCounts = ref<Record<string, number>>({})


async function readUsers(participantId: string) {
  try {
    const listed = await onboardingDataSource.listAllUsers()
    users.value = listed?.filter((user) => user.memberships.some((m) => m.participantId === participantId))
  } catch {
    users.value = []
  }
}

async function readSystems(participantId: string) {
  try {
    listedSystems.value = (await onboardingDataSource.listAllSystems()).filter((system) => system.participantId === participantId)
  } catch {
    listedSystems.value = undefined
  }
}

async function readNoteCounts() {
  const requestId = asks.value.onboardingRequestId
  if (!requestId) return
  try {
    const counts: Record<string, number> = {}
    for (const note of await onboardingDataSource.listNotes(requestId)) {
      const documentId = readNoteTag(note.text ?? '').documentId
      if (documentId) counts[documentId] = (counts[documentId] ?? 0) + 1
    }
    noteCounts.value = counts
  } catch {
    noteCounts.value = {}
  }
}

/** This participant's scheduled or final termination; undefined when there is none. */
const termination = ref<ParticipantTermination>()

async function readTermination(participantId: string) {
  termination.value = (await onboardingDataSource.listParticipantTerminations()).find((item) => item.participantId === participantId)
}

/** The participant's assessments, newest first, the admission last. */
const assessments = ref<ParticipantAssessment[]>([])

async function readAssessments(participantId: string) {
  try {
    assessments.value = await onboardingDataSource.listParticipantAssessments(participantId)
  } catch {
    assessments.value = []
  }
}

async function load(participantId: string) {
  status.value = 'loading'
  try {
    const result = await onboardingDataSource.getParticipantProfileForAdmin(participantId)
    // A resolved-but-undefined result (backend 404) is a definite answer, not an outage: nothing to retry.
    if (!result) {
      status.value = 'not-found'
      return
    }
    profile.value = result
    const [feed, detailAsks] = await Promise.all([
      onboardingDataSource.listParticipantActivity(participantId),
      onboardingDataSource.getParticipantDetailAsks(participantId),
      readUsers(participantId),
      readSystems(participantId),
      readTermination(participantId),
      readAssessments(participantId),
    ])
    activities.value = feed
    asks.value = detailAsks ?? {}
    await readNoteCounts()
    status.value = 'ready'
  } catch {
    status.value = 'error'
  }
}

/** Reads again after an action, without the loading state, so the page does not blank. */
async function refresh() {
  const participantId = props.participantId
  try {
    profile.value = (await onboardingDataSource.getParticipantProfileForAdmin(participantId)) ?? profile.value
    activities.value = await onboardingDataSource.listParticipantActivity(participantId)
    await Promise.all([
      readUsers(participantId),
      readSystems(participantId),
      readNoteCounts(),
      readTermination(participantId),
      readAssessments(participantId),
    ])
  } catch {
    // The action itself went through; the page shows the old facts until the next load.
  }
}

watch(() => props.participantId, load, { immediate: true })

// --- header ------------------------------------------------------------------

const legalName = computed(() => profile.value?.legalEntity?.primaryLegalName ?? '')
const countryCode = computed(() => profile.value?.legalEntity?.countryCode)
const suspended = computed(() => profile.value?.status === 'Suspended')
/** A terminated participant opens the same page, read-only: no actions, its people kept as history (designer). */
const terminated = computed(() => termination.value?.state === 'terminated')
const terminationScheduled = computed(() => termination.value?.state === 'scheduled')
const shownStatus = computed<ParticipantShownStatus | undefined>(() => (terminated.value ? 'Terminated' : profile.value?.status))
/** Under the name: the day a terminated participant ended, else since when an Active one is active; a suspended one shows none. */
const headerDate = computed(() => {
  if (terminated.value && termination.value) return t('participantDetail.terminatedOn', { date: formatDate(termination.value.effectiveAt, locale.value) })
  const admittedAt = profile.value?.admittedAt
  return !suspended.value && admittedAt ? t('participantDetail.activeSince', { date: formatDate(admittedAt, locale.value) }) : null
})

/** The newest `suspended` entry of the feed: the banner's reason, date and who decided. */
const suspendedFacts = computed(() => activities.value.find((event) => event.kind === 'suspended'))

/** The event's actor: the name, or "former user ({id})" / "name currently unavailable ({id})" — never a bare id. */
const actorOf = (event: ParticipantActivityItem) =>
  actorLabel(t, { id: event.actor, name: event.actorName, resolution: event.actorResolution }) ?? undefined

const banner = computed(() => {
  const ended = termination.value
  if (ended?.state === 'terminated') {
    return {
      tint: 'bg-surface-muted',
      titleClass: 'text-ink',
      title: t('participantDetail.terminatedBanner.title', { date: formatDate(ended.effectiveAt, locale.value) }),
      line: t('participantDetail.terminatedBanner.line', { reason: ended.reason, actor: ended.decidedBy }),
    }
  }
  const systems = [{ text: t('participantDetail.suspendedBanner.systems') }]
  // A planned termination takes the suspension's place in the banner (designer): the date it ends, and why. It shows
  // for an Active participant too, so a reactivation never hides a termination that will still run.
  if (ended?.state === 'scheduled') {
    return {
      tint: 'bg-status-review-soft',
      titleClass: 'text-status-review',
      title: t('participantDetail.scheduledTermination.title', { date: formatDate(ended.effectiveAt, locale.value) }),
      line: t('participantDetail.scheduledTermination.line', { reason: ended.reason, actor: ended.decidedBy }),
      lines: suspended.value ? systems : undefined,
    }
  }
  const facts = suspendedFacts.value
  if (!suspended.value || !facts) return undefined
  return {
    tint: 'bg-status-review-soft',
    titleClass: 'text-status-review',
    title: t('participantDetail.suspendedBanner.since', { date: facts.occurredAt ? formatDate(facts.occurredAt, locale.value) : '' }),
    line: t('participantDetail.suspendedBanner.line', { reason: facts.reason ?? '', actor: actorOf(facts) ?? '' }),
    lines: systems,
  }
})

// --- assessments ---------------------------------------------------------------

const router = useRouter()
/** Only an Active or Suspended participant is reassessed; a terminated one keeps its history only. */
const assessable = computed(() => !terminated.value && (profile.value?.status === 'Active' || profile.value?.status === 'Suspended'))
/** One reassessment at a time: while one is not decided, a new one cannot start, and the button opens that one. */
const openReassessment = computed(() =>
  assessments.value.find((assessment) => assessment.kind === 'Reassessment' && assessment.state !== 'Finished'),
)
const assessmentOpen = computed(() => !!openReassessment.value)
const starting = ref(false)
/** Its checks are still running: the button spins until they are done. */
const assessmentRunning = computed(() => starting.value || openReassessment.value?.state === 'Running')

/** The card's button: opens the reassessment under way, or starts one. */
function reassess() {
  if (openReassessment.value) openAssessment(openReassessment.value.id)
  else void startReassessment()
}

/** While a reassessment runs, the page reads it again, so the button stops spinning when it is done. */
const RUNNING_POLL_MS = 1500
let runningPoll: ReturnType<typeof setTimeout> | undefined
watch(assessments, () => {
  clearTimeout(runningPoll)
  if (openReassessment.value?.state !== 'Running') return
  runningPoll = setTimeout(() => void readAssessments(props.participantId), RUNNING_POLL_MS)
})
onBeforeUnmount(() => clearTimeout(runningPoll))

function openAssessment(assessmentId: string) {
  void router.push({ name: 'admin-participant-assessment', params: { participantId: props.participantId, assessmentId } })
}

/** Starts a reassessment and opens it: its sources are fetched again and its checks run. */
async function startReassessment() {
  if (starting.value || assessmentOpen.value) return
  starting.value = true
  try {
    const started = await onboardingDataSource.startReassessment(props.participantId)
    openAssessment(started.id)
  } catch {
    pushToast(t('assessment.card.startFailed'), 'error')
  } finally {
    starting.value = false
  }
}

// --- people --------------------------------------------------------------------

interface Person {
  key: string
  name: string
  user?: UserListItem
  contact?: ParticipantContact
}

const sameName = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Everyone at the participant on one list: users with an account (inactive ones stay on the users page), each with
 * their contact role when they are a contact too, then contacts without an account.
 */
const people = computed<Person[]>(() => {
  const contacts = profile.value?.contacts ?? []
  const shown = (users.value ?? [])
    .filter((user) => user.status !== 'INACTIVE')
    .sort((a, b) => Number(waitsOnInvitation(a)) - Number(waitsOnInvitation(b)))
  const withAccount: Person[] = shown.map((user) => ({
    key: user.id,
    name: userDisplayName(user),
    user,
    contact: contacts.find((contact) => sameName(contact.fullName, user.fullName) || sameName(contact.email, user.email)),
  }))
  // People with an account only, in their three roles: a contact without an account is not someone on the team here
  // (team FigJam feedback, 4 Dec 2026).
  return withAccount
})

/** The only active participant admin here, who keeps their access: at least one must remain. */
const lastAdminId = computed(() => {
  const admins = (users.value ?? []).filter((user) => user.status === 'ACTIVE'
    && user.memberships.some((m) => m.participantId === props.participantId && m.roles.includes('PARTICIPANT_ADMIN')))
  return admins.length === 1 ? admins[0]!.id : null
})

function accountRoles(person: Person) {
  const membership = person.user?.memberships.find((m) => m.participantId === props.participantId)
  return membership?.roles.length ? rolesText(membership.roles, t) : undefined
}

const lastSignIn = (user: UserListItem) => user.lastSignInAt ? activityTime(user.lastSignInAt) : t('usersList.never')

const peopleRows = computed(() => people.value.map((person) => {
  const { key, name, user, contact } = person
  return {
    person,
    id: key,
    name,
    email: user?.email ?? contact?.email,
    roles: accountRoles(person) ?? '',
    // A terminated participant's people stay as history, all marked No access: its own accounts are deleted, a shared
    // account only loses this participant, so one chip names what is true for all of them (designer).
    status: user && (terminated.value ? ('NoAccess' as const) : userChipStatus(user)),
    lastSignIn: user?.status === 'ACTIVE' ? lastSignIn(user) : undefined,
  }
}))

const peopleColumns = computed<UsersTableColumn<(typeof peopleRows.value)[number]>[]>(() => [
  { key: 'user', label: t('usersList.columns.user'), sortValue: ({ name }) => name.toLocaleLowerCase(locale.value) },
  { key: 'role', label: t('participantDetail.people.fields.role') },
  { key: 'status', label: t('usersList.columns.status') },
  { key: 'lastSignIn', label: t('usersList.columns.lastSignIn'), sortValue: ({ person }) => person.user?.lastSignInAt ?? null },
])

const selectedPersonId = ref<string | null>(null)
const selectedPerson = computed(() => peopleRows.value.find((row) => row.id === selectedPersonId.value))
const selectedPersonSubtitle = computed(() => [selectedPerson.value?.email, selectedPerson.value?.roles].filter(Boolean).join(' · '))

const USER_EVENT_DOT: Record<ParticipantUserEvent['kind'], string> = {
  ONBOARDED: 'bg-status-approved',
  ACCEPTED: 'bg-status-approved',
  REACTIVATED: 'bg-status-approved',
  INVITED: 'bg-accent',
  ROLE_CHANGED: 'bg-accent',
  INVITATION_RESENT: 'bg-line-strong',
  DEACTIVATED: 'bg-status-rejected',
}

const roleName = (role: UserRole) => t(`usersList.roles.${role}`)

function eventLabel(event: ParticipantUserEvent): string {
  const { kind, role, previousRole } = event
  const key = `participant.users.details.events.${kind}`
  if (kind === 'ROLE_CHANGED' && role && previousRole) {
    return t(`${key}_FROM`, { role: roleName(role), previous: roleName(previousRole) })
  }
  return role ? t(`${key}_ROLE`, { role: roleName(role) }) : t(key)
}

type ActivityStatus = 'loading' | 'ready' | 'error'
const personHistory = ref<ParticipantUserEvent[]>([])
const personHistoryStatus = ref<ActivityStatus>('loading')
const selectedAccountId = computed(() => selectedPerson.value?.person.user?.id)
watch(selectedAccountId, async (userId, _previous, onCleanup) => {
  personHistory.value = []
  personHistoryStatus.value = 'loading'
  if (!userId) return
  let current = true
  onCleanup(() => { current = false })
  try {
    const history = await onboardingDataSource.listParticipantUserActivity(props.participantId, userId)
    if (!current) return
    personHistory.value = history
    personHistoryStatus.value = 'ready'
  } catch {
    if (current) personHistoryStatus.value = 'error'
  }
})

function activityMessage(state: ActivityStatus, emptyKey: string): string {
  if (state === 'loading') return t('common.loading')
  if (state === 'error') return t('common.serviceUnavailable.body')
  return t(emptyKey)
}

const personActivity = computed(() => selectedAccountId.value ? {
  title: t('participant.users.details.history'),
  emptyLabel: activityMessage(personHistoryStatus.value, 'participant.users.details.noActivity'),
  items: personHistory.value.map((event): ActivityCardItem => ({
    label: eventLabel(event),
    date: activityDate(event.at),
    actor: event.by,
    dot: USER_EVENT_DOT[event.kind],
  })),
} : undefined)

function personRows(person: Person): DetailsCardRow[] {
  const { user, contact } = person
  const rows: DetailsCardRow[] = []
  const role = accountRoles(person)
  if (role) rows.push({ label: t('participantDetail.people.fields.role'), value: role })
  const email = user?.email ?? contact?.email
  if (email) rows.push({ label: t('participantDetail.people.fields.email'), value: email, breakAll: true })
  if (contact) rows.push({ label: t('participantDetail.people.fields.phone'), value: contact.phone ?? '—' })
  if (contact?.otherContact) rows.push({ label: t('participantDetail.people.fields.otherContact'), value: contact.otherContact })
  if (user?.status === 'ACTIVE') {
    const mfaConfigured = hasMfa(user)
    rows.push({
      label: t('participantDetail.people.fields.mfa'),
      value: t(mfaConfigured ? 'usersList.mfa.setUp' : 'usersList.mfa.notSetUp'),
      note: mfaConfigured ? undefined : t('usersList.noMfaTip'),
    })
    rows.push({ label: t('participantDetail.people.fields.lastSignIn'), value: lastSignIn(user) })
  }
  if (user && waitsOnInvitation(user)) {
    if (user.invitedAt) {
      const date = formatDate(user.invitedAt, locale.value)
      rows.push({
        label: t('participantDetail.people.fields.invited'),
        value: user.invitedByName ? t('participantDetail.people.invitedBy', { date, name: user.invitedByName }) : date,
      })
    }
    if (user.invitationExpiresAt)
      rows.push({
        label: t(user.status === 'EXPIRED' ? 'participant.users.details.events.EXPIRED' : 'participantDetail.people.fields.linkExpires'),
        value: formatDate(user.invitationExpiresAt, locale.value),
      })
  }
  return rows
}

const support = ref<{ user: UserListItem; action: UserSupportAction } | null>(null)
async function supportDone(message: string) {
  support.value = null
  pushToast(message)
  await readUsers(props.participantId)
}

// --- columns ---------------------------------------------------------------------

/**
 * The left column's share of the width, in percent, as the administrator last dragged it; the documents get the
 * rest. Kept in this browser, apart from the request review's, as the two pages hold different things. The left
 * column never gets narrower than 47rem, where the people and systems tables still fit as tables.
 */
const MAIN_SHARE_KEY = 'asr.admin.participantDetail.mainShare'
const MAIN_SHARE_DEFAULT = 63
const MAIN_SHARE_MIN = 55
const MAIN_SHARE_MAX = 75
function storedMainShare(): number {
  const stored = Number(localStorage.getItem(MAIN_SHARE_KEY))
  return stored >= MAIN_SHARE_MIN && stored <= MAIN_SHARE_MAX ? stored : MAIN_SHARE_DEFAULT
}
const mainShare = ref(storedMainShare())
watch(mainShare, (share) => localStorage.setItem(MAIN_SHARE_KEY, String(share)))

// --- systems -------------------------------------------------------------------

/** A terminated participant's systems are switched off: every one shows archived, under Inactive (designer). */
const systems = computed<SystemListItem[]>(() => {
  const own = listedSystems.value ?? profile.value?.linkedSystems?.m2mClients ?? []
  return terminated.value ? own.map((system) => ({ ...system, status: 'ARCHIVED' as const, archived: true })) : own
})

const systemsCount = computed(() => {
  const count = (state: string) => systems.value.filter((system) => system.status === state).length
  const parts: string[] = []
  if (count('ACTIVE')) parts.push(t('participantDetail.systems.count.active', { count: count('ACTIVE') }))
  if (count('SUSPENDED')) parts.push(t('participantDetail.systems.count.suspended', { count: count('SUSPENDED') }))
  if (count('ARCHIVED')) parts.push(t('participantDetail.systems.count.inactive', { count: count('ARCHIVED') }))
  return parts.join(' · ')
})

const selectedSystem = ref<SystemListItem | undefined>()
watch(() => props.participantId, () => {
  selectedPersonId.value = null
  selectedSystem.value = undefined
})

/** A suspend or a lift on one system, waiting for its reason. */
const systemAction = ref<SystemSuspendAction | null>(null)

async function systemActionDone() {
  systemAction.value = null
  await refresh()
}

// --- company and registration -------------------------------------------------

/**
 * The participant's own details, in the review's "entered by the applicant" card: what is not the register's and not a
 * fetched identifier, plus the participant's id and the signed terms (designer).
 */
const companyRows = computed<DataCardRow[]>(() => {
  const entity = profile.value?.legalEntity
  if (!profile.value || !entity) return []
  const signedAt = profile.value.termsAndConditions?.signedAt
  // The participant's own address, written as on its organisation page; the register's is in the extract's card.
  const address = formatAddress({
    street: entity.street ?? '',
    houseNumber: entity.houseNumber ?? '',
    addition: entity.addition ?? '',
    postalCode: entity.postalCode ?? '',
    city: entity.city ?? '',
  })
  const rows: (DataCardRow | false)[] = [
    !!entity.countryCode && { label: t('participant.profile.fields.country'), value: regionName(entity.countryCode, locale.value) },
    !!address && { label: t('participant.profile.fields.address'), value: address },
    !!asks.value.tradeName && { label: t('participantDetail.company.tradeName'), value: asks.value.tradeName },
    !!entity.website && { label: t('participant.profile.fields.website'), value: entity.website.replace(/^https?:\/\//, '') },
    !!asks.value.businessKind && { label: t('participantDetail.company.kind'), value: asks.value.businessKind },
    {
      label: t('participantDetail.registration.participantId'),
      value: shortId(profile.value.participantId),
      fullValue: profile.value.participantId,
      mono: true,
    },
    !!signedAt && {
      label: t('participantDetail.registration.terms'),
      value: t('participantDetail.registration.signedOn', { date: formatDate(signedAt, locale.value) }),
    },
  ]
  return rows.filter((row): row is DataCardRow => !!row)
})

/** The register's own extract, fetched automatically: it heads the Registration card. */
const registerExtract = computed(() =>
  (profile.value?.identifiers ?? [])
    .flatMap((identifier) => identifier.evidence ?? [])
    .find((evidence) => evidence.type === 'RegisterExtract' && evidence.source === 'Automatic'),
)
const registerExtractMeta = computed(() => {
  const at = asks.value.registerExtractRetrievedAt ?? registerExtract.value?.createdAt
  return at ? t('details.review.identifier.meta', { date: formatDate(at, locale.value) }) : ''
})
/** The extract's mark in its head, as in the review: red when it went out of date or says the company was struck off. */
const registerExtractStatus = computed<{ tone: ReviewTone; label: string } | undefined>(() =>
  registerExtract.value?.validationStatus === 'Expired'
    ? { tone: 'rejected', label: t('details.review.extractStatus.expired') }
    : (registerExtract.value?.details as { registrationEndDate?: string } | null | undefined)?.registrationEndDate
      ? { tone: 'rejected', label: t(toneLabelKey('rejected')) }
      : undefined,
)

const refetching = ref(false)
/**
 * Fetches the register's data again, as the review does: a pill at the bottom says it is under way and then how it
 * went; on success the card shows the new date.
 */
async function refetchRegister() {
  if (refetching.value) return
  refetching.value = true
  const pill = pushToast(t('details.review.refetch.busy'), 'loading')
  try {
    await onboardingDataSource.refetchParticipantRegister(props.participantId)
    asks.value = (await onboardingDataSource.getParticipantDetailAsks(props.participantId)) ?? asks.value
    await refresh()
    updateToast(pill, t('details.review.refetch.done'), 'success')
  } catch {
    updateToast(pill, t('details.review.refetch.down'), 'error')
  } finally {
    refetching.value = false
  }
}

const identifiers = computed(() => identifierRows(t, profile.value?.identifiers ?? []))
/** The register's own number (KvK, KBO): a row of the extract's card while there is an extract. */
const REGISTER_PREFIXES = ['urn:iso6523:0106:', 'urn:iso6523:0208:']
const registerNumber = computed(() => identifiers.value.find((row) => REGISTER_PREFIXES.some((prefix) => row.uri.startsWith(prefix))))

/** The register's number for the header, named after its register ("KvK 54888085"), as the request page shows it. */
const REGISTER_SHORT_NAMES: Record<string, string> = { 'urn:iso6523:0106:': 'KvK', 'urn:iso6523:0208:': 'KBO' }
const registerHeadline = computed(() => {
  const row = registerNumber.value
  if (!row) return null
  const name = Object.entries(REGISTER_SHORT_NAMES).find(([prefix]) => row.uri.startsWith(prefix))?.[1]
  return name ? `${name} ${row.value}` : row.value
})
/** The EUID for the header, as "EUID …". */
const euidHeadline = computed(() => {
  const row = identifiers.value.find((candidate) => candidate.uri.startsWith('urn:bdi:legal-id:euid:'))
  return row?.value ? `EUID ${row.value}` : null
})
/** The legal form, from the register's extract, for the header's short summary. */
const headLegalForm = computed(() => (registerExtract.value?.details as { legalForm?: string } | undefined)?.legalForm ?? null)

/** The register's extract card: the very rows of the review's step 1, from the same extract. */
const extractRows = computed<DataCardRow[]>(() =>
  registerExtractRows(t, locale.value, extractDetailsOf(registerExtract.value?.details), registerNumber.value?.schemeName ?? ''),
)

/**
 * The fetched identifiers, in the review's card: EUID, LEI and btw, always all three, each with its pill and a one-line
 * tip naming its source. The register's number joins them only when no extract shows it.
 */
const FETCHED_IDENTIFIERS: readonly { readonly key: IdentifierKey; readonly prefixes: readonly string[] }[] = [
  { key: 'kbo', prefixes: ['urn:iso6523:0208:'] },
  { key: 'euid', prefixes: ['urn:bdi:legal-id:euid:'] },
  { key: 'lei', prefixes: ['urn:iso6523:0199:', 'urn:bdi:legal-id:lei:'] },
  { key: 'vat', prefixes: ['urn:bdi:legal-id:vat:'] },
]
const refetchingIdentifiers = ref(false)
/** Fetches the identifiers again, on their own: own busy state, own toasts, as in the review. */
async function refetchIdentifiers() {
  if (refetchingIdentifiers.value) return
  refetchingIdentifiers.value = true
  const pill = pushToast(t('details.review.identifier.refetch.busy'), 'loading')
  try {
    await onboardingDataSource.refetchParticipantRegister(props.participantId)
    asks.value = (await onboardingDataSource.getParticipantDetailAsks(props.participantId)) ?? asks.value
    await refresh()
    updateToast(pill, t('details.review.identifier.refetch.done'), 'success')
  } catch {
    updateToast(pill, t('details.review.identifier.refetch.down'), 'error')
  } finally {
    refetchingIdentifiers.value = false
  }
}
const IDENTIFIER_STATE: Record<string, { tone: ReviewTone; state: IdentifierState }> = {
  Verified: { tone: 'good', state: 'verified' },
  Rejected: { tone: 'rejected', state: 'invalid' },
  Pending: { tone: 'waiting', state: 'pending' },
}
/** The identifiers card: the review's rows, read from the participant's own identifiers instead of the request's checks. */
const fetchedIdentifierRows = computed<DataCardRow[]>(() =>
  FETCHED_IDENTIFIERS.flatMap(({ key, prefixes }) => {
    const row = identifiers.value.find((candidate) => prefixes.some((prefix) => candidate.uri.startsWith(prefix)))
    if (key === 'kbo' && (!row || registerExtract.value)) return []
    const { tone, state } = (row?.validationStatus && IDENTIFIER_STATE[row.validationStatus]) || { tone: 'locked' as const, state: row ? 'pending' as const : 'notFound' as const }
    return [identifierRow(t, { key, number: row?.value, state, tone })]
  }),
)

// --- documents -----------------------------------------------------------------

interface DocumentItem {
  evidence: Evidence
  meta: string
  documentId?: string
  fileName?: string
  status?: { tone: ReviewTone; label: string }
}

const detailsOf = (evidence: Evidence) => (evidence.details ?? {}) as { documentId?: string; fileName?: string }

/** The documents the admin looks things up in: the register extract, uploaded files, and the signed terms. */
const documents = computed<DocumentItem[]>(() => {
  if (!profile.value) return []
  const date = (evidence: Evidence) => (evidence.createdAt ? formatDate(evidence.createdAt, locale.value) : '')
  const fromIdentifiers = (profile.value.identifiers ?? [])
    .flatMap((identifier) => identifier.evidence ?? [])
    // The register extract is data fetched from the register, not a document: the registration card shows it.
    .filter((evidence) => evidence.type !== 'RegisterExtract' && detailsOf(evidence).documentId)
    .map<DocumentItem>((evidence) => ({
      evidence,
      meta:
        evidence.source === 'Automatic'
          ? t('participantDetail.documents.meta.register', { date: date(evidence) })
          : t('participantDetail.documents.meta.upload', { date: date(evidence) }),
      documentId: detailsOf(evidence).documentId,
      fileName: detailsOf(evidence).fileName,
    }))
  const fromTerms = (profile.value.termsAndConditions?.evidence ?? [])
    .filter((evidence) => evidence.type === 'TermsAndConditionsSignature')
    .map<DocumentItem>((evidence) => ({
      evidence,
      meta: t('participantDetail.documents.meta.terms', { date: date(evidence) }),
      documentId: detailsOf(evidence).documentId,
      fileName: detailsOf(evidence).fileName,
      status: { tone: 'good', label: t('participantDetail.documents.signed') },
    }))
  return [...fromIdentifiers, ...fromTerms]
})

const provedLabel = (evidence: Evidence) => {
  const detail = evidence.id ? asks.value.proves?.[evidence.id] : undefined
  return detail
    ? t('participantDetail.documents.proves', { detail: t(`participantDetail.documents.provedDetail.${detail}`) })
    : undefined
}

/** The documents, for the request page's panel: the same tags, read from each document. */
const documentEvidence = computed(() => documents.value.map((item) => item.evidence))
const documentKinds = useDocumentKinds(documentEvidence, computed(() => (countryCode.value ?? undefined) as IntakeCountry | undefined))
const itemOf = (evidence: Evidence) => documents.value.find((item) => item.evidence.id === evidence.id)
const metaOfDocument = (evidence: Evidence) => itemOf(evidence)?.meta ?? ''
const statusOfDocument = (evidence: Evidence) => itemOf(evidence)?.status
function enlargeEvidence(evidence: Evidence) {
  const item = itemOf(evidence)
  if (item) enlarge(item)
}

const previewDocument = ref<DocumentItem | null>(null)
const inspectEvidence = ref<Evidence | null>(null)
function enlarge(item: DocumentItem) {
  if (item.documentId) previewDocument.value = item
  else inspectEvidence.value = item.evidence
}

// --- activity ------------------------------------------------------------------

/** How many events show before "Show all". */
const ACTIVITY_PREVIEW = 5
const allActivity = ref(false)

const ACTIVITY_DOT: Record<string, string> = {
  suspended: 'bg-status-review',
  'system-suspended': 'bg-status-review',
  reactivated: 'bg-status-approved',
  'system-unsuspended': 'bg-status-approved',
  admitted: 'bg-status-approved',
  // A planned termination is yellow like the banner that announces it; red is kept for the one that ran.
  'termination-scheduled': 'bg-status-review',
  terminated: 'bg-status-rejected',
}

/** The label of a field a `profile-changed` event changed, as the participant's organisation page names it. */
const CHANGE_FIELD: Record<ProfileFieldChange['field'], string> = {
  tradingName: 'participant.profile.edit.tradingName',
  address: 'participant.profile.fields.address',
  website: 'participant.profile.fields.website',
}

const timeline = computed<TimelineEvent[]>(() =>
  activities.value.map((event, index) => {
    const label = t(activityLabelKey(event.kind))
    const reason = [
      ...(event.changes ?? []).map((change) =>
        t('participantDetail.activity.change', { field: t(CHANGE_FIELD[change.field]), from: change.from || '—', to: change.to || '—' }),
      ),
      event.effectiveAt ? t('participantDetail.activity.takesEffect', { date: formatDate(event.effectiveAt, locale.value) }) : null,
      event.reason,
      event.motivation ? t('participantDetail.activity.motivation', { motivation: event.motivation }) : null,
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      key: `${event.kind}-${event.occurredAt}-${index}`,
      label: event.systemName ? t('participantDetail.activity.about', { label, name: event.systemName }) : label,
      reason: reason || undefined,
      date: event.occurredAt ? formatDate(event.occurredAt, locale.value) : '',
      actor: actorOf(event),
      dot: ACTIVITY_DOT[event.kind ?? ''],
    }
  }),
)
const shownTimeline = computed(() => (allActivity.value ? timeline.value : timeline.value.slice(0, ACTIVITY_PREVIEW)))

// --- suspend and reactivate ------------------------------------------------------

/** The header menu's suspend or reactivate, waiting for its reason in the dialog. */
const statusAction = ref<ParticipantStatusAction | null>(null)

function openStatusAction(kind: ParticipantStatusAction['kind']) {
  const participantId = profile.value?.participantId
  if (participantId) statusAction.value = { participantId, name: legalName.value, kind }
}

async function statusActionDone() {
  statusAction.value = null
  await refresh()
}

/** The header menu's terminate, or the cancel of a scheduled one. */
const terminationAction = ref<ParticipantTerminationAction | null>(null)

function openTerminationAction(kind: ParticipantTerminationAction['kind']) {
  const participantId = profile.value?.participantId
  const status = profile.value?.status
  if (participantId && (status === 'Active' || status === 'Suspended')) terminationAction.value = { participantId, name: legalName.value, kind, status }
}

async function terminationActionDone() {
  terminationAction.value = null
  await refresh()
}
</script>

<template>
  <div class="px-10 py-9">
    <nav :aria-label="t('common.breadcrumb')" class="text-meta text-ink-secondary">
      <RouterLink to="/admin/participants" data-testid="participant-detail-back" class="text-ink-secondary hover:underline">{{
        t('participantsList.title')
      }}</RouterLink>
      <template v-if="legalName">
        /
        <span class="font-medium text-ink">{{ legalName }}</span>
      </template>
    </nav>

    <ServiceUnavailable v-if="status === 'error'" @retry="load(props.participantId)" />

    <div
      v-else-if="status === 'not-found'"
      data-testid="participant-detail-not-found"
      class="mt-4.5 rounded-card border border-line bg-white px-6 py-8"
    >
      <h1 class="text-modal-title font-semibold text-ink">{{ t('participantDetail.notFound.title') }}</h1>
      <p class="mt-2 max-w-prose text-body-sm leading-relaxed text-ink-secondary">
        {{ t('participantDetail.notFound.body') }}
      </p>
    </div>

    <div v-else-if="status === 'ready' && profile" data-testid="participant-detail">
      <!-- Which company this is: the same head as the request page (team FigJam feedback, 4 Dec 2026). -->
      <DetailHeaderCard
        testid="participant-detail-header-card"
        :title="legalName"
        :identifiers="[registerHeadline, euidHeadline]"
        :country-code="countryCode"
        :country-name="countryCode ? regionName(countryCode, locale) : null"
        :date="headerDate"
        :summary="[headLegalForm, profile.legalEntity?.city, asks.businessKind]"
      >
        <template #actions>
          <div data-testid="participant-actions" class="flex items-center gap-2">
          <StatusChip v-if="shownStatus" :status="shownStatus" size="large" data-testid="participant-detail-status-chip" />
          <MoreActionsMenu
            v-if="!terminated && (profile.status === 'Active' || profile.status === 'Suspended')"
            :label="t('participantDetail.moreActions')"
            trigger-testid="participant-header-menu-toggle"
            menu-testid="participant-header-menu-panel"
          >
            <MoreActionsItem v-if="assessable && !assessmentOpen" data-testid="reassess-participant-button" @select="startReassessment">
              {{ t('assessment.card.start') }}
            </MoreActionsItem>
            <MoreActionsItem v-if="!suspended" data-testid="suspend-participant-button" tone="caution" @select="openStatusAction('suspend')">
              {{ t('participantDetail.menu.suspend') }}
            </MoreActionsItem>
            <MoreActionsItem v-else data-testid="reactivate-participant-button" tone="accent" @select="openStatusAction('reactivate')">
              {{ t('participantDetail.menu.reactivate') }}
            </MoreActionsItem>
            <MoreActionsItem v-if="terminationScheduled" data-testid="cancel-termination-button" @select="openTerminationAction('cancel')">
              {{ t('participantDetail.menu.cancelTermination') }}
            </MoreActionsItem>
            <MoreActionsItem v-else data-testid="terminate-participant-button" tone="destructive" @select="openTerminationAction('terminate')">
              {{ t('participantDetail.menu.terminate') }}
            </MoreActionsItem>
          </MoreActionsMenu>
          </div>
        </template>
      </DetailHeaderCard>

      <StatusBanner v-if="banner" v-bind="banner" class="mb-5.5" :data-testid="terminated ? 'participant-terminated-banner' : terminationScheduled ? 'participant-scheduled-termination-banner' : 'participant-suspended-banner'" />

      <div class="@container">
        <div
          class="grid grid-cols-1 items-start gap-5 @participant-split:grid-cols-(--participant-detail-columns) @participant-split:gap-x-0"
          :style="{ '--participant-detail-columns': `minmax(47rem, ${mainShare}%) 1.5rem minmax(24rem, 1fr)` }"
        >
          <div id="participant-main-column" class="@container/main flex min-w-0 flex-col gap-5">
            <SectionCard
              :title="t('participantDetail.people.title')"
              :count="people.length ? String(people.length) : undefined"
              data-testid="participant-people"
            >
              <template v-if="users !== undefined" #actions>
                <RouterLink
                  :to="{ name: 'admin-users', query: { participant: props.participantId } }"
                  data-testid="participant-users-page-link"
                  class="inline-flex items-center gap-1 text-meta font-semibold text-accent hover:underline focus-visible:rounded-mark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >{{ t('participantDetail.people.usersPage') }} <LucideIcon name="arrow-right" />
                </RouterLink>
              </template>
              <p v-if="people.length === 0" data-testid="participant-people-empty" class="text-body-sm text-ink-secondary">
                {{ t('participantDetail.people.empty') }}
              </p>
              <UsersTable
                v-else
                :rows="peopleRows"
                :columns="peopleColumns"
                layout="participant-detail"
                openable
                @open="selectedPersonId = $event.id"
              >
                <template #actions="{ row }">
                  <UserActionsMenu
                    v-if="row.person.user && !terminated"
                    :user="row.person.user"
                    :participant-id="props.participantId"
                    :last-admin="row.person.user.id === lastAdminId"
                    @action="support = { user: row.person.user!, action: $event }"
                  />
                </template>
              </UsersTable>
            </SectionCard>
            <SectionCard
              :title="t('participantDetail.systems.title')"
              :count="systemsCount || undefined"
              data-testid="participant-systems"
            >
              <template #actions>
                <RouterLink
                  :to="{ name: 'admin-systems', query: { participant: props.participantId } }"
                  data-testid="participant-systems-list-link"
                  class="inline-flex items-center gap-1 text-meta font-semibold text-accent hover:underline focus-visible:rounded-mark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  >{{ t('participantDetail.systems.inList') }} <LucideIcon name="arrow-right" />
                </RouterLink>
              </template>
              <p v-if="systems.length === 0" data-testid="participant-systems-empty" class="text-body-sm text-ink-secondary">
                {{ t('participantDetail.systems.empty') }}
              </p>
              <ParticipantSystemsTable
                v-else
                :systems="systems"
                :participant-suspended="suspended"
                :readonly="terminated"
                @suspend="systemAction = { system: $event, kind: 'suspend' }"
                @lift="systemAction = { system: $event, kind: 'lift' }"
                @open="selectedSystem = $event"
              />
            </SectionCard>
            <!-- A terminated participant keeps its assessments, to read. -->
            <SectionCard
              v-if="assessable || (terminated && assessments.length > 0)"
              :title="t('assessment.card.title')"
              data-testid="participant-assessments"
            >
              <template v-if="assessable" #actions>
                <span :title="assessmentOpen ? t('assessment.card.startOpen') : undefined">
                  <ControlButton
                    size="md"
                    data-testid="participant-reassess"
                    :busy="assessmentRunning"
                    :disabled="starting"
                    @click="reassess"
                  >
                    {{ t('assessment.card.start') }}
                  </ControlButton>
                </span>
              </template>
              <ParticipantAssessmentsTable :assessments="assessments" />
            </SectionCard>

            <!-- The review's own cards, stacked as in its step 1: the register's extract, the participant's details, the
                 fetched identifiers (designer). -->
            <div class="-mt-2.5 flex flex-col">
              <DataCard
                v-if="registerExtract"
                :rows="extractRows"
                data-testid="participant-registration"
                head-testid="participant-register-extract"
              >
                <template #head>
                  <ReviewDocumentCard
                    :evidence="registerExtract"
                    :title="t('participantDetail.registration.extract')"
                    :meta="registerExtractMeta"
                    :logo="registerLogo(countryCode)"
                    :status="registerExtractStatus"
                    head-only
                    status-marker
                  >
                    <template v-if="asks.registerExtractRetrievedAt && !terminated" #actions>
                      <button
                        type="button"
                        data-testid="participant-refetch-register"
                        :disabled="refetching"
                        :title="t('details.review.action.refetch')"
                        class="h-8 shrink-0 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink disabled:cursor-wait disabled:opacity-50 enabled:hover:bg-canvas"
                        @click="refetchRegister"
                      >
                        <span aria-hidden="true">↻</span>
                        {{ refetching ? t('details.review.action.refetching') : t('details.review.action.refetchShort') }}
                      </button>
                    </template>
                  </ReviewDocumentCard>
                </template>
              </DataCard>
              <DataCard :rows="companyRows" :heading="t('participantDetail.company.title')" data-testid="participant-company" />
              <DataCard :rows="fetchedIdentifierRows" data-testid="participant-identifiers">
                <template #head>
                  <SourceHead :logo="euFlag" :title="t('details.review.identifier.heading')" :meta="registerExtractMeta || t('details.review.identifier.metaNoDate')">
                    <template v-if="!terminated" #actions>
                      <button
                        type="button"
                        data-testid="participant-refetch-identifiers"
                        :disabled="refetchingIdentifiers"
                        :title="t('details.review.identifier.refetch.title')"
                        class="h-8 shrink-0 cursor-pointer rounded-control border border-line-strong bg-white px-3 text-label font-medium text-ink disabled:cursor-wait disabled:opacity-50 enabled:hover:bg-canvas"
                        @click="refetchIdentifiers"
                      >
                        <span aria-hidden="true">↻</span>
                        {{ refetchingIdentifiers ? t('details.review.action.refetching') : t('details.review.action.refetchShort') }}
                      </button>
                    </template>
                  </SourceHead>
                </template>
              </DataCard>
            </div>

            <SectionCard :title="t('participantDetail.activity.title')" data-testid="participant-activity">
              <p v-if="timeline.length === 0" data-testid="participant-activity-empty" class="text-body-sm text-ink-secondary">
                {{ t('participantDetail.activity.empty') }}
              </p>
              <ActivityTimeline v-else :events="shownTimeline" />
              <ShowAllToggle
                v-if="timeline.length > ACTIVITY_PREVIEW"
                v-model:expanded="allActivity"
                class="mt-3"
                :count="timeline.length"
                data-testid="participant-activity-toggle"
              />
            </SectionCard>
          </div>

          <ColumnSplitter
            v-model="mainShare"
            class="hidden @participant-split:flex"
            :min="MAIN_SHARE_MIN"
            :max="MAIN_SHARE_MAX"
            :initial="MAIN_SHARE_DEFAULT"
            controls="participant-main-column"
            :label="t('details.review.splitter.label')"
          />

          <aside class="flex min-w-0 flex-col gap-5">
            <!-- The request page's own documents panel: the same search, filter and tags, read only here. -->
            <DocumentKindsPanel
              :kinds="documentKinds"
              :documents="documentEvidence"
              :meta-of="metaOfDocument"
              :status-of="statusOfDocument"
              :status-note-of="provedLabel"
              readonly
              data-testid="participant-documents"
              @enlarge="enlargeEvidence"
            >
              <template #actions="{ evidence }">
                <span
                  v-if="noteCounts[evidence.id!]"
                  class="flex flex-col items-end gap-0.5 text-note @max-md/doc:items-start"
                >
                  <span v-if="noteCounts[evidence.id!]" data-testid="document-note-count" class="text-ink-muted">{{
                    t('participantDetail.documents.notes', { count: noteCounts[evidence.id!] }, noteCounts[evidence.id!]!)
                  }}</span>
                </span>
              </template>
              <template v-if="asks.onboardingRequestId" #notes="{ evidence }">
                <NotesTab :request-id="asks.onboardingRequestId" :document-id="evidence.id" dense @success="readNoteCounts" />
              </template>
            </DocumentKindsPanel>
          </aside>
        </div>
      </div>
    </div>

    <ParticipantStatusDialog :action="statusAction" @cancel="statusAction = null" @done="statusActionDone" />
    <TerminateParticipantDialog :action="terminationAction" @cancel="terminationAction = null" @done="terminationActionDone" />

    <SystemSuspendDialog :action="systemAction" @cancel="systemAction = null" @done="systemActionDone" />

    <SystemDetailsModal v-if="selectedSystem" :system="selectedSystem" @close="selectedSystem = undefined" />
    <DetailsModal
      v-if="selectedPerson"
      test-id="user-details"
      :title="selectedPerson.name"
      :subtitle="selectedPersonSubtitle"
      :status="selectedPerson.status"
      :rows="personRows(selectedPerson.person)"
      :activity="personActivity"
      @close="selectedPersonId = null"
    />
    <UserSupportDialog
      :user="support?.user"
      :action="support?.action"
      :participant-id="props.participantId"
      :participant-name="legalName"
      @close="support = null"
      @done="supportDone"
    />
    <AppToast />

    <DocumentPreviewModal
      v-if="previewDocument?.documentId"
      :document-id="previewDocument.documentId"
      :file-name="previewDocument.fileName ?? ''"
      @close="previewDocument = null"
    >
      <template v-if="asks.onboardingRequestId" #notes>
        <NotesTab
          :request-id="asks.onboardingRequestId"
          :document-id="previewDocument.evidence.id"
          @success="readNoteCounts"
        />
      </template>
    </DocumentPreviewModal>
    <EvidenceDetailsModal v-if="inspectEvidence" :evidence="inspectEvidence" @close="inspectEvidence = null" />
  </div>
</template>
