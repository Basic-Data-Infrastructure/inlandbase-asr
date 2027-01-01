import { mockPdf as samplePdf } from '@/data/mock/mockPdf'
import { ANOTHER_REGISTRATION_QUERY } from '@/auth/publicIntake'
import type { OnboardingRequest, OnboardingStatus, ParticipantSummary } from '@/data'
import {
  areMockSubmitsFailing,
  areMockSystemCreatesFailing,
  areMockTermsChanged,
  hideMockSystems,
  IN_PROGRESS_REQUEST_ID,
  type InProgressStage,
  type InProgressCountry,
  addMockApplicantTaggedRequests,
  tagMockDocument,
  keepOnlyMockRequests,
  leaveMockViewerAlone,
  makeMockSubmitsFail,
  makeMockSystemCreatesFail,
  matchMockEherkenning,
  mockParticipantViewer,
  reactivateMockParticipantUserEarlier,
  setMockParticipantUserSignIn,
  failMockUserActions,
  mockUserActionsFail,
  mockCancelledBy,
  mockRevokedSignatories,
  mockSignatoryInvitation,
  mockOnboardingDataSource as mock,
  publishMockTermsVersion,
  resetMockOnboardingData,
  seedMockCountryParticipant,
  seedMockInformationRequest,
  seedMockInProgressRequest,
  sendBackMockTaggedRequest,
  setMockBlockedParticipants,
  setMockParticipantSummaries,
  setMockParticipantViewer,
  setMockCancelledBy,
  setMockRevokedSignatories,
  setMockSignatoryInvitation,
  type MockRevokedSignatory,
} from '@/data/mock'
import { APPLICANT_TAGGED_REQUEST_BY_COUNTRY } from '@/data/mock/applicantTaggedRequests'
import { COUNTRY_PARTICIPANTS, countryParticipantSummary, type CountryParticipant } from '@/data/mock/countryParticipantFixtures'
import { PARTICIPANT_ID, PARTICIPANT_SUMMARIES_SINGLE } from '@/data/mock/participantFixtures'
import type { MockViewer } from '@/data/mock/participantUserFixtures'
import { IDENTITY_TYPE_ID } from '@/lib/documentTypes'
import { seedMockVerificationDraft } from '@/views/applicant/wizard/verificationDraft'
import type { InvitationStatus } from '@/lib/signatoryInvitation'
import { isAccessBlocked } from '@/lib/organisationAccess'
import type { MockPage, MockScenarios, MockState, PortalRoute } from '@/mockToolbar'
import { screenPage } from '@/mockToolbar/screens'
import { routes } from '@/router'
import { APP_ERROR_PATH } from '@/router/paths'

/**
 * The participant portal's phases, pages and states for the mock toolbar. Each page's label is its route's screen
 * name (`bdi-core/portal-shared/design/DESIGN.md` § Names). The signed-in phases are the same person, Arda, at a different
 * point in their life with the register; the public phase is anyone, before signing in.
 */

/** The facts the phase and state predicates below are read from. */
export interface ParticipantSnapshot {
  readonly requestCount: number
  readonly participantStatus: ParticipantSummary['status'] | 'none'
  /** The country of the caller's one participant; absent when there is none, or more than one. */
  readonly participantCountry?: string
  /** How many organisations the caller has access to, blocked ones included. */
  readonly organisationCount: number
  /** How many of them the caller's own account was deactivated for (MOCK DESIGN: see `setMockBlockedParticipants`). */
  readonly blockedOrganisationCount: number
  readonly systemCount: number
  /** Whether the register administrator asked the participant for information it has not answered yet. */
  readonly informationRequested: boolean
  readonly archivedSystemCount: number
  readonly addSystem?: 'form' | 'invalid' | 'failed'
  /** The status of the Onboarding Request a details page or the wizard shows; absent on other screens. */
  readonly requestStatus?: OnboardingStatus
  /** The country of the Onboarding Request a details page shows; absent on other screens. */
  readonly requestCountry?: string
  /** The country of the public register on screen; absent on every other page. */
  readonly country?: string
  /** The country of the request the wizard shows (it names the request in the query); absent elsewhere. */
  readonly wizardCountry?: string
  /** The wizard step the route opens, 1 when it names none. The wizard does not write later steps back to the URL. */
  readonly wizardStep: number
  /** The eHerkenning step-up outcome the wizard route carries back (`stepup`) that a state names; absent otherwise. */
  readonly stepUpOutcome?: StepUpOutcome
  /** The register lookup answer the wizard route asks the mock for (`kvk`); absent when it names none. */
  readonly kvkLookup?: string
  /** The country a wizard state asks the register for (`?country=BE`); absent for the Dutch one. */
  readonly lookupCountry?: string
  /** Whether the mock fails every submit, for the wizard's "Error [submit failed]" state. */
  readonly submitsFail: boolean
  /** Whether a newer terms version became current after the listed requests signed theirs. */
  readonly termsChanged: boolean
  /** Who signs, when a wizard state opens with Step 2's upload path already answered (`?signer=`). */
  readonly signer?: string
  /** The wizard opens as the invited signatory (`?as=signatory`), not as the requestor. */
  readonly asSignatory: boolean
  /** Where the invitation on the request on screen stands; absent when there is none. */
  readonly invitationStatus?: InvitationStatus
  /** Whether the requestor invited a signatory on a listed request, so it waits for them. */
  readonly signatoryInvited: boolean
  /** The other person cancelled the request (MOCK DESIGN: see `setMockCancelledBy`). */
  readonly cancelledByOther: boolean
  /** How many signatories lost access to the request on screen (MOCK DESIGN: see `setMockRevokedSignatories`). */
  readonly revokedSignatories: number
  /** The last signatory would not sign, and nobody is invited now. */
  readonly signatoryRefused: boolean
  /** Who the signed-in person is on the Users page: its participant admin, or a user without that role. */
  readonly viewer: MockViewer
  /** How many people the Users page lists, the signed-in person included. */
  readonly userCount: number
  /** Whether the Users page opens on its Invite user form (`?invite=1`). */
  readonly inviteOpen: boolean
  /** Whether the Invite user form opens filled in with a deactivated user's address, to reactivate them (`?invite=deactivated`). */
  readonly inviteDeactivated: boolean
  /** Whose details the Users page shows (`?user=<id>`), if anyone's. */
  readonly openUser: string | undefined
  /** Whether the user whose details show was reactivated after a deactivation. */
  readonly openUserReactivated: boolean
  /** The row action the Users page opens its confirmation for (`?deactivate=<id>`, `?passwordReset=<id>`), if any. */
  readonly userAction: 'deactivate' | 'reactivate' | 'passwordReset' | undefined
  /** Whether support actions fail, for the password reset that does not go through. */
  readonly userActionsFail: boolean
  /** What the Users page shows about a colleague's sign-in: an open password reset, an external login, or deactivated by the association. */
  readonly userSignIn: 'resetOpen' | 'external' | 'associationInactive' | undefined
  /** How the deactivate confirmation opens in the mock (`&reason=typed`, `&reason=missing`); absent when empty. */
  readonly reasonScenario: 'typed' | 'missing' | undefined
}

/** The eHerkenning outcomes a wizard state comes back with: "not-completed" and "could-not-match". */
type StepUpOutcome = 'abandoned' | 'mismatch'

function isStepUpOutcome(value: unknown): value is StepUpOutcome {
  return value === 'abandoned' || value === 'mismatch'
}

/** Fixture requests, by status: see `@basic-data-infrastructure/core-ui/data/mock/fixtures.ts`. */
// Rotterdam Trade, sent from the wizard with every document tagged: the same request the admin reviews.
const NEEDS_REVIEW_REQUEST = 'a1a1a1a1-0000-4000-8000-000000000001'
const SENT_BACK_REQUEST = '33333333-3333-3333-3333-333333333333'
const DECLINED_REQUEST = '55555555-5555-5555-5555-555555555555'
const APPROVED_REQUEST = '44444444-4444-4444-4444-444444444444'
const CANCELLED_REQUEST = '66666666-6666-6666-6666-666666666666'
const ARCHIVED_REQUEST = '77777777-7777-7777-7777-777777777777'

/** Only these requests in the applicant's list; the in-review one is Rotterdam Trade, which the wizard sent. */
function onlyRequests(...ids: string[]): void {
  addMockApplicantTaggedRequests()
  keepOnlyMockRequests(ids)
}

/** The applicant's one Onboarding Request, not submitted yet and filled in up to `stage`. */
function onlyInProgressRequest(stage: InProgressStage, country: InProgressCountry = 'NL'): () => void {
  return () => {
    keepOnlyMockRequests([])
    seedMockInProgressRequest(stage, country)
  }
}

/**
 * The requestor filled the request in and invited the signatory, who has not submitted it yet. The invitation is open,
 * accepted (the signatory signed in and has the request) or expired (nobody used it in time).
 */
function waitingForSignatory(status: InvitationStatus = 'pending'): () => void {
  return () => {
    keepOnlyMockRequests([])
    seedMockInProgressRequest('details')
    setMockSignatoryInvitation(IN_PROGRESS_REQUEST_ID, { ...INVITED_SIGNER.NL, status })
  }
}

/** A signatory who lost access `daysAgo` days ago. */
function revokedSignatory(fullName: string, reason: MockRevokedSignatory['reason'], daysAgo: number): MockRevokedSignatory {
  const email = `${fullName.toLowerCase().replace(/[^a-z]+/g, '.')}@rotterdamtrade.example`
  return { fullName, email, reason, at: new Date(Date.now() - daysAgo * 86_400_000).toISOString() }
}

/** The requestor chose again and again: five earlier signatories lost access, replaced or refusing, newest first. */
function waitingAfterManySignatories(): void {
  waitingForSignatory()()
  setMockRevokedSignatories(IN_PROGRESS_REQUEST_ID, [
    revokedSignatory('Sanne Bakker', 'replaced', 1),
    revokedSignatory('Pieter Jansen', 'refused', 2),
    revokedSignatory('Lisa de Boer', 'replaced', 3),
    revokedSignatory('Mark Visser', 'replaced', 4),
    revokedSignatory('Eva Smit', 'refused', 5),
  ])
}

/** The invited signatory would not sign: nobody is invited now, and the requestor picks someone else. */
function signatoryRefused(): void {
  keepOnlyMockRequests([])
  seedMockInProgressRequest('details')
  setMockRevokedSignatories(IN_PROGRESS_REQUEST_ID, [{ ...revokedSignatory(INVITED_SIGNER.NL.fullName, 'refused', 0), email: INVITED_SIGNER.NL.email }])
}

/** Sent back by the register team after the requestor invited the signatory: the signatory resubmits. */
function sentBackWithSignatory(): void {
  keepOnlyMockRequests([SENT_BACK_REQUEST])
  // The signatory submitted it, so they had accepted the invitation.
  setMockSignatoryInvitation(SENT_BACK_REQUEST, { ...INVITED_SIGNER.BE, status: 'accepted' })
}

/** Cancelled by the other person: the signatory (seen by the requestor), or the requestor (seen by the signatory). */
function cancelledBy(name: string): () => void {
  return () => {
    keepOnlyMockRequests([CANCELLED_REQUEST])
    setMockCancelledBy(CANCELLED_REQUEST, name)
  }
}

/**
 * A state of the Application status page: one Onboarding Request in this status, opened on its own page. It is
 * seeded alone in the list, unless `seed` sets it up some other way.
 */
function statusState(
  id: string,
  label: string,
  status: OnboardingStatus,
  requestId: string,
  seed: () => void = () => keepOnlyMockRequests([requestId]),
) {
  return {
    id,
    label,
    path: `/my-requests/${requestId}`,
    seed,
    holds: (snapshot: ParticipantSnapshot) => snapshot.requestStatus === status,
  } satisfies MockState<ParticipantSnapshot>
}

/**
 * The request the wizard sent from each country, in review: the same request the admin portal's Request details page
 * for that country opens on. The Dutch one keeps the plain id.
 */
function needsReviewState(country: keyof typeof APPLICANT_TAGGED_REQUEST_BY_COUNTRY): MockState<ParticipantSnapshot> {
  const requestId = APPLICANT_TAGGED_REQUEST_BY_COUNTRY[country]
  const state = statusState(
    country === 'NL' ? 'needs-review' : `needs-review-${country.toLowerCase()}`,
    `Needs review — ${COUNTRY_LABEL[country]}`,
    'NeedsReview',
    requestId,
    () => onlyRequests(requestId),
  )
  return { ...state, holds: (snapshot) => state.holds(snapshot) && snapshot.requestCountry === country }
}

/** How a wizard state differs from the plain step: an eHerkenning outcome to come back with, or a failing submit. */
interface WizardVariant {
  readonly stepUp?: StepUpOutcome
  readonly submitsFail?: boolean
  /** The register lookup answer Step 1 gets, see `useRegisterLookup`. */
  readonly kvk?: string
  /** A Belgian or German request; absent for the Dutch one. */
  readonly country?: InProgressCountry
  /** Step 2 answered on the upload path: two tagged documents, and who signs. */
  readonly signer?: 'self' | 'other'
  /** The invited signatory opens the request. */
  readonly asSignatory?: boolean
  /** The invitation the requestor sent ran out; only with `signer: 'other'`. */
  readonly invitationExpired?: boolean
}

/** A readable synthetic PDF, using the same generator as the admin preview. */
function mockPdf(name: string): File {
  return new File([samplePdf(name, ['Example document for the application preview.', 'Synthetic sample — no personal data.'])], name, { type: 'application/pdf' })
}

/** The two files a request from each country uploads on Step 2: its register extract and its articles. */
const STEP_2_FILES: Record<InProgressCountry, readonly [extract: string, articles: string]> = {
  NL: ['kvk-uittreksel.pdf', 'statuten.pdf'],
  BE: ['kbo-uittreksel.pdf', 'statuten.pdf'],
  DE: ['handelsregisterauszug.pdf', 'gesellschaftsvertrag.pdf'],
}

/** The colleague the applicant invites to sign, at the request's own company. */
const INVITED_SIGNER: Record<InProgressCountry, { fullName: string; email: string }> = {
  NL: { fullName: 'Jan de Vries', email: 'jan.devries@rotterdamtrade.example' },
  BE: { fullName: 'Lotte Peeters', email: 'lotte.peeters@scheldtfreight.example' },
  DE: { fullName: 'Jonas Becker', email: 'jonas.becker@rhein-kontor.example' },
}

/** Answers "who signs" as if the requestor did Step 2 by hand: two tagged documents and an ID copy, or the invitation. */
async function answerStep2ByUpload(
  request: OnboardingRequest,
  signer: 'self' | 'other',
  country: InProgressCountry,
  invitationExpired = false,
): Promise<void> {
  const requestId = request.id ?? IN_PROGRESS_REQUEST_ID
  // Someone else signs: the invitation is all Step 2 asks of the requestor; the signatory verifies later.
  if (signer === 'other') {
    const invitation = { ...INVITED_SIGNER[country], status: invitationExpired ? 'expired' : 'pending' } as const
    setMockSignatoryInvitation(requestId, invitation)
    seedMockVerificationDraft({ signer, invitation })
    return
  }
  const identifierId = request.identifiers?.[0]?.id
  if (!identifierId) return
  const [extractFile, articlesFile] = STEP_2_FILES[country]
  const extract = await mock.uploadEvidenceDocument(requestId, identifierId, mockPdf(extractFile))
  const articles = await mock.uploadEvidenceDocument(requestId, identifierId, mockPdf(articlesFile))
  const idCopy = await mock.uploadEvidenceDocument(requestId, identifierId, mockPdf('id-kopie.pdf'))
  // Saved with the uploads, so the request page shows the same tags the wizard does.
  tagMockDocument(requestId, extract.id ?? '', { kind: 'register-extract' })
  tagMockDocument(requestId, articles.id ?? '', { kind: 'articles' })
  tagMockDocument(requestId, idCopy.id ?? '', { kind: IDENTITY_TYPE_ID })
  seedMockVerificationDraft({
    method: 'document',
    signer,
    tags: {
      [extract.id ?? '']: ['register-extract'],
      [articles.id ?? '']: ['articles'],
      [idCopy.id ?? '']: [IDENTITY_TYPE_ID],
    },
  })
}

/** A state of the wizard: the Onboarding Request filled in far enough that the wizard opens on this step. */
function wizardState(id: string, label: string, step: 1 | 2 | 3, stage: InProgressStage, variant: WizardVariant = {}) {
  const stepUp = variant.stepUp ? `&stepup=${variant.stepUp}` : ''
  const submitsFail = variant.submitsFail ?? false
  const kvk = variant.kvk ? `&kvk=${variant.kvk}` : ''
  const country = variant.country ? `&country=${variant.country}` : ''
  const signer = variant.signer ? `&signer=${variant.signer}` : ''
  const asSignatory = variant.asSignatory ?? false
  const as = asSignatory ? '&as=signatory' : ''
  return {
    id,
    label,
    path: `/my-requests/apply?requestId=${IN_PROGRESS_REQUEST_ID}&step=${step}${stepUp}${kvk}${country}${signer}${as}`,
    seed: async () => {
      keepOnlyMockRequests([])
      const request = seedMockInProgressRequest(stage, variant.country)
      if (variant.signer) await answerStep2ByUpload(request, variant.signer, variant.country ?? 'NL', variant.invitationExpired)
      if (submitsFail) makeMockSubmitsFail()
      // The signatory came in through an invitation they accepted, so saying they will not sign has one to end.
      if (asSignatory && !mockSignatoryInvitation(IN_PROGRESS_REQUEST_ID)) {
        setMockSignatoryInvitation(IN_PROGRESS_REQUEST_ID, { ...INVITED_SIGNER[variant.country ?? 'NL'], status: 'accepted' })
      }
    },
    holds: (snapshot: ParticipantSnapshot) =>
      snapshot.wizardStep === step &&
      snapshot.stepUpOutcome === variant.stepUp &&
      snapshot.kvkLookup === variant.kvk &&
      snapshot.lookupCountry === variant.country &&
      snapshot.submitsFail === submitsFail &&
      snapshot.signer === variant.signer &&
      snapshot.asSignatory === asSignatory &&
      (snapshot.invitationStatus === 'expired') === (variant.invitationExpired ?? false),
  } satisfies MockState<ParticipantSnapshot>
}

/** The register lookup's answers on Step 1, for a request with only the intake filled in. */
function lookupStates(register: 'KvK' | 'KBO', country?: InProgressCountry) {
  return ([
    ['checking', 'checking'],
    ['found', 'found'],
    ['wrong-format', 'wrong format'],
    ['not-found', 'not found'],
    ['inactive', 'not active'],
    ['participant', 'already a participant'],
    ['unavailable', 'unreachable'],
  ] as const).map(([kvk, label]) =>
    wizardState(`step-1-${register.toLowerCase()}-${kvk}`, `Step 1 · ${register} ${label}`, 1, 'started', { kvk, country }),
  )
}

/** Step 3 after Step 2 was answered by upload: the applicant signs, or invited a colleague; and a submit that fails. */
function uploadedStep3States(country?: InProgressCountry) {
  const states = [
    wizardState('step-3-documents-self', 'Step 3 · Documents, self signs', 3, 'details', { signer: 'self', country }),
    wizardState('step-2-invite-sent', 'Step 2 · Invite sent', 2, 'details', { signer: 'other', country }),
    wizardState('step-2-invite-expired', 'Step 2 · Invite expired', 2, 'details', { signer: 'other', country, invitationExpired: true }),
    wizardState('step-3-invite-sent', 'Step 3 · Invite sent', 3, 'details', { signer: 'other', country }),
  ]
  // The Dutch page shows the failed submit after eHerkenning; abroad, upload is the only way to Step 3.
  if (!country) return states
  return [
    ...states,
    wizardState('step-3-submit-failed', 'Step 3 · Error [submit failed]', 3, 'details', {
      signer: 'self',
      country,
      submitsFail: true,
    }),
  ]
}

const wizardPage = screenPage(routes, 'my-request-apply')

/** The Dutch wizard's plain Step 1; a sent-back request also opens on Step 1, and has its own state. */
const nlStep1 = (() => {
  const state = wizardState('step-1', 'Step 1 · Default', 1, 'details')
  return {
    ...state,
    holds: (snapshot: ParticipantSnapshot) => state.holds(snapshot) && snapshot.requestStatus !== 'SentBack',
  } satisfies MockState<ParticipantSnapshot>
})()

/**
 * The invited signatory's wizard, one page per country: they land on Step 1 from the invitation, check the
 * organisation, verify themselves on Step 2 and sign and submit on Step 3. The requestor filled the request in first.
 */
function signatoryWizardPages() {
  const COUNTRIES = [
    ['NL', 'Netherlands'],
    ['BE', 'Belgium'],
    ['DE', 'Germany'],
  ] as const
  return COUNTRIES.map(([code, name]) => {
    const country = code === 'NL' ? undefined : code
    const asSignatory = true
    return {
      id: `signatory-wizard-${code.toLowerCase()}`,
      ...wizardPage,
      label: `Signatory — ${name}`,
      holds: (snapshot: ParticipantSnapshot) => snapshot.wizardCountry === code && snapshot.asSignatory,
      path: `/my-requests/apply?requestId=${IN_PROGRESS_REQUEST_ID}${country ? `&country=${country}` : ''}&as=signatory`,
      states: [
        wizardState('step-1', 'Step 1 · Welcome', 1, 'details', { country, asSignatory }),
        wizardState('step-2', 'Step 2 · Default', 2, 'details', { country, asSignatory }),
        ...(code === 'NL' ? [wizardState('step-3', 'Step 3 · eHerkenning', 3, 'verified', { asSignatory })] : []),
        wizardState('step-3-documents', 'Step 3 · Documents', 3, 'details', { signer: 'self', country, asSignatory }),
      ],
    }
  })
}

/** Where the invitation on this request stands; an invitation without a status is open. */
function invitationStatusOf(requestId: string | undefined): InvitationStatus | undefined {
  const invitation = mockSignatoryInvitation(requestId)
  return invitation ? (invitation.status ?? 'pending') : undefined
}

/** The request the route shows: the details page carries it in the path, the wizard in the query. */
function shownRequestId(route: PortalRoute): string | undefined {
  const id = route.params.id ?? route.query?.requestId
  return typeof id === 'string' ? id : undefined
}

function stepOf(route: PortalRoute): number {
  const step = Number(route.query?.step)
  return step === 2 || step === 3 ? step : 1
}

/** North Sea's TMS link, the system with an edit history: see `bdi-core/portal-shared/src/data/mock/northSeaFixture.ts`. */
const SYSTEM = '00000000-0000-4000-8000-000000000c11'

async function suspendParticipant(): Promise<void> {
  keepOnlyMockRequests([APPROVED_REQUEST])
  // The mock does not cascade a participant's suspension to its systems the way the service does, so the seed does.
  for (const system of (await mock.listMySystems(PARTICIPANT_ID)) ?? []) {
    if (system.id) await mock.suspendMySystem(system.id, 'Participant suspended')
  }
  await mock.suspendParticipant(PARTICIPANT_ID, 'Membership fee unpaid')
}

function param(route: PortalRoute, name: string): string | undefined {
  const value = route.params[name]
  return typeof value === 'string' ? value : undefined
}

const defaultState = { id: 'default', label: 'Default', holds: () => true }

/** The caller's organisations: North Sea, and the Belgian and German companies the admin portal shows too. */
function seedSeveralOrganisations(blocked: readonly string[] = []): void {
  const others = COUNTRY_PARTICIPANTS.map((country) => {
    seedMockCountryParticipant(country)
    return countryParticipantSummary(country)
  })
  setMockParticipantSummaries([...PARTICIPANT_SUMMARIES_SINGLE, ...others])
  setMockBlockedParticipants(blocked)
}

/** The organisation switcher lives in the topbar's org chip, so its states sit on the page sign-in opens. */
const overview: MockPage<ParticipantSnapshot> = {
  id: 'landing',
  ...screenPage(routes, 'participant-overview'),
  path: '/participant',
  states: [
    {
      // No seed: the reset already leaves one organisation, and the suspended phase's suspension must survive.
      id: 'default',
      label: 'One organisation',
      holds: (snapshot) => snapshot.organisationCount <= 1 && !snapshot.informationRequested,
    },
    ...(['NL', 'BE', 'DE'] as const).map((country) => ({
      id: country === 'NL' ? 'information-requested' : `information-requested-${country.toLowerCase()}`,
      label: `Information requested (reassessment) — ${{ NL: 'Netherlands', BE: 'Belgium', DE: 'Germany' }[country]}`,
      seed: () => seedMockInformationRequest(country),
      holds: (snapshot: ParticipantSnapshot) =>
        snapshot.organisationCount <= 1 && snapshot.informationRequested && (snapshot.participantCountry ?? 'NL') === country,
    })),
    {
      id: 'several',
      label: 'Several organisations',
      seed: () => seedSeveralOrganisations(),
      holds: (snapshot) => snapshot.organisationCount > 1 && snapshot.blockedOrganisationCount === 0,
    },
    {
      id: 'blocked',
      label: 'Access blocked',
      seed: () => seedSeveralOrganisations([countryParticipantSummary('DE').participantId!]),
      holds: (snapshot) => snapshot.blockedOrganisationCount > 0,
    },
  ],
}

const myOrganisation: MockPage<ParticipantSnapshot> = {
  id: 'my-organisation',
  ...screenPage(routes, 'participant-profile'),
  path: '/participant/profile',
  states: [defaultState],
}

const COUNTRY_LABEL: Record<'NL' | CountryParticipant, string> = { NL: 'Netherlands', BE: 'Belgium', DE: 'Germany' }

/**
 * The active participant's organisation page, once per onboarding country: the same company the admin portal's
 * Participant details shows for that country. Arda stays the person signed in; only the participant changes.
 */
const myOrganisationByCountry: MockPage<ParticipantSnapshot> = {
  ...myOrganisation,
  states: [
    { id: 'default', label: 'Netherlands', holds: (snapshot) => snapshot.participantCountry === 'NL' && snapshot.viewer === 'admin' },
    ...([
      ['signatory', 'Netherlands — signatory'],
      ['user', 'Netherlands — IT responsible (read-only)'],
    ] as const).map(([viewer, label]) => ({
      id: viewer,
      label,
      seed: () => setMockParticipantViewer(viewer),
      holds: (snapshot: ParticipantSnapshot) => snapshot.participantCountry === 'NL' && snapshot.viewer === viewer,
    })),
    ...COUNTRY_PARTICIPANTS.map((country) => ({
      id: country.toLowerCase(),
      label: COUNTRY_LABEL[country],
      seed: () => {
        seedMockCountryParticipant(country)
        setMockParticipantSummaries([countryParticipantSummary(country)])
      },
      holds: (snapshot: ParticipantSnapshot) => snapshot.participantCountry === country,
    })),
  ],
}

const systemDetails: MockPage<ParticipantSnapshot> = {
  id: 'system-details',
  ...screenPage(routes, 'system-detail'),
  path: `/participant/systems/detail/${SYSTEM}`,
  states: [defaultState],
}

/** The two terminal screens, in every signed-in phase: either can end any navigation. */
const errorPages: MockPage<ParticipantSnapshot>[] = [
  { id: 'error-page', ...screenPage(routes, 'app-error'), path: APP_ERROR_PATH, states: [defaultState] },
  {
    id: 'page-not-found',
    ...screenPage(routes, 'not-found'),
    path: '/page-that-does-not-exist',
    states: [defaultState],
  },
]

/**
 * The public register in each country it serves; `/` is the Netherlands. The mock is always signed in, and the page
 * sends a signed-in caller away unless it asks for a further registration, so each path carries that flag.
 */
const PUBLIC_REGISTER_BY_COUNTRY: readonly (readonly [country: string, label: string, path: string])[] = [
  ['nl', 'Netherlands', `/?${ANOTHER_REGISTRATION_QUERY}=1`],
  ['be', 'Belgium', `/register/be?${ANOTHER_REGISTRATION_QUERY}=1`],
  ['de', 'Germany', `/register/de?${ANOTHER_REGISTRATION_QUERY}=1`],
]

/**
 * The Users page as each role sees it: the participant admin sees every account state and can invite, a normal user
 * sees everyone but the inactive users. The empty states leave the signed-in person alone in the organisation.
 */
function usersState(id: string, label: string, viewer: MockViewer, alone: boolean): MockState<ParticipantSnapshot> {
  return {
    id,
    label,
    seed: () => {
      setMockParticipantViewer(viewer)
      if (alone) leaveMockViewerAlone()
    },
    holds: (snapshot) =>
      !snapshot.inviteOpen && !snapshot.openUser && !snapshot.userAction && !snapshot.userSignIn && snapshot.viewer === viewer && (snapshot.userCount <= 1) === alone,
  }
}

/**
 * One user's details on the Users page, as the participant admin opens them from a row. `reactivated` first has the
 * participant admin deactivate and reactivate them, so the details show who reactivated them and when.
 */
function detailsState(id: string, label: string, userId: string, reactivated = false): MockState<ParticipantSnapshot> {
  return {
    id,
    label,
    path: `/participant/users?user=${userId}`,
    seed: () => {
      setMockParticipantViewer('admin')
      if (reactivated) reactivateMockParticipantUserEarlier(PARTICIPANT_ID, userId)
    },
    holds: (snapshot) => snapshot.openUser === userId && snapshot.viewer === 'admin' && snapshot.openUserReactivated === reactivated && !snapshot.userSignIn,
  }
}

/** The active colleague the deactivate states pick, and the deactivated one the reactivate state picks. */
const ACTIVE_COLLEAGUE = 'pu-joost'
const INACTIVE_COLLEAGUE = 'pu-rob'

/** A row action's confirmation on the Users page, opened from the ⋮ menu: deactivate (empty, filled, error) or reactivate. */
function userActionState(
  id: string,
  label: string,
  action: 'deactivate' | 'reactivate',
  reason?: 'typed' | 'missing',
): MockState<ParticipantSnapshot> {
  const userId = action === 'deactivate' ? ACTIVE_COLLEAGUE : INACTIVE_COLLEAGUE
  return {
    id,
    label,
    path: `/participant/users?${action}=${userId}${reason ? `&reason=${reason}` : ''}`,
    seed: () => setMockParticipantViewer('admin'),
    holds: (snapshot) => snapshot.userAction === action && snapshot.reasonScenario === reason && snapshot.viewer === 'admin',
  }
}

/** A colleague whose password reset is open, who signs in elsewhere, or whom the association deactivated, in the list or with their details open. */
function userSignInState(id: string, label: string, signIn: NonNullable<ParticipantSnapshot['userSignIn']>, details = false): MockState<ParticipantSnapshot> {
  return {
    id,
    label,
    path: details ? `/participant/users?user=${ACTIVE_COLLEAGUE}` : undefined,
    seed: () => {
      setMockParticipantViewer('admin')
      if (signIn === 'associationInactive') {
        setMockParticipantUserSignIn(PARTICIPANT_ID, INACTIVE_COLLEAGUE, { deactivatedBy: null, deactivatedByAssociation: true, deactivationReason: null })
        return
      }
      setMockParticipantUserSignIn(PARTICIPANT_ID, ACTIVE_COLLEAGUE, signIn === 'external'
        ? { externalLogin: true }
        : { passwordResetAt: new Date().toISOString() })
    },
    holds: (snapshot) => snapshot.userSignIn === signIn && !snapshot.userAction && !!snapshot.openUser === details,
  }
}

/** The forced password reset's confirmation, and the same one after the identity provider did not answer. */
function passwordResetState(id: string, label: string, fails: boolean): MockState<ParticipantSnapshot> {
  return {
    id,
    label,
    path: `/participant/users?passwordReset=${ACTIVE_COLLEAGUE}${fails ? '&failed=1' : ''}`,
    seed: () => {
      setMockParticipantViewer('admin')
      if (fails) failMockUserActions()
    },
    holds: (snapshot) => snapshot.userAction === 'passwordReset' && snapshot.userActionsFail === fails,
  }
}

const users: MockPage<ParticipantSnapshot> = {
  id: 'users',
  ...screenPage(routes, 'participant-users'),
  path: '/participant/users',
  states: [
    usersState('admin', 'Default (admin)', 'admin', false),
    usersState('signatory', 'Signatory (admin rights)', 'signatory', false),
    usersState('user', 'Normal user', 'user', false),
    usersState('admin-empty', 'Empty (admin)', 'admin', true),
    usersState('user-empty', 'Empty (normal user)', 'user', true),
    {
      id: 'invite',
      label: 'Invite user (form)',
      path: '/participant/users?invite=1',
      seed: () => setMockParticipantViewer('admin'),
      holds: (snapshot) => snapshot.inviteOpen && !snapshot.inviteDeactivated && snapshot.viewer === 'admin',
    },
    {
      id: 'invite-deactivated',
      label: 'Invite user (deactivated address)',
      path: '/participant/users?invite=deactivated',
      seed: () => setMockParticipantViewer('admin'),
      holds: (snapshot) => snapshot.inviteDeactivated && snapshot.viewer === 'admin',
    },
    detailsState('details-active', 'User details (active)', ACTIVE_COLLEAGUE),
    detailsState('details-invited', 'User details (invited)', 'pu-lotte'),
    detailsState('details-expired', 'User details (invitation expired)', 'pu-sanne'),
    detailsState('details-revoked', 'User details (invitation revoked)', 'pu-daan'),
    detailsState('details-inactive', 'User details (inactive)', INACTIVE_COLLEAGUE),
    detailsState('details-reactivated', 'User details (reactivated)', ACTIVE_COLLEAGUE, true),
    detailsState('details-own', 'User details (own account)', 'pu-arda'),
    userActionState('deactivate', 'Deactivate user (empty)', 'deactivate'),
    userActionState('deactivate-reason', 'Deactivate user (reason typed)', 'deactivate', 'typed'),
    userActionState('deactivate-no-reason', 'Deactivate user (reason missing)', 'deactivate', 'missing'),
    userActionState('reactivate', 'Reactivate user', 'reactivate'),
    passwordResetState('password-reset', 'Force password reset', false),
    passwordResetState('password-reset-fails', 'Force password reset (fails)', true),
    userSignInState('password-reset-open', 'Password reset open', 'resetOpen'),
    userSignInState('details-password-reset', 'User details (password reset open)', 'resetOpen', true),
    userSignInState('external-login', 'External login', 'external'),
    userSignInState('inactive-by-association', 'Inactive (by ASR admin)', 'associationInactive'),
  ],
}

/** The German participant, where the signed-in person's own access was deactivated; their other two stay open. */
const DEACTIVATED_PARTICIPANT = () => countryParticipantSummary('DE').participantId!

/** What an invited colleague sees when their link expired, was revoked or was replaced. */
const userInvitationEnded: MockPage<ParticipantSnapshot> = {
  id: 'user-invitation-ended',
  ...screenPage(routes, 'user-invitation-ended'),
  path: '/user-invitation-ended',
  states: [defaultState],
}

/** What a person whose access to a participant was deactivated sees for it: from the org switcher, or at sign-in. */
const noAccess: MockPage<ParticipantSnapshot> = {
  id: 'no-access',
  ...screenPage(routes, 'no-access'),
  path: '/no-access',
  states: [
    {
      id: 'default',
      label: 'From the switcher',
      path: `/no-access/${DEACTIVATED_PARTICIPANT()}`,
      seed: () => seedSeveralOrganisations([DEACTIVATED_PARTICIPANT()]),
      holds: (snapshot) => snapshot.organisationCount > 1,
    },
    {
      // Their only participant: sign-in opens the overview, and the org chip sends them on to No access for it.
      id: 'only-participant',
      label: 'Only participant (at sign-in)',
      path: '/participant',
      seed: () => {
        setMockParticipantSummaries([...PARTICIPANT_SUMMARIES_SINGLE])
        setMockBlockedParticipants([PARTICIPANT_ID])
      },
      holds: (snapshot) => snapshot.organisationCount === 1 && snapshot.blockedOrganisationCount === 1,
    },
  ],
}

const SYSTEMS_PATH = '/participant/systems'
const MANY_SYSTEMS_COUNT = 20

const mySystems: MockPage<ParticipantSnapshot> = {
  id: 'my-systems',
  ...screenPage(routes, 'participant-systems'),
  path: SYSTEMS_PATH,
  states: [
    {
      id: 'has-systems',
      label: 'Few systems',
      holds: (snapshot) => !snapshot.addSystem && snapshot.systemCount > snapshot.archivedSystemCount &&
        snapshot.systemCount < MANY_SYSTEMS_COUNT,
    },
    {
      id: 'many',
      label: 'Many systems',
      seed: async () => {
        const services = ['TMS', 'WMS', 'EDI', 'Track & Trace']
        const sites = ['Rotterdam', 'Antwerpen', 'Hamburg', 'Bremen', 'Duisburg', 'Utrecht']
        for (const site of sites) {
          for (const service of services) await mock.createMySystem(PARTICIPANT_ID, `${service} ${site}`)
        }
      },
      holds: (snapshot) => !snapshot.addSystem && snapshot.systemCount >= MANY_SYSTEMS_COUNT &&
        snapshot.systemCount > snapshot.archivedSystemCount,
    },
    {
      id: 'empty',
      label: 'No systems',
      seed: () => hideMockSystems(PARTICIPANT_ID),
      holds: (snapshot) => !snapshot.addSystem && snapshot.systemCount === 0,
    },
    {
      id: 'only-archived',
      label: 'Only archived systems',
      seed: async () => {
        for (const system of (await mock.listMySystems(PARTICIPANT_ID)) ?? []) {
          if (system.id && !system.archived) await mock.archiveMySystem(system.id, 'Replaced')
        }
      },
      holds: (snapshot) => !snapshot.addSystem && snapshot.systemCount > 0 &&
        snapshot.systemCount === snapshot.archivedSystemCount,
    },
    {
      id: 'add',
      label: 'Add system',
      path: `${SYSTEMS_PATH}/${PARTICIPANT_ID}?addSystem=form`,
      holds: (snapshot) => snapshot.addSystem === 'form',
    },
    {
      id: 'add-invalid',
      label: 'Add system (field error)',
      path: `${SYSTEMS_PATH}/${PARTICIPANT_ID}?addSystem=invalid`,
      holds: (snapshot) => snapshot.addSystem === 'invalid',
    },
    {
      id: 'add-failed',
      label: 'Add system (failed)',
      path: `${SYSTEMS_PATH}/${PARTICIPANT_ID}?addSystem=failed`,
      seed: makeMockSystemCreatesFail,
      holds: (snapshot) => snapshot.addSystem === 'failed',
    },
  ],
}

export const participantScenarios: MockScenarios<ParticipantSnapshot> = {
  reset: resetMockOnboardingData,

  async snapshot(route) {
    const requestId = shownRequestId(route)
    const stepUp = route.query?.stepup
    const addSystem = route.query?.addSystem
    const [requests, participants, request] = await Promise.all([
      mock.listMyOnboardingRequests(),
      mock.listMyParticipants(),
      requestId ? mock.getMyOnboardingRequest(requestId) : undefined,
    ])
    const sole = participants.length === 1 ? participants[0] : undefined
    const systems = sole?.participantId ? await mock.listMySystems(sole.participantId) : undefined
    const team = sole?.participantId ? await mock.listMyParticipantUsers(sole.participantId) : undefined
    return {
      requestCount: requests.length,
      participantStatus: sole?.status ?? 'none',
      participantCountry: sole?.countryCode ?? undefined,
      organisationCount: participants.length,
      blockedOrganisationCount: participants.filter((summary) => isAccessBlocked(summary.participantId)).length,
      systemCount: systems?.length ?? 0,
      informationRequested: sole?.participantId ? !!(await mock.getMyInformationRequest(sole.participantId)) : false,
      archivedSystemCount: systems?.filter((system) => system.archived).length ?? 0,
      addSystem: addSystem === 'form' || addSystem === 'invalid' ||
        (addSystem === 'failed' && areMockSystemCreatesFailing()) ? addSystem : undefined,
      requestStatus: request?.status,
      requestCountry: request ? request.intakeCountry ?? request.countryCode ?? 'NL' : undefined,
      country: param(route, 'country'),
      wizardCountry: typeof route.query?.requestId === 'string' ? request?.intakeCountry ?? request?.countryCode ?? undefined : undefined,
      wizardStep: stepOf(route),
      stepUpOutcome: isStepUpOutcome(stepUp) ? stepUp : undefined,
      kvkLookup: typeof route.query?.kvk === 'string' ? route.query.kvk : undefined,
      lookupCountry: typeof route.query?.country === 'string' ? route.query.country : undefined,
      signer: typeof route.query?.signer === 'string' ? route.query.signer : undefined,
      asSignatory: route.query?.as === 'signatory',
      invitationStatus: invitationStatusOf(requestId),
      signatoryInvited: requests.some((listed) => mockSignatoryInvitation(listed.id) !== null),
      cancelledByOther: requests.some((listed) => mockCancelledBy(listed.id) !== null),
      revokedSignatories: mockRevokedSignatories(requestId).length,
      signatoryRefused: mockSignatoryInvitation(requestId) === null && mockRevokedSignatories(requestId)[0]?.reason === 'refused',
      submitsFail: areMockSubmitsFailing(),
      termsChanged: areMockTermsChanged(),
      viewer: mockParticipantViewer(),
      userCount: team?.users.length ?? 0,
      inviteOpen: route.query?.invite === '1' || route.query?.invite === 'deactivated',
      inviteDeactivated: route.query?.invite === 'deactivated',
      openUser: typeof route.query?.user === 'string' ? route.query.user : undefined,
      openUserReactivated: !!team?.users.find((user) => user.id === route.query?.user)?.reactivatedAt,
      userAction: typeof route.query?.deactivate === 'string' ? 'deactivate' : typeof route.query?.reactivate === 'string' ? 'reactivate' : typeof route.query?.passwordReset === 'string' ? 'passwordReset' : undefined,
      userActionsFail: mockUserActionsFail(),
      userSignIn: team?.users.some((user) => user.externalLogin) ? 'external' : team?.users.some((user) => user.deactivatedByAssociation) ? 'associationInactive' : team?.users.some((user) => user.passwordResetAt) ? 'resetOpen' : undefined,
      reasonScenario: route.query?.reason === 'typed' || route.query?.reason === 'missing' ? route.query.reason : undefined,
    }
  },

  phases: [
    {
      id: 'applicant',
      label: 'Applicant',
      icon: 'pi-file-edit',
      seed: () => setMockParticipantSummaries([]),
      holds: (snapshot) => snapshot.participantStatus === 'none' && snapshot.organisationCount === 0,
      pages: [
        {
          id: 'requests',
          ...screenPage(routes, 'my-requests'),
          path: '/my-requests',
          states: [
            {
              id: 'default',
              label: 'Default (one application)',
              seed: () => onlyRequests(NEEDS_REVIEW_REQUEST),
              holds: (snapshot) => snapshot.requestCount === 1 && !snapshot.signatoryInvited && !snapshot.asSignatory,
            },
            {
              id: 'waiting-for-signatory',
              label: 'Waiting for signatory',
              seed: waitingForSignatory(),
              holds: (snapshot) => snapshot.signatoryInvited && !snapshot.asSignatory,
            },
            {
              id: 'as-signatory',
              label: 'As signatory',
              path: '/my-requests?as=signatory',
              seed: waitingForSignatory('accepted'),
              holds: (snapshot) => snapshot.asSignatory,
            },
            {
              id: 'multiple',
              label: 'Multiple applications',
              seed: () => onlyRequests(NEEDS_REVIEW_REQUEST, SENT_BACK_REQUEST, DECLINED_REQUEST),
              holds: (snapshot) => snapshot.requestCount > 1 && !snapshot.asSignatory,
            },
            {
              id: 'empty',
              label: 'Empty',
              seed: () => keepOnlyMockRequests([]),
              holds: (snapshot) => snapshot.requestCount === 0,
            },
          ],
        },
        {
          id: 'my-request-details',
          ...screenPage(routes, 'my-request-details'),
          path: `/my-requests/${NEEDS_REVIEW_REQUEST}`,
          states: [
            {
              ...statusState('in-progress', 'In progress', 'InProgress', IN_PROGRESS_REQUEST_ID, onlyInProgressRequest('started')),
              holds: (snapshot) =>
                snapshot.requestStatus === 'InProgress' && !snapshot.signatoryInvited && snapshot.revokedSignatories === 0 && !snapshot.asSignatory,
            },
            {
              ...statusState('waiting-for-signatory', 'In progress · waiting for signatory', 'InProgress', IN_PROGRESS_REQUEST_ID, waitingForSignatory()),
              holds: (snapshot) =>
                snapshot.requestStatus === 'InProgress' && snapshot.invitationStatus === 'pending' && snapshot.revokedSignatories === 0 && !snapshot.asSignatory,
            },
            {
              ...statusState('signatories-revoked', 'In progress · waiting, earlier signatories revoked', 'InProgress', IN_PROGRESS_REQUEST_ID, waitingAfterManySignatories),
              holds: (snapshot) =>
                snapshot.requestStatus === 'InProgress' && snapshot.invitationStatus === 'pending' && snapshot.revokedSignatories > 0 && !snapshot.asSignatory,
            },
            {
              ...statusState('signatory-refused', 'In progress · signatory refused', 'InProgress', IN_PROGRESS_REQUEST_ID, signatoryRefused),
              holds: (snapshot) => snapshot.requestStatus === 'InProgress' && snapshot.signatoryRefused && !snapshot.asSignatory,
            },
            {
              ...statusState('signatory-accepted', 'In progress · signatory accepted', 'InProgress', IN_PROGRESS_REQUEST_ID, waitingForSignatory('accepted')),
              holds: (snapshot) => snapshot.requestStatus === 'InProgress' && snapshot.invitationStatus === 'accepted' && !snapshot.asSignatory,
            },
            {
              ...statusState('invitation-expired', 'In progress · invitation expired', 'InProgress', IN_PROGRESS_REQUEST_ID, waitingForSignatory('expired')),
              holds: (snapshot) => snapshot.requestStatus === 'InProgress' && snapshot.invitationStatus === 'expired' && !snapshot.asSignatory,
            },
            {
              ...statusState('as-signatory', 'In progress · as signatory', 'InProgress', IN_PROGRESS_REQUEST_ID, waitingForSignatory('accepted')),
              path: `/my-requests/${IN_PROGRESS_REQUEST_ID}?as=signatory`,
              holds: (snapshot) => snapshot.requestStatus === 'InProgress' && snapshot.asSignatory,
            },
            ...(['NL', ...COUNTRY_PARTICIPANTS] as const).map(needsReviewState),
            {
              ...statusState('sent-back', 'Sent back', 'SentBack', SENT_BACK_REQUEST),
              holds: (snapshot) => snapshot.requestStatus === 'SentBack' && !snapshot.signatoryInvited && !snapshot.asSignatory,
            },
            {
              ...statusState('sent-back-signatory-invited', 'Sent back · signatory invited', 'SentBack', SENT_BACK_REQUEST, sentBackWithSignatory),
              holds: (snapshot) => snapshot.requestStatus === 'SentBack' && snapshot.signatoryInvited && !snapshot.asSignatory,
            },
            {
              ...statusState('sent-back-as-signatory', 'Sent back · as signatory', 'SentBack', SENT_BACK_REQUEST, sentBackWithSignatory),
              path: `/my-requests/${SENT_BACK_REQUEST}?as=signatory`,
              holds: (snapshot) => snapshot.requestStatus === 'SentBack' && snapshot.asSignatory,
            },
            statusState('approved', 'Approved', 'Approved', APPROVED_REQUEST),
            statusState('declined', 'Declined', 'Declined', DECLINED_REQUEST),
            {
              ...statusState('cancelled', 'Cancelled', 'Cancelled', CANCELLED_REQUEST),
              holds: (snapshot) => snapshot.requestStatus === 'Cancelled' && !snapshot.cancelledByOther,
            },
            {
              ...statusState('cancelled-by-signatory', 'Cancelled · by the signatory', 'Cancelled', CANCELLED_REQUEST, cancelledBy(INVITED_SIGNER.NL.fullName)),
              holds: (snapshot) => snapshot.requestStatus === 'Cancelled' && snapshot.cancelledByOther && !snapshot.asSignatory,
            },
            {
              // The mock's requestor is the signed-in applicant, Arda Yilmaz.
              ...statusState('cancelled-as-signatory', 'Cancelled · by the requestor, as signatory', 'Cancelled', CANCELLED_REQUEST, cancelledBy('Arda Yilmaz')),
              path: `/my-requests/${CANCELLED_REQUEST}?as=signatory`,
              holds: (snapshot) => snapshot.requestStatus === 'Cancelled' && snapshot.asSignatory,
            },
            statusState('archived', 'Archived', 'Archived', ARCHIVED_REQUEST),
          ],
        },
        // One wizard page per country, as the admin portal splits the request details: each lists only the states
        // a request from that country can reach. Only the Netherlands has eHerkenning; Germany has no register lookup.
        {
          id: 'application-wizard-nl',
          ...wizardPage,
          label: `${wizardPage.label} — Netherlands`,
          holds: (snapshot) => snapshot.wizardCountry === 'NL' && !snapshot.asSignatory,
          path: `/my-requests/apply?requestId=${IN_PROGRESS_REQUEST_ID}`,
          states: [
            nlStep1,
            // The register lookup, on a request with only the intake filled in, so the found address fills it.
            ...lookupStates('KvK'),
            wizardState('step-2', 'Step 2 · Default', 2, 'details'),
            wizardState('step-2-kvk-unavailable', 'Step 2 · KvK unreachable', 2, 'details', { kvk: 'unavailable' }),
            wizardState('step-2-not-completed', 'Step 2 · not-completed', 2, 'details', { stepUp: 'abandoned' }),
            wizardState('step-2-could-not-match', 'Step 2 · could-not-match', 2, 'details', { stepUp: 'mismatch' }),
            wizardState('step-3', 'Step 3 · Default', 3, 'verified'),
            ...uploadedStep3States(),
            wizardState('step-3-submit-failed', 'Step 3 · Error [submit failed]', 3, 'verified', { submitsFail: true }),
            // The sent-back request reopens on Step 1, with the message open.
            {
              id: 'sent-back-terms-changed',
              label: 'Sent back · terms changed',
              path: `/my-requests/apply?requestId=${APPLICANT_TAGGED_REQUEST_BY_COUNTRY.NL}`,
              seed: () => {
                onlyRequests(APPLICANT_TAGGED_REQUEST_BY_COUNTRY.NL)
                sendBackMockTaggedRequest(
                  APPLICANT_TAGGED_REQUEST_BY_COUNTRY.NL,
                  'The terms have changed since you signed them. Please sign the new version.',
                  false,
                )
                matchMockEherkenning(APPLICANT_TAGGED_REQUEST_BY_COUNTRY.NL)
                publishMockTermsVersion('3.0.0')
              },
              holds: (snapshot) => snapshot.requestStatus === 'SentBack' && snapshot.termsChanged,
            },
          ],
        },
        {
          id: 'application-wizard-be',
          ...wizardPage,
          label: `${wizardPage.label} — Belgium`,
          holds: (snapshot) => snapshot.wizardCountry === 'BE' && !snapshot.asSignatory,
          path: `/my-requests/apply?requestId=${IN_PROGRESS_REQUEST_ID}&country=BE`,
          states: [
            // Belgium's own request (Scheldt Freight, as on the admin's Belgium page), sent back. It reopens the wizard on
            // Step 1; listed first, so it wins over Step 1 · Default.
            {
              id: 'sent-back',
              label: 'Sent back',
              path: `/my-requests/apply?requestId=${APPLICANT_TAGGED_REQUEST_BY_COUNTRY.BE}`,
              seed: () => {
                onlyRequests(APPLICANT_TAGGED_REQUEST_BY_COUNTRY.BE)
                sendBackMockTaggedRequest(
                  APPLICANT_TAGGED_REQUEST_BY_COUNTRY.BE,
                  'The board resolution is not signed by a director of the company. Please upload a new one, signed by a director.',
                )
              },
              holds: (snapshot) => snapshot.requestStatus === 'SentBack',
            },
            wizardState('step-1', 'Step 1 · Default', 1, 'details', { country: 'BE' }),
            ...lookupStates('KBO', 'BE'),
            wizardState('step-2', 'Step 2 · Default', 2, 'details', { country: 'BE' }),
            wizardState('step-2-kbo-unavailable', 'Step 2 · KBO unreachable', 2, 'details', {
              kvk: 'unavailable',
              country: 'BE',
            }),
            ...uploadedStep3States('BE'),
          ],
        },
        {
          id: 'application-wizard-de',
          ...wizardPage,
          label: `${wizardPage.label} — Germany`,
          holds: (snapshot) => snapshot.wizardCountry === 'DE' && !snapshot.asSignatory,
          path: `/my-requests/apply?requestId=${IN_PROGRESS_REQUEST_ID}&country=DE`,
          states: [
            wizardState('step-1', 'Step 1 · Default', 1, 'details', { country: 'DE' }),
            wizardState('step-2', 'Step 2 · Default', 2, 'details', { country: 'DE' }),
            ...uploadedStep3States('DE'),
          ],
        },
        ...signatoryWizardPages(),
        // The invited signatory's link expired or was withdrawn: it opens nothing.
        { id: 'invitation-ended', ...screenPage(routes, 'invitation-ended'), path: '/invitation-ended', states: [defaultState] },
        { id: 'invitation-expired', ...screenPage(routes, 'invitation-expired'), path: '/invitation-expired', states: [defaultState] },
        ...errorPages,
      ],
    },
    {
      id: 'participant',
      label: 'Participant',
      icon: 'pi-building',
      seed: () => keepOnlyMockRequests([APPROVED_REQUEST]),
      holds: (snapshot) => snapshot.participantStatus === 'Active' || snapshot.organisationCount > 1,
      pages: [
        overview,
        myOrganisationByCountry,
        mySystems,
        systemDetails,
        users,
        userInvitationEnded,
        noAccess,
        ...errorPages,
      ],
    },
    {
      id: 'participant-suspended',
      label: 'Participant — suspended',
      icon: 'pi-pause-circle',
      seed: suspendParticipant,
      holds: (snapshot) => snapshot.participantStatus === 'Suspended',
      pages: [
        overview,
        myOrganisation,
        {
          ...mySystems,
          states: [{ id: 'has-systems', label: 'Has systems', holds: (snapshot) => snapshot.systemCount > 0 }],
        },
        systemDetails,
        users,
        ...errorPages,
      ],
    },
    {
      // Anyone, before signing in. It holds next to whichever phase the mock data is in, so it comes last: a page
      // the signed-in phases do not list falls back to them, not to this one.
      id: 'public',
      label: 'Public',
      icon: 'pi-globe',
      seed: () => {},
      holds: () => true,
      pages: [
        {
          id: 'public-register',
          ...screenPage(routes, 'landing', 'register'),
          path: PUBLIC_REGISTER_BY_COUNTRY[0]![2],
          states: PUBLIC_REGISTER_BY_COUNTRY.map(([country, label, path]) => ({
            id: country,
            label,
            path,
            holds: (snapshot) => (snapshot.country ?? 'nl') === country,
          })),
        },
      ],
    },
  ],
}
