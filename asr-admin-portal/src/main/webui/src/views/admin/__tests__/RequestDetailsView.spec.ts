import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { nextTick } from 'vue'

import RequestDetailsView from '@basic-data-infrastructure/admin-portal/views/admin/RequestDetailsView.vue'
import DecisionPanel from '@basic-data-infrastructure/admin-portal/views/admin/DecisionPanel.vue'
import { routes } from '@/router'
import { i18n } from '@/i18n'
import {
  ApiError,
  ConflictError,
  UpstreamTimeoutError,
  onboardingDataSource,
  type AdminOnboardingRequest,
  type Evaluation,
  type Evidence,
} from '@/data'
import { resetMockOnboardingData, setMockActivity, setMockEnrichmentRun } from '@/data/mock'
import { useOnboardingRequestsStore } from '@/stores/onboardingRequests'
import kvkFailedRun from '@/__fixtures__/enrichment-run-kvk-failed.json'
import * as wire from '@/data/mock/wire'

const SUBMITTED = '11111111-1111-1111-1111-111111111111'
const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'
const UNDER_REVIEW = '22222222-2222-2222-2222-222222222222'
const CHANGES_REQUESTED = '33333333-3333-3333-3333-333333333333'
const Approved = '44444444-4444-4444-4444-444444444444'
const ARCHIVED = '77777777-7777-7777-7777-777777777777'

let pinia: Pinia
let router: Router

// A spy that outlives its test leaks into whichever test runs next, so every describe here restores them.
afterEach(() => {
  vi.restoreAllMocks()
})

async function mountDetails(id: string) {
  router.push(`/admin/requests/${id}`)
  await router.isReady()
  const wrapper = mount(RequestDetailsView, {
    props: { requestId: id },
    global: { plugins: [pinia, router, i18n] },
    // Attached so a Dialog's mask is findable through `document`, wherever the Dialog appends it.
    attachTo: document.body,
  })
  await flushPromises()
  return wrapper
}

/**
 * The decision confirm dialog and the check-evidence modal append to the document body, so their
 * content is outside `wrapper`'s own element tree and only a document-level lookup finds it.
 * Every mount is unmounted after its test, so no stale body node is found ahead of the live one.
 */
function inBody(): DOMWrapper<HTMLElement> {
  return new DOMWrapper(document.body)
}

/** Flag/Archive/Delete collapsed into the header's kebab menu (design/admin-portal 2026-08-17). */
async function openHeaderMenu(wrapper: Awaited<ReturnType<typeof mountDetails>>) {
  await wrapper.find('[data-testid="header-menu-toggle"]').trigger('click')
}

/** Every assessment write asks for a reason first; this types one and confirms. */
const REASON = 'Checked against the source document'
async function confirmReason(wrapper: Awaited<ReturnType<typeof mountDetails>>, reason = REASON) {
  await wrapper.get('[data-testid="reason-prompt-input"]').setValue(reason)
  await wrapper.get('[data-testid="reason-prompt-confirm"]').trigger('click')
}

describe('RequestDetailsView', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-06T12:00:00Z'))
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the organisation, short reference and intake facts', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(wrapper.find('h1').text()).toBe('Nordwind Fracht GmbH')
    const ref = wrapper.find('[data-testid="details-ref"]')
    expect(ref.text()).toBe('Ref 22222222')
    expect(ref.classes()).toContain('font-mono')
    const subtitle = wrapper.find('[data-testid="details-subtitle"]').text()
    expect(subtitle).toContain('Germany')
  })

  it('shows the registered address as five discrete fields, not one combined string', async () => {
    const wrapper = await mountDetails(CHANGES_REQUESTED)

    expect(wrapper.get('[data-testid="address-street"]').text()).toContain('Havenlaan')
    expect(wrapper.get('[data-testid="address-house-number"]').text()).toContain('12')
    expect(wrapper.get('[data-testid="address-postal-code"]').text()).toContain('2030')
    expect(wrapper.get('[data-testid="address-city"]').text()).toContain('Antwerpen')
    expect(wrapper.find('[data-testid="company-details"]').text()).not.toContain(
      'Havenlaan 12, 2030',
    )
  })

  it('shows the representative\'s role and phone on the admin Overview', async () => {
    const wrapper = await mountDetails(CHANGES_REQUESTED)

    expect(wrapper.get('[data-testid="representative-name"]').text()).toContain('Marie Dubois')
    expect(wrapper.get('[data-testid="representative-role"]').text()).toContain(
      'Operations Director',
    )
    expect(wrapper.get('[data-testid="representative-phone"]').text()).toContain('+32 3 123 4567')
    expect(wrapper.get('[data-testid="representative-email"]').text()).toContain(
      'marie@harbourside.example',
    )
  })

  it('displays the primary business register identifier even when a secondary identifier is ordered first (TDR-CORE-0055)', async () => {
    const list = await onboardingDataSource.listOnboardingRequests()
    const modified = list.map((r) => {
      if (r.id === UNDER_REVIEW) {
        return {
          ...r,
          identifiers: [
            wire.identifier({
              id: 'secondary-id',
              identifierUri: { scheme: { value: 'urn:bdi:legal-id:euid' }, value: 'NLNHR.68750110' },
              label: 'EUID NLNHR.68750110',
              primary: false,
              validationStatus: 'Pending',
            }),
            wire.identifier({
              id: 'primary-id',
              identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
              label: 'KvK 68750110',
              primary: true,
              validationStatus: 'Pending',
            }),
          ],
        }
      }
      return r
    })
    const spy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue(modified)
    try {
      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.get('[data-testid="details-subtitle"]').text()).not.toContain('NLNHR.68750110')
    } finally {
      spy.mockRestore()
    }
  })

  it('shows the applicant-supplied website on the admin Overview (COMP-1009)', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(wrapper.get('[data-testid="company-website"]').text()).toContain(
      'https://nordwind-fracht.example',
    )
  })

  it("renders an unanswered website as the same '—' every other empty row uses", async () => {
    const wrapper = await mountDetails(CHANGES_REQUESTED)

    expect(wrapper.get('[data-testid="company-website"]').text()).toContain('—')
  })

  it('lists the evidence as documents with their validation status', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const documents = wrapper.findAll('[data-testid="document-row"]')
    // Register extract, mandate and the eHerkenning step-up on the HRB, the EUID's derivation, then the T&C signature.
    expect(documents).toHaveLength(5)
    const text = wrapper.text()
    expect(text).toContain('Register extract')
    expect(text).toContain('Terms & conditions signature')
    expect(documents[0].text()).toContain('Approved')
    expect(documents[1].text()).toContain('Pending')
  })

  /**
   * COMP-1187: the leading icon chip on a document-row is a neutral document marker, not a
   * verdict — the row's own `evidence-status` badge already carries the Approved/Pending/Rejected
   * colour. The chip must render identically (bg-line-soft / stroke-ink-secondary) whatever the
   * evidence's validationStatus, with no status-derived colour class of its own.
   */
  it('renders the document-row icon chip with the same neutral classes for Approved, Pending and Rejected evidence', async () => {
    const underReview = await mountDetails(UNDER_REVIEW)
    const [approvedRow, pendingRow] = underReview.findAll('[data-testid="document-row"]')
    const approvedChip = approvedRow.find('svg').element.parentElement!
    const pendingChip = pendingRow.find('svg').element.parentElement!

    const changesRequested = await mountDetails(CHANGES_REQUESTED)
    const [rejectedRow] = changesRequested.findAll('[data-testid="document-row"]')
    const rejectedChip = rejectedRow.find('svg').element.parentElement!

    for (const chip of [approvedChip, pendingChip, rejectedChip]) {
      expect(chip.className).toContain('bg-line-soft')
      expect(chip.className).not.toMatch(/status-/)
    }
    expect(approvedChip.className).toBe(pendingChip.className)
    expect(pendingChip.className).toBe(rejectedChip.className)

    for (const row of [approvedRow, pendingRow, rejectedRow]) {
      const icon = row.find('svg')
      expect(icon.classes()).toContain('stroke-ink-secondary')
      expect(icon.classes().join(' ')).not.toMatch(/status-/)
    }
  })

  /**
   * COMP-1196: the Review column (Approve/Decline/Send-back) stays in view while the left
   * column scrolls. Admin has no narrow layout to fall back to (TDR-CORE-0048 keeps the
   * admin console desktop-only), so the sticky treatment is unprefixed rather than
   * `desktop:`-gated — see the note on the template.
   */
  it('makes the Review column sticky, scrollable internally, without stretching to the left column height', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const grid = wrapper.get('[data-testid="review-column"]').element.parentElement!
    expect(grid.className).toContain('items-start')

    const reviewColumn = wrapper.get('[data-testid="review-column"]')
    expect(reviewColumn.classes()).toContain('sticky')
    expect(reviewColumn.classes()).toContain('top-[14px]')
    expect(reviewColumn.classes()).toContain('overflow-y-auto')
    expect(reviewColumn.classes().some((c) => c.startsWith('max-h-'))).toBe(true)
    expect(reviewColumn.classes().join(' ')).not.toMatch(/\bdesktop:/)
  })

  it('keeps the Activity/Notes card from collapsing and makes its tab body the scroll region', async () => {
    await onboardingDataSource.addNote(UNDER_REVIEW, 'First note.')
    await onboardingDataSource.addNote(UNDER_REVIEW, 'Second note.')
    const wrapper = await mountDetails(UNDER_REVIEW)

    const card = wrapper.get('[data-testid="details-tabs-card"]')
    expect(card.classes()).toEqual(expect.arrayContaining(['flex', 'flex-col', 'min-h-72']))
    expect(card.classes()).not.toContain('min-h-0')

    const tablist = wrapper.get('[role="tablist"]')
    expect(tablist.classes()).toContain('shrink-0')

    const body = wrapper.get('[data-testid="details-tab-body"]')
    expect(body.classes()).toEqual(expect.arrayContaining(['overflow-y-auto', 'flex-1', 'min-h-0']))
    expect(body.findAll('[data-testid="activity-event"]').length).toBeGreaterThan(0)

    await wrapper.get('[data-testid="details-tab-notes"]').trigger('click')
    await flushPromises()

    const notesBody = wrapper.get('[data-testid="details-tab-body"]')
    expect(notesBody.find('form').exists()).toBe(true)
    const noteRows = notesBody.findAll('[data-testid="note-row"]')
    expect(noteRows).toHaveLength(2)
    expect(wrapper.findAll('[data-testid="note-row"]')).toHaveLength(noteRows.length)
    // The tab body is the only scroll region: no ancestor of a note row scrolls or caps its height.
    for (const row of noteRows) {
      let ancestor = row.element.parentElement
      while (ancestor && ancestor !== notesBody.element) {
        const scrolling = [...ancestor.classList].filter((token) => /(^|:)(overflow|max-h)-/.test(token))
        expect(scrolling).toEqual([])
        ancestor = ancestor.parentElement
      }
      expect(ancestor).toBe(notesBody.element)
    }

    const all = [card, tablist, body].flatMap((w) => w.classes()).join(' ')
    expect(all).not.toMatch(/\b(sm|md|lg|xl|desktop|wide):/)
  })

  it('shows a Replace\'s superseded predecessor alongside the replacement, with no verdict buttons on it', async () => {
    const before = await onboardingDataSource.getMyOnboardingRequest(CHANGES_REQUESTED)
    const identifierId = before!.identifiers![0].id!

    await onboardingDataSource.uploadEvidenceDocument(
      CHANGES_REQUESTED,
      identifierId,
      new File(['pdf-bytes'], 'replacement.pdf'),
    )

    const wrapper = await mountDetails(CHANGES_REQUESTED)

    const documents = wrapper.findAll('[data-testid="document-row"]')
    // The replaced mandate, its replacement, and the terms signature.
    expect(documents).toHaveLength(3)

    const supersededRow = documents.find((row) =>
      row.find('[data-testid="evidence-superseded"]').exists(),
    )!
    expect(supersededRow.text()).toContain('Replaced')
    // View and Download stay offered on a superseded row — an admin still needs to read
    // what was overwritten. A superseded row has no legal verdict left, so it shows no verdict button.
    expect(supersededRow.find('button[data-testid^="evidence-"]').exists()).toBe(false)

    const replacementRow = documents.find(
      (row) => !row.find('[data-testid="evidence-superseded"]').exists(),
    )!
    expect(replacementRow.text()).not.toContain('Replaced')
  })

  describe('a document row names its uploader and the upload date and time', () => {
    // The locale's own date-and-time stamp, spelled out here rather than borrowed from the
    // view, so the host's timezone moves expected and actual alike.
    const stamp = (iso: string, locale = 'en-GB') =>
      new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZoneName: 'short',
      }).format(new Date(iso))
    const metaOf = (row: { get: (selector: string) => { text: () => string } }) =>
      row.get('[data-testid="document-row-meta"]').text().replace(/\s+/g, ' ')

    async function evidencesOf(id: string) {
      const request = await onboardingDataSource.getMyOnboardingRequest(id)
      return [
        ...(request!.identifiers ?? []).flatMap((identifier) => identifier.evidences ?? []),
        ...(request!.termsAndConditionsSigned?.evidences ?? []),
      ]
    }

    it("reads 'Uploaded by <name> · <date>, <time>' on an applicant's upload", async () => {
      const [, mandate] = await evidencesOf(UNDER_REVIEW)
      const wrapper = await mountDetails(UNDER_REVIEW)

      const [, mandateRow] = wrapper.findAll('[data-testid="document-row"]')
      expect(metaOf(mandateRow)).toBe(`Uploaded by Klaus Bauer · ${stamp(mandate.createdAt!)}`)
    })

    it('keeps the source text and names nobody on a row with no uploader', async () => {
      const [registerExtract] = await evidencesOf(UNDER_REVIEW)
      const wrapper = await mountDetails(UNDER_REVIEW)

      const [extractRow] = wrapper.findAll('[data-testid="document-row"]')
      expect(metaOf(extractRow)).toBe(`Automatic · ${stamp(registerExtract.createdAt!)}`)
    })

    // The dev seed inserts ByParticipant mandates with no created_by, so the backend
    // resolves no name for them: that row, not an Automatic one, reaches the fallback.
    it('keeps the source text and names nobody on an applicant upload whose uploader is unknown', async () => {
      const [, mandate] = await evidencesOf(UNDER_REVIEW)
      const real = onboardingDataSource.getOnboardingRequest.bind(onboardingDataSource)
      const spy = vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(async (id) => {
        const request = await real(id)
        request?.identifiers?.forEach((identifier) =>
          identifier.evidences?.forEach((evidence) => (evidence.createdBy = null)),
        )
        return request
      })
      try {
        const wrapper = await mountDetails(UNDER_REVIEW)

        const [, mandateRow] = wrapper.findAll('[data-testid="document-row"]')
        expect(mandate.source).toBe('ByParticipant')
        expect(metaOf(mandateRow)).toBe(`Provided by participant · ${stamp(mandate.createdAt!)}`)
      } finally {
        spy.mockRestore()
      }
    })

    it('shows each version of a replaced document with its own uploader and date/time', async () => {
      const [rejected] = await evidencesOf(CHANGES_REQUESTED)
      const identifierId = (await onboardingDataSource.getMyOnboardingRequest(CHANGES_REQUESTED))!
        .identifiers![0].id!
      await onboardingDataSource.uploadEvidenceDocument(
        CHANGES_REQUESTED,
        identifierId,
        new File(['pdf-bytes'], 'replacement.pdf'),
      )
      const replacement = (await evidencesOf(CHANGES_REQUESTED)).find((e) => e.id !== rejected.id)!

      const wrapper = await mountDetails(CHANGES_REQUESTED)

      const rows = wrapper.findAll('[data-testid="document-row"]')
      const supersededRow = rows.find((row) => row.find('[data-testid="evidence-superseded"]').exists())!
      const replacementRow = rows.find((row) => !row.find('[data-testid="evidence-superseded"]').exists())!
      expect(metaOf(supersededRow)).toBe(`Uploaded by Lotte Peeters · ${stamp(rejected.createdAt!)}`)
      expect(metaOf(replacementRow)).toBe(`Uploaded by Marie Dubois · ${stamp(replacement.createdAt!)}`)
    })

    it('names the signer of the T&C signature as the one who accepted it, not uploaded it', async () => {
      const evidences = await evidencesOf(UNDER_REVIEW)
      const termsIndex = evidences.findIndex((evidence) => evidence.type === 'TermsAndConditionsSignature')
      const terms = evidences[termsIndex]
      const wrapper = await mountDetails(UNDER_REVIEW)

      const termsRow = wrapper.findAll('[data-testid="document-row"]')[termsIndex]
      expect(metaOf(termsRow)).toBe(
        `Accepted by ${terms.createdBy?.name} · ${stamp(terms.createdAt!)} · Version 2.0.0`,
      )
    })

    it('is translated in nl-NL and de-DE', async () => {
      const [, mandate] = await evidencesOf(UNDER_REVIEW)

      i18n.global.locale.value = 'nl-NL'
      const dutch = await mountDetails(UNDER_REVIEW)
      expect(metaOf(dutch.findAll('[data-testid="document-row"]')[1])).toBe(
        `Geüpload door Klaus Bauer · ${stamp(mandate.createdAt!, 'nl-NL')}`,
      )

      i18n.global.locale.value = 'de-DE'
      const german = await mountDetails(UNDER_REVIEW)
      expect(metaOf(german.findAll('[data-testid="document-row"]')[1])).toBe(
        `Hochgeladen von Klaus Bauer · ${stamp(mandate.createdAt!, 'de-DE')}`,
      )
    })
  })

  it('renders the acceptance criteria from the evaluation', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const criteria = wrapper.find('[data-testid="acceptance-criteria"]').text()
    expect(criteria).toContain('This company is not yet a participant')
    expect(criteria).toContain('EUID is verified')
  })

  // There is no separate admin claim step: a NeedsReview request — submit
  // lands directly there, SUBMITTED and UNDER_REVIEW being one state — offers
  // approve/reject/sendBack immediately.
  it('offers approve/reject/sendBack directly on a NeedsReview request, with no separate claim step', async () => {
    const wrapper = await mountDetails(SUBMITTED)

    expect(wrapper.find('[data-testid="action-approve"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="action-reject"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="action-send-back"]').exists()).toBe(true)
  })

  it('approves through the confirmation modal', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    expect(inBody().text()).toContain('Approve onboarding request')

    // Approve demands a mandatory reason too, same as reject/sendBack.
    await inBody().find('[data-testid="modal-note"]').setValue('All checks satisfied.')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    const banner = wrapper.find('[data-testid="details-banner"]')
    expect(banner.text()).toContain('Approved')
    expect(wrapper.find('[data-testid="action-approve"]').exists()).toBe(false)
  })

  // dismissable-mask (index.mjs onMaskMouseDown/onMaskMouseUp): PrimeVue judges
  // by where the mousedown originated, not by a plain `click`. The header kebab's
  // Archive/Delete confirm — `header-action-modal` — is distinct from
  // DecisionPanel's own approve/decline/send-back confirm, `decision-confirm-modal`.
  it('closes the header-action confirm modal on a click on the mask itself, without archiving', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-archive"]').trigger('click')
    // The Dialog's open transition settles over a real double
    // requestAnimationFrame before its mask mousedown/mouseup listeners are
    // bound (see StatusGuidePanel.spec.ts), not a single microtask flush.
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await flushPromises()
    expect(wrapper.find('[data-testid="header-action-modal"]').exists()).toBe(true)

    const mask = inBody().find('[data-testid="header-action-modal-mask"]').element
    mask.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    mask.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    await flushPromises()

    expect(wrapper.find('[data-testid="header-action-modal"]').exists()).toBe(false)
    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-archive"]').exists()).toBe(true)
  })

  it('confirms the admission, naming the participant and the superseded applications', async () => {
    vi.spyOn(onboardingDataSource, 'approve').mockResolvedValueOnce({
      participantId: '99999999-9999-4999-8999-999999999999',
      identifiers: ['urn:iso6523:0106:68750110'],
      superseded: [
        {
          requestId: SUBMITTED,
          legalName: 'Rival Logistics B.V.',
          identifiers: ['urn:iso6523:0106:68750110'],
        },
      ],
    })
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('All checks satisfied.')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="admission-participant"]').text()).toContain(
      'Nordwind Fracht GmbH is now an active participant',
    )
    const superseded = wrapper.find('[data-testid="admission-superseded"]').text()
    expect(superseded).toContain('Rival Logistics B.V.')
    expect(superseded).toContain('urn:iso6523:0106:68750110')
  })

  it('shows no admission confirmation when the approve fails', async () => {
    vi.spyOn(onboardingDataSource, 'approve').mockRejectedValueOnce(
      new ConflictError('Cannot approve a request in status Rejected'),
    )
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('All checks satisfied.')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="admission-confirmation"]').exists()).toBe(false)
  })

  it('requires a note before confirming a rejection', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.find('[data-testid="action-reject"]').trigger('click')
    const confirm = inBody().find('[data-testid="modal-confirm"]')
    expect(confirm.attributes('disabled')).toBeDefined()

    await inBody().find('[data-testid="modal-note"]').setValue('No verifiable registration.')
    expect(inBody().find('[data-testid="modal-confirm"]').attributes('disabled')).toBeUndefined()

    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    const banner = wrapper.find('[data-testid="details-banner"]')
    expect(banner.text()).toContain('Declined')
    expect(banner.text()).toContain('No verifiable registration.')
  })

  it('shows the sent-back banner with the decision note and no actions', async () => {
    const wrapper = await mountDetails(CHANGES_REQUESTED)

    const banner = wrapper.find('[data-testid="details-banner"]')
    expect(banner.text()).toContain('Sent back')
    expect(banner.text()).toContain('Please supply a valid Chamber of Commerce extract.')
    expect(wrapper.find('[data-testid="action-approve"]').exists()).toBe(false)
  })

  it('has a Notes tab in the detail tab set, with real content', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const notesTab = wrapper.find('[data-testid="details-tab-notes"]')
    expect(notesTab.exists()).toBe(true)

    await notesTab.trigger('click')
    await flushPromises()
    expect(wrapper.find('[data-testid="notes-empty"]').exists()).toBe(true)
  })

  it('links back to the requests list', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(wrapper.find('[data-testid="details-back"]').attributes('href')).toBe(
      '/admin/requests',
    )
  })

  it('reports an unknown request instead of a blank screen', async () => {
    const wrapper = await mountDetails('00000000-0000-0000-0000-000000000000')

    expect(wrapper.text()).toContain('No onboarding request with this reference.')
  })

  it('surfaces a race-lost transition (409) instead of swallowing it', async () => {
    vi.spyOn(onboardingDataSource, 'approve').mockRejectedValueOnce(
      new ConflictError('Cannot approve a request in status Rejected'),
    )
    const wrapper = await mountDetails(UNDER_REVIEW)
    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('All checks satisfied.')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="action-error"]').text()).toContain(
      i18n.global.t('details.actionFailed'),
    )
  })

  it('offers Archive on a request under review, and soft-rejects it through its own confirm modal', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-archive"]').exists()).toBe(true)
    await wrapper.find('[data-testid="action-archive"]').trigger('click')
    expect(wrapper.text()).toContain('Soft-reject onboarding request')

    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="details-banner"]').exists()).toBe(true)
    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-archive"]').exists()).toBe(false)
  })

  // Archive is a review decision, so a request already decided some
  // other way must not offer it — the backend would refuse the call with 409.
  it('offers no Archive on an already-decided request', async () => {
    const wrapper = await mountDetails(Approved)

    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-archive"]').exists()).toBe(false)
  })

  it('renders an archived request read-only, offering Delete and no way back', async () => {
    const wrapper = await mountDetails(ARCHIVED)

    expect(wrapper.find('[data-testid="details-banner"]').exists()).toBe(true)
    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-delete"]').exists()).toBe(true)
    // The end-state offers no exit at all: no unarchive control, and no
    // re-archive or decision action either.
    expect(wrapper.find('[data-testid="action-unarchive"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-approve"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-reject"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-send-back"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="action-archive"]').exists()).toBe(false)
  })

  it("deletes an archived request permanently, worded as irreversible, and leaves for the queue", async () => {
    const wrapper = await mountDetails(ARCHIVED)

    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-delete"]').trigger('click')
    const modalText = wrapper.text()
    expect(modalText).toContain('Delete onboarding request permanently')
    expect(modalText).toContain('cannot be undone')

    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/admin/requests')
  })

  // The timeline reads the seam's own recorded events, each carrying its own dot by
  // `kind` — never a tone derived from the request's status.
  it('colors the activity timeline dot by the event\'s own kind', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    const dots = wrapper.findAll('[data-testid="activity-event-dot"]')
    expect(dots.length).toBeGreaterThan(0)
    // A freshly-mocked request has carried no marker/decision yet, so its one
    // baseline "created" event dots accent — never the old per-status tone map.
    expect(dots.some((dot) => dot.classes().includes('bg-accent'))).toBe(true)
  })

  it('flags a request through a mandatory-reason modal, showing the marker beside the status pill and unchanged status, and an activity-feed entry with the reason', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-flag"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="action-unflag"]').exists()).toBe(false)

    await wrapper.find('[data-testid="action-flag"]').trigger('click')
    expect(wrapper.text()).toContain('Flag onboarding request')
    // Mandatory reason: confirm stays disabled until one is entered.
    expect((inBody().find('[data-testid="modal-confirm"]').element as HTMLButtonElement).disabled).toBe(
      true,
    )

    await inBody().find('[data-testid="modal-note"]').setValue('Suspicious identifier reuse')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    // Status pill (via StatusChip's rendered status label) is unchanged.
    expect(wrapper.text()).toContain('Needs review')
    const marker = wrapper.find('[data-testid="marker-flagged"]')
    expect(marker.exists()).toBe(true)
    expect(wrapper.get(`[id="${marker.attributes('aria-describedby')}"]`).text()).toContain('Suspicious identifier reuse')
    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-unflag"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="action-flag"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Flagged: Suspicious identifier reuse')
  })

  it('unflags a flagged request, removing the marker and adding its own activity-feed entry, without changing status', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)
    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-flag"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('Needs a second look')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-unflag"]').trigger('click')
    expect(wrapper.text()).toContain('Unflag onboarding request')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="marker-flagged"]').exists()).toBe(false)
    await openHeaderMenu(wrapper)
    expect(wrapper.find('[data-testid="action-flag"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Needs review')
  })

  // The Overdue marker is driven by the settings store's fetched
  // threshold, not a frontend constant — a request 5 days stale is NOT
  // overdue at the default 7-day threshold, but IS overdue once the backend
  // answers a tighter 3-day threshold.
  it('re-decides the Overdue marker when the backend settings answer a tighter threshold', async () => {
    const staleId = '99999999-9999-4999-8999-999999999997'
    const fiveDaysStale: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: staleId,
      status: 'NeedsReview',
      legalName: 'Five Days Stale B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-01T12:00:00Z',
      submittedAt: '2026-07-01T12:00:00Z',
      updatedAt: '2026-07-01T12:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([fiveDaysStale])
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])
    vi.spyOn(onboardingDataSource, 'getOnboardingSettings').mockResolvedValueOnce({
      overdueThresholdDays: 3,
      overdueThresholdDaysByStatus: {},
    })

    const wrapper = await mountDetails(staleId)

    expect(wrapper.find('[data-testid="marker-overdue"]').exists()).toBe(true)
  })

  it('shows the New marker beside the status pill for a Created request nobody has touched', async () => {
    const untouchedId = '99999999-9999-4999-8999-999999999999'
    const untouched: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: untouchedId,
      status: 'Created',
      legalName: 'Just Invited Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([untouched])
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

    const wrapper = await mountDetails(untouchedId)

    expect(wrapper.find('[data-testid="marker-new"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('Created')
  })

  it('clears the New marker once the request has been touched (updatedAt set)', async () => {
    const touchedId = '99999999-9999-4999-8999-999999999998'
    const touched: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: touchedId,
      status: 'Created',
      legalName: 'Already Poked B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      updatedAt: '2026-07-06T01:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([touched])
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

    const wrapper = await mountDetails(touchedId)

    expect(wrapper.find('[data-testid="marker-new"]').exists()).toBe(false)
  })

  // The open statuses carry the admin-portal design drop's banner copy. These fixtures have no decision note, so
  // the banner renders its title and text and nothing after them.
  describe('open-status banners', () => {
    async function mountWithStatus(status: 'Created' | 'InProgress') {
      const id = '99999999-9999-4999-8999-999999999997'
      const fixture: AdminOnboardingRequest = wire.adminOnboardingRequest({
        id,
        status,
        legalName: 'Banner Freight B.V.',
        intakeCountry: 'NL',
        createdAt: '2026-07-06T00:00:00Z',
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([fixture])
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])
      return mountDetails(id)
    }

    it('shows the Created banner', async () => {
      const banner = (await mountWithStatus('Created')).find('[data-testid="details-banner"]')

      expect(banner.exists()).toBe(true)
      expect(banner.get('[data-testid="details-banner-title"]').text()).toBe('Created')
      expect(banner.get('[data-testid="details-banner-text"]').text()).toBe(
        'The request has been created, but the account is not active yet — the applicant has not confirmed it yet.',
      )
    })

    it('shows the In progress banner', async () => {
      const banner = (await mountWithStatus('InProgress')).find('[data-testid="details-banner"]')

      expect(banner.exists()).toBe(true)
      expect(banner.get('[data-testid="details-banner-title"]').text()).toBe('In progress')
      expect(banner.get('[data-testid="details-banner-text"]').text()).toBe('The applicant is still completing this request — review cannot start yet.')
    })
  })

  // A Cancelled request is the applicant's withdrawal or one the account holder refused; the details banner and the
  // decision panel beside it each say which, and never both.
  describe('Cancelled banners by cancellation reason', () => {
    async function mountCancelled(cancellationReason?: 'HolderDeclined') {
      const id = '99999999-9999-4999-8999-999999999996'
      const fixture: AdminOnboardingRequest = wire.adminOnboardingRequest({
        id,
        status: 'Cancelled',
        legalName: 'Banner Freight B.V.',
        intakeCountry: 'NL',
        createdAt: '2026-07-06T00:00:00Z',
        ...(cancellationReason ? { cancellationReason } : {}),
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([fixture])
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])
      return mountDetails(id)
    }

    it('shows the holder-declined title and text, and not the withdrawal ones', async () => {
      const wrapper = await mountCancelled('HolderDeclined')

      const banner = wrapper.get('[data-testid="details-banner"]')
      expect(banner.get('[data-testid="details-banner-title"]').text()).toBe('Not recognised by the account holder')
      expect(banner.get('[data-testid="details-banner-text"]').text()).toBe(
        'The holder of the account this request was filed against did not recognise it, so it was cancelled.',
      )
      expect(banner.text()).not.toContain('Cancelled by the applicant')
      expect(banner.text()).not.toContain('withdrew')
      expect(wrapper.get('[data-testid="decision-outcome-line"]').text()).toBe('Not recognised by the account holder')
    })

    it('shows the withdrawal title and text, and not the holder-declined ones', async () => {
      const wrapper = await mountCancelled()

      const banner = wrapper.get('[data-testid="details-banner"]')
      expect(banner.get('[data-testid="details-banner-title"]').text()).toBe('Cancelled by the applicant')
      expect(banner.get('[data-testid="details-banner-text"]').text()).toBe(
        'The applicant withdrew this request before a decision was made.',
      )
      expect(banner.text()).not.toContain('Not recognised')
      expect(wrapper.get('[data-testid="decision-outcome-line"]').text()).toBe('Cancelled by the applicant')
    })
  })

  describe('per-evidence-item verdicts', () => {
    // A closed request is read-only: the backend answers 409 not-editable to any verdict, so no button is offered.
    it.each(['Approved', 'Declined', 'Cancelled', 'Archived'] as const)(
      'offers no evidence verdict on a %s request',
      async (status) => {
        const verdictButtons = '[data-testid^="evidence-approve-"], [data-testid^="evidence-reject-"], [data-testid^="evidence-expire-"]'
        const all = await onboardingDataSource.listOnboardingRequests()
        // UNDER_REVIEW carries an Approved row (the expire candidate) and Pending ones (approve/reject).
        const open = all.find((request) => request.id === UNDER_REVIEW)!
        vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([{ ...open, status }])
        const wrapper = await mountDetails(UNDER_REVIEW)

        expect(wrapper.find('[data-testid="evidence-status"]').exists()).toBe(true)
        expect(wrapper.findAll(verdictButtons)).toHaveLength(0)
      },
    )

    it('offers exactly the verdicts legal from each evidence row\'s own status', async () => {
      const wrapper = await mountDetails(SUBMITTED)

      // eeee1111-...-001 is Pending: approve and reject, never expire.
      expect(wrapper.find('[data-testid="evidence-approve-eeee1111-0000-0000-0000-000000000001"]').exists()).toBe(
        true,
      )
      expect(wrapper.find('[data-testid="evidence-reject-eeee1111-0000-0000-0000-000000000001"]').exists()).toBe(
        true,
      )
      expect(wrapper.find('[data-testid="evidence-expire-eeee1111-0000-0000-0000-000000000001"]').exists()).toBe(
        false,
      )
    })

    it('offers only expire from an Approved evidence row', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      // eeee2222-...-001 is Approved (register extract).
      expect(wrapper.find('[data-testid="evidence-expire-eeee2222-0000-0000-0000-000000000001"]').exists()).toBe(
        true,
      )
      expect(wrapper.find('[data-testid="evidence-approve-eeee2222-0000-0000-0000-000000000001"]').exists()).toBe(
        false,
      )
    })

    it('approves a Pending evidence row, persists it, and records the verdict in the activity feed', async () => {
      const wrapper = await mountDetails(SUBMITTED)

      await wrapper.find('[data-testid="evidence-approve-eeee1111-0000-0000-0000-000000000001"]').trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      expect(
        wrapper.find('[data-testid="document-row"]').text(),
      ).toContain('Approved')

      await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
      await flushPromises()
      expect(wrapper.text()).toContain('Evidence item approved')

      // Re-opening the screen (a fresh mount against the same store) proves the verdict was persisted, standing in
      // for "visible to the next admin who opens the request".
      const reopened = await mountDetails(SUBMITTED)
      expect(
        reopened.find('[data-testid="evidence-approve-eeee1111-0000-0000-0000-000000000001"]').exists(),
      ).toBe(false)
    })

    it('rejects a resolved 409 from an already-decided evidence row instead of silently doing nothing', async () => {
      vi.spyOn(onboardingDataSource, 'approveEvidence').mockRejectedValueOnce(
        new ConflictError('Evidence is already Approved, not Pending.'),
      )
      const wrapper = await mountDetails(SUBMITTED)

      await wrapper.find('[data-testid="evidence-approve-eeee1111-0000-0000-0000-000000000001"]').trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      expect(wrapper.find('[data-testid="action-error"]').text()).toContain(i18n.global.t('details.actionFailed'))
    })

    it('shows a verdict refused by an unreachable backend in Dutch, not the backend\'s detail', async () => {
      vi.spyOn(onboardingDataSource, 'approveEvidence').mockRejectedValueOnce(
        new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
      )
      i18n.global.locale.value = 'nl-NL'
      const wrapper = await mountDetails(SUBMITTED)

      await wrapper.find('[data-testid="evidence-approve-eeee1111-0000-0000-0000-000000000001"]').trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      const shown = wrapper.get('[data-testid="action-error-message"]').text()
      expect(shown).toBe(UNREACHABLE_NL)
      expect(shown).not.toContain(UNREACHABLE_DETAIL)
    })

    it('shows a verdict that timed out in English, not the backend\'s detail', async () => {
      vi.spyOn(onboardingDataSource, 'approveEvidence').mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
      const wrapper = await mountDetails(SUBMITTED)

      await wrapper.find('[data-testid="evidence-approve-eeee1111-0000-0000-0000-000000000001"]').trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      const shown = wrapper.get('[data-testid="action-error-message"]').text()
      expect(shown).toBe(TIMEOUT_EN)
      expect(shown).not.toContain(TIMEOUT_DETAIL)
    })

    // The T&C signature is judged like every other document: its verdict goes to the generic evidence route, which
    // moves the evidence row, and the row shows that evidence's own status. SUBMITTED carries no signature in the mock
    // fixtures, so its read-one view is given a Pending one here. The signed-T&C attribute stays Pending throughout,
    // so a row that read the attribute instead of the evidence would still say Pending.
    const TERMS_SIGNATURE = 'eeee1111-0000-0000-0000-000000000002'

    function withPendingTermsSignature() {
      let evidenceStatus: 'Pending' | 'Approved' | 'Rejected' = 'Pending'
      const readOne = onboardingDataSource.getOnboardingRequest.bind(onboardingDataSource)
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(async (id: string) => {
        const real = await readOne(id)
        return real && {
        ...real,
        termsAndConditionsSigned: {
          id: 'cccc1111-0000-0000-0000-000000000001',
          validationStatus: 'Pending',
          evidences: [
            wire.evidence({
              createdAt: '2026-07-01T09:00:00Z',
              id: TERMS_SIGNATURE,
              type: 'TermsAndConditionsSignature',
              validationStatus: evidenceStatus,
              source: 'ByParticipant',
            }),
          ],
        },
      }
      })
      return (next: typeof evidenceStatus) => async () => {
        evidenceStatus = next
      }
    }

    function termsSignatureRow(wrapper: Awaited<ReturnType<typeof mountDetails>>) {
      return wrapper
        .findAll('[data-testid="document-row"]')
        .find((row) => row.text().includes('Terms & conditions signature'))
    }

    it('approves a Pending T&C signature through the generic evidence approve and shows the evidence status', async () => {
      const moveTo = withPendingTermsSignature()
      const approveSpy = vi.spyOn(onboardingDataSource, 'approveEvidence').mockImplementation(moveTo('Approved'))
      const wrapper = await mountDetails(SUBMITTED)

      await wrapper.get(`[data-testid="evidence-approve-${TERMS_SIGNATURE}"]`).trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      expect(approveSpy).toHaveBeenCalledExactlyOnceWith(SUBMITTED, TERMS_SIGNATURE, REASON)
      expect(wrapper.find('[data-testid="action-error"]').exists()).toBe(false)
      // The row reads the evidence's own new status, and an Approved signature offers no further verdict.
      expect(termsSignatureRow(wrapper)?.get('[data-testid="evidence-status"]').text()).toContain('Approved')
      expect(termsSignatureRow(wrapper)?.find('button[data-testid^="evidence-"]').exists()).toBe(false)
    })

    it('rejects a Pending T&C signature through the generic evidence reject and shows the evidence status', async () => {
      const moveTo = withPendingTermsSignature()
      const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectEvidence').mockImplementation(moveTo('Rejected'))
      const wrapper = await mountDetails(SUBMITTED)

      await wrapper.get(`[data-testid="evidence-reject-${TERMS_SIGNATURE}"]`).trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      expect(rejectSpy).toHaveBeenCalledExactlyOnceWith(SUBMITTED, TERMS_SIGNATURE, REASON)
      expect(wrapper.find('[data-testid="action-error"]').exists()).toBe(false)
      expect(termsSignatureRow(wrapper)?.get('[data-testid="evidence-status"]').text()).toContain('Rejected')
    })

    it.each([
      ['approve', ''],
      ['approve', '   '],
      ['reject', ''],
      ['reject', '   '],
    ] as const)('does not let a document %s be confirmed with the reason %j', async (verdict, blank) => {
      const spy = vi
        .spyOn(onboardingDataSource, verdict === 'approve' ? 'approveEvidence' : 'rejectEvidence')
        .mockResolvedValue(undefined)
      const wrapper = await mountDetails(SUBMITTED)
      await wrapper.get(`[data-testid="evidence-${verdict}-eeee1111-0000-0000-0000-000000000001"]`).trigger('click')

      await wrapper.get('[data-testid="reason-prompt-input"]').setValue(blank)

      expect(wrapper.get('[data-testid="reason-prompt-confirm"]').attributes('disabled')).toBeDefined()
      await wrapper.get('[data-testid="reason-prompt-confirm"]').trigger('click')
      expect(spy).not.toHaveBeenCalled()
    })

    it.each([
      ['verify', ''],
      ['verify', '   '],
      ['reject', ''],
      ['reject', '   '],
    ] as const)('does not let an identifier %s be confirmed with the reason %j', async (verdict, blank) => {
      const spy = vi
        .spyOn(onboardingDataSource, verdict === 'verify' ? 'verifyIdentifier' : 'rejectIdentifier')
        .mockResolvedValue(undefined)
      const wrapper = await mountDetails(SUBMITTED)
      await wrapper.get(`[data-testid="identifiers-card"] [data-testid^="identifier-${verdict}-"]`).trigger('click')
      await wrapper.get('[data-testid="reason-prompt-input"]').setValue(blank)

      expect(wrapper.get('[data-testid="reason-prompt-confirm"]').attributes('disabled')).toBeDefined()
      await wrapper.get('[data-testid="reason-prompt-confirm"]').trigger('click')
      expect(spy).not.toHaveBeenCalled()
    })

    it('keeps the reason prompt and the typed reason open when the write fails', async () => {
      vi.spyOn(onboardingDataSource, 'verifyIdentifier').mockRejectedValue(new Error('boom'))
      const wrapper = await mountDetails(SUBMITTED)
      await wrapper.get('[data-testid="identifiers-card"] [data-testid^="identifier-verify-"]').trigger('click')
      await wrapper.get('[data-testid="reason-prompt-input"]').setValue(REASON)

      await wrapper.get('[data-testid="reason-prompt-confirm"]').trigger('click')
      await flushPromises()

      expect(wrapper.find('[data-testid="action-error"]').exists()).toBe(true)
      expect((wrapper.get('[data-testid="reason-prompt-input"]').element as HTMLInputElement).value).toBe(REASON)
    })

    // The reason prompt opens as a modal over the page, so it is in view wherever the action was chosen.
    describe('the reason prompt opens in view, as a modal naming the action and what it applies to', () => {
      const PENDING_DOC = 'eeee1111-0000-0000-0000-000000000001'
      const APPROVED_DOC = 'eeee2222-0000-0000-0000-000000000001'

      async function pendingIdentifier() {
        const request = (await onboardingDataSource.getOnboardingRequest(SUBMITTED))!
        const pending = request.identifiers!.find((i) => i.validationStatus === 'Pending')
        expect(pending?.id).toBeTruthy()
        return pending!
      }

      function promptIn(wrapper: Awaited<ReturnType<typeof mountDetails>>) {
        expect(wrapper.findAll('[data-testid="reason-prompt"]')).toHaveLength(1)
        return wrapper.get('[data-testid="reason-prompt-dialog"] [data-testid="reason-prompt"]')
      }

      it.each([
        ['approve', 'Approve'],
        ['reject', 'Reject'],
      ] as const)('opens a document %s prompt titled with the action and the document', async (verdict, title) => {
        const wrapper = await mountDetails(SUBMITTED)
        await wrapper.get(`[data-testid="evidence-${verdict}-${PENDING_DOC}"]`).trigger('click')

        const prompt = promptIn(wrapper)
        expect(prompt.get('[data-testid="reason-prompt-title"]').text()).toBe(title)
        expect(prompt.get('[data-testid="reason-prompt-subject"]').text()).not.toBe('')
        const titleId = prompt.get('[data-testid="reason-prompt-title"]').attributes('id')
        expect(inBody().get('[role="dialog"]').attributes('aria-labelledby')).toBe(titleId)
      })

      it('opens a document expire prompt titled with the action', async () => {
        const wrapper = await mountDetails(UNDER_REVIEW)
        await wrapper.get(`[data-testid="evidence-expire-${APPROVED_DOC}"]`).trigger('click')

        expect(promptIn(wrapper).get('[data-testid="reason-prompt-title"]').text()).toBe('Expire')
      })

      it.each([
        ['verify', 'Verify'],
        ['reject', 'Reject'],
      ] as const)('opens an identifier %s prompt naming the identifier', async (action, title) => {
        const identifier = await pendingIdentifier()
        const wrapper = await mountDetails(SUBMITTED)
        await wrapper.get(`[data-testid="identifier-${action}-${identifier.id}"]`).trigger('click')

        const prompt = promptIn(wrapper)
        expect(prompt.get('[data-testid="reason-prompt-title"]').text()).toBe(title)
        expect(prompt.get('[data-testid="reason-prompt-subject"]').text()).toBe(
          identifier.identifierUri?.value || identifier.label,
        )
      })

      it('focuses the reason field when it opens', async () => {
        router.push(`/admin/requests/${SUBMITTED}`)
        await router.isReady()
        const wrapper = mount(RequestDetailsView, {
          props: { requestId: SUBMITTED },
          global: { plugins: [pinia, router, i18n] },
          attachTo: document.body,
        })
        await flushPromises()
        try {
          await wrapper.get(`[data-testid="evidence-approve-${PENDING_DOC}"]`).trigger('click')
          await flushPromises()

          expect(document.activeElement).toBe(wrapper.get('[data-testid="reason-prompt-input"]').element)
        } finally {
          wrapper.unmount()
        }
      })

      it('closes on Cancel and sends nothing', async () => {
        const approve = vi.spyOn(onboardingDataSource, 'approveEvidence').mockResolvedValue(undefined)
        const wrapper = await mountDetails(SUBMITTED)
        await wrapper.get(`[data-testid="evidence-approve-${PENDING_DOC}"]`).trigger('click')
        await wrapper.get('[data-testid="reason-prompt-input"]').setValue(REASON)

        await wrapper.get('[data-testid="reason-prompt-cancel"]').trigger('click')
        await flushPromises()

        expect(wrapper.find('[data-testid="reason-prompt"]').exists()).toBe(false)
        expect(approve).not.toHaveBeenCalled()
      })

      it('opens empty after a cancelled prompt, so a reason typed for one action is never sent with another', async () => {
        const reject = vi.spyOn(onboardingDataSource, 'rejectEvidence').mockResolvedValue(undefined)
        const wrapper = await mountDetails(SUBMITTED)
        await wrapper.get(`[data-testid="evidence-approve-${PENDING_DOC}"]`).trigger('click')
        await wrapper.get('[data-testid="reason-prompt-input"]').setValue(REASON)
        await wrapper.get('[data-testid="reason-prompt-cancel"]').trigger('click')

        await wrapper.get(`[data-testid="evidence-reject-${PENDING_DOC}"]`).trigger('click')

        expect((wrapper.get('[data-testid="reason-prompt-input"]').element as HTMLTextAreaElement).value).toBe('')
        expect(wrapper.get('[data-testid="reason-prompt-confirm"]').attributes('disabled')).toBeDefined()
        expect(reject).not.toHaveBeenCalled()
      })

      it.each(['en-GB', 'nl-NL'] as const)(
        'shows a failed document write inside the prompt, typed reason kept, in %s',
        async (locale) => {
          i18n.global.locale.value = locale
          vi.spyOn(onboardingDataSource, 'rejectEvidence').mockRejectedValue(
            new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
          )
          const wrapper = await mountDetails(SUBMITTED)
          await wrapper.get(`[data-testid="evidence-reject-${PENDING_DOC}"]`).trigger('click')
          await wrapper.get('[data-testid="reason-prompt-input"]').setValue(REASON)

          await wrapper.get('[data-testid="reason-prompt-confirm"]').trigger('click')
          await flushPromises()

          const prompt = promptIn(wrapper)
          const error = prompt.get('[data-testid="reason-prompt-error"]').text()
          expect(error).not.toBe('')
          expect(error).not.toContain(UNREACHABLE_DETAIL)
          if (locale === 'nl-NL') expect(error).toBe(UNREACHABLE_NL)
          expect((prompt.get('[data-testid="reason-prompt-input"]').element as HTMLTextAreaElement).value).toBe(REASON)
          expect(prompt.get('[data-testid="reason-prompt-confirm"]').text()).toBe(
            i18n.global.t('details.evidenceVerdict.reject'),
          )
        },
      )
    })

    it('offers no verdict on an Approved T&C signature', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      // eeee2222-...-003 is an Approved signature: only a Pending one offers approve/reject, and expire is not offered.
      for (const verdict of ['approve', 'reject', 'expire']) {
        expect(wrapper.find(`[data-testid="evidence-${verdict}-eeee2222-0000-0000-0000-000000000003"]`).exists()).toBe(
          false,
        )
      }
    })

    it('renders the eHerkenning control-evidence summary as matched when the step-up matched', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.find('[data-testid="control-evidence-matched"]').exists()).toBe(true)
    })

    it.each([
      ['BE', 'NeedsReview'],
      ['DE', 'NeedsReview'],
      ['NL', 'NeedsReview'],
      ['NL', 'Approved'],
    ] as const)('renders no control-evidence row for a %s %s request without evidenceDetails', async (country, status) => {
      const absentId = '99999999-9999-4999-8999-999999999997'
      const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
        id: absentId,
        status,
        legalName: 'Fresh Freight B.V.',
        intakeCountry: country,
        createdAt: '2026-07-06T00:00:00Z',
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([request])
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

      const wrapper = await mountDetails(absentId)

      expect(wrapper.find('[data-testid="documents-card"]').exists()).toBe(true)
      expect(wrapper.text()).toContain(request.legalName)
      expect(wrapper.find('[data-testid="control-evidence-summary"]').exists()).toBe(false)
    })

    it('renders the control-evidence row as flagged for a flagged EHerkenning summary', async () => {
      const flaggedId = '99999999-9999-4999-8999-999999999995'
      const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
        id: flaggedId,
        status: 'NeedsReview',
        legalName: 'Fresh Freight B.V.',
        intakeCountry: 'NL',
        createdAt: '2026-07-06T00:00:00Z',
        evidenceDetails: {
          type: 'EHerkenning',
          matched: false,
          flagged: true,
          status: 'Rejected',
          assuranceLevel: 'HIGH',
          verifiedAt: '2026-07-05T00:00:00Z',
          details: {},
        },
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([request])
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

      const wrapper = await mountDetails(flaggedId)

      const flagged = wrapper.find('[data-testid="control-evidence-flagged"]')
      expect(flagged.exists()).toBe(true)
      expect(flagged.text()).toBe(i18n.global.t('details.controlEvidence.flagged'))
      expect(wrapper.find('[data-testid="control-evidence-matched"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="control-evidence-notYetVerified"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="control-evidence-expired"]').exists()).toBe(false)
    })

    it('renders no control-evidence summary for a present summary whose type is not EHerkenning', async () => {
      const otherTypeId = '99999999-9999-4999-8999-999999999996'
      const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
        id: otherTypeId,
        status: 'NeedsReview',
        legalName: 'Fresh Freight B.V.',
        intakeCountry: 'NL',
        createdAt: '2026-07-06T00:00:00Z',
        evidenceDetails: {
          type: 'RegisterExtract',
          matched: true,
          flagged: false,
          status: 'Approved',
          assuranceLevel: 'HIGH',
          verifiedAt: '2026-07-05T00:00:00Z',
          details: {},
        },
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([request])
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

      const wrapper = await mountDetails(otherTypeId)

      expect(wrapper.find('[data-testid="documents-card"]').exists()).toBe(true)
      expect(wrapper.text()).toContain(request.legalName)
      expect(wrapper.find('[data-testid="control-evidence-summary"]').exists()).toBe(false)
    })

    it('refetches the evaluation after an evidence verdict is recorded', async () => {
      const getEvaluationSpy = vi.spyOn(onboardingDataSource, 'getEvaluation')
      const getRequestSpy = vi.spyOn(onboardingDataSource, 'getOnboardingRequest')
      const activitySpy = vi.spyOn(onboardingDataSource, 'listActivity')
      const wrapper = await mountDetails(SUBMITTED)

      // Initial load calls it twice in the watch (immediate mount + after store load)
      expect(getEvaluationSpy).toHaveBeenCalledTimes(2)
      const requestsBefore = getRequestSpy.mock.calls.length
      const activityBefore = activitySpy.mock.calls.length

      // Open kebab and approve one document
      await wrapper.find('[data-testid="evidence-approve-eeee1111-0000-0000-0000-000000000001"]').trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      // The store's single-row refresh reads the evaluation once; the view shows that read instead of reading again.
      expect(getEvaluationSpy).toHaveBeenCalledTimes(3)
      expect(getRequestSpy.mock.calls.length - requestsBefore).toBe(1)
      // The activity feed is not part of the store's read, so the view still refreshes it.
      expect(activitySpy.mock.calls.length).toBeGreaterThan(activityBefore)
    })

    it('forgets a read a store write left on an earlier visit, so a later row replacement cannot bring it back', async () => {
      const store = useOnboardingRequestsStore(pinia)
      await store.load()
      await store.refreshOne(SUBMITTED)
      expect(store.readBack(SUBMITTED)).toBeDefined()

      await mountDetails(SUBMITTED)

      expect(store.readBack(SUBMITTED)).toBeUndefined()
    })

    it('re-reads both the evaluation and the byId detail when the Decision panel reports a recorded verdict', async () => {
      // The evidence modal's in-place update is modal-local. Both reads are needed: the
      // evaluation carries the check outcome a judgement moved, the byId read carries the
      // evidence rows an evidence verdict moved — and byId is what feeds the modal's pool,
      // so without it reopening the modal renders the stale pool and offers a 409.
      const getEvaluationSpy = vi.spyOn(onboardingDataSource, 'getEvaluation')
      const getRequestSpy = vi.spyOn(onboardingDataSource, 'getOnboardingRequest')
      const wrapper = await mountDetails(SUBMITTED)
      const evaluationsBefore = getEvaluationSpy.mock.calls.length
      const detailsBefore = getRequestSpy.mock.calls.length

      wrapper.findComponent(DecisionPanel).vm.$emit('verdict')
      await flushPromises()

      expect(getEvaluationSpy.mock.calls.length).toBeGreaterThan(evaluationsBefore)
      expect(getRequestSpy.mock.calls.length).toBeGreaterThan(detailsBefore)
    })
  })

  // The two marker-verb 409s resolve through markerErrorMessage
  // instead of the generic ApiError-message fallback used for approve/reject/
  // sendBack, and only already-applied refetches the row.
  //
  // Asserted on flag rather than archive: archive is a status transition, so it
  // refuses with neither marker code.
  it('shows the resolved already-applied message and refetches the row on flag', async () => {
    vi.spyOn(onboardingDataSource, 'flag').mockRejectedValueOnce(
      new ConflictError('This request is already flagged.', [], 'marker-already-applied'),
    )
    const wrapper = await mountDetails(Approved)
    const listSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
    const callsBefore = listSpy.mock.calls.length

    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-flag"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('Needs a second look')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="action-error-message"]').text()).toBe(
      'This request is already flagged.',
    )
    expect(listSpy.mock.calls.length).toBeGreaterThan(callsBefore)
  })

  it('shows the resolved not-applicable message and does not refetch on delete', async () => {
    vi.spyOn(onboardingDataSource, 'deleteRequest').mockRejectedValueOnce(
      new ConflictError(
        'An onboarding request may only be permanently deleted once it has been archived.',
        [],
        'marker-not-applicable',
      ),
    )
    const wrapper = await mountDetails(ARCHIVED)
    const listSpy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests')
    const callsBefore = listSpy.mock.calls.length

    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-delete"]').trigger('click')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    // The resolved LOCALE text, not the raw backend message the stub carried
    // — the i18n fallback chain is what the UI renders.
    expect(wrapper.find('[data-testid="action-error-message"]').text()).toBe(
      'This request cannot be permanently deleted until it is archived.',
    )
    expect(listSpy.mock.calls.length).toBe(callsBefore)
    // Delete's own route-away only happens on SUCCESS; a refused delete leaves
    // the admin on the details screen to read the message.
    expect(router.currentRoute.value.path).not.toBe('/admin/requests')
  })

  it('falls back to a translated message when a transition fails without detail', async () => {
    vi.spyOn(onboardingDataSource, 'approve').mockRejectedValueOnce(
      new TypeError('fetch failed'),
    )
    const wrapper = await mountDetails(SUBMITTED)
    await wrapper.find('[data-testid="action-approve"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('All checks satisfied.')
    // Confirm stays disabled until every standing block is waived (COMP-913), so
    // without this the click never reaches approve and no error is raised at all.
    for (const box of inBody().findAll('[data-testid="modal-waive"]')) {
      await box.setValue(true)
    }
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="action-error"]').text()).toContain(
      'The action could not be completed. Please reload and try again.',
    )
  })
})

describe('RequestDetailsView — mount-time enrichment', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-06T12:00:00Z'))
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('fires exactly one enrichNow on mount, with the request id', async () => {
    const enrichSpy = vi.spyOn(onboardingDataSource, 'enrichNow')

    await mountDetails(UNDER_REVIEW)

    expect(enrichSpy).toHaveBeenCalledExactlyOnceWith(UNDER_REVIEW)
  })

  it("shows the POST-enrich evaluation, not the stale one — proven by a fixture-contradicting outcome", async () => {
    // An NL request whose only register extract is still Pending.
    const wrapper = await mountDetails(SUBMITTED)

    // register.entry-present reads that extract as PENDING (muted) until
    // enrichNow answers the lookup; seeing it plain SATISFIED here, in the
    // Review panel's own per-decision checks, proves the panel read the run's
    // aftermath, not the fixture as seeded.
    const checkRow = wrapper
      .findAll('[data-testid="decision-check"]')
      .find((row) => row.text().includes('Company entry is present in the business register'))
    expect(checkRow).toBeDefined()
    expect(checkRow!.classes()).not.toContain('text-ink-muted')
    expect(checkRow!.classes()).not.toContain('text-ink-faint')
  })

  it('shows a FAILED run banner even when it recorded no enricher outcomes', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000099',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'KvK register unreachable',
      blockedWrites: [],
      enricherOutcomes: [],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.exists()).toBe(true)
  })

  it('shows the failing step\'s own display name and reason, not a raw class name', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000098',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'CtnNlSubmissionEnricher: register unreachable',
      blockedWrites: [],
      enricherOutcomes: [
        {
          enricher: 'CtnNlSubmissionEnricher',
          outcome: 'FAILED',
          failureReason: 'register unreachable',
          failedStep: 'NlKvkEnricher',
        },
      ],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.text()).toContain('KvK register lookup: This step could not be completed.')
    expect(failure.text()).not.toContain('NlKvkEnricher')
    expect(failure.text()).not.toContain('CtnNlSubmissionEnricher')
  })

  // The fixture is the backend's own FAILED response for a KvK 503 (KvkEnrichmentRunWireMockIT checks the same file
  // against the real endpoint). It binds the fields the banner reads: the failed outcome's step and the outcome
  // itself (the banner also shows for a FAILED outcome whatever the run status). failureReason is not rendered
  // (the banner shows a generic line), so a change to it goes unobserved here. The register checks' own state comes
  // from the evaluation, not the run, so this test makes no claim about them.
  it('renders the backend\'s KvK-503 failed run as a failure banner naming the KvK step, not a raw class name', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, kvkFailedRun)
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.exists()).toBe(true)
    expect(failure.text()).toContain('KvK register lookup: This step could not be completed.')
    expect(failure.text()).not.toContain('NlKvkEnricher')
    expect(failure.text()).not.toContain('CtnNlReviewEnricher')
  })

  it('translates known failure reasons in the enrichment error banner', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000095',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'CtnBeReviewEnricher: vies-service-busy',
      blockedWrites: [],
      enricherOutcomes: [
        {
          enricher: 'CtnBeReviewEnricher',
          outcome: 'FAILED',
          failureReason: 'vies-service-busy',
          failedStep: 'ViesEnricher',
        },
      ],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.text()).toContain('VIES VAT check: VIES service is busy; try again later.')
  })

  it('translates failure reasons in Dutch locale in the enrichment error banner', async () => {
    i18n.global.locale.value = 'nl-NL'
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000095',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'CtnBeReviewEnricher: vies-service-busy',
      blockedWrites: [],
      enricherOutcomes: [
        {
          enricher: 'CtnBeReviewEnricher',
          outcome: 'FAILED',
          failureReason: 'vies-service-busy',
          failedStep: 'ViesEnricher',
        },
      ],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.text()).toContain('VIES btw-controle: De btw-controle bij VIES is momenteel druk; probeer het later opnieuw.')
  })

  it('sanitizes unmapped VIES HTTP status and fault codes without exposing technical details', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000091',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'CtnBeReviewEnricher: vies-http-502',
      blockedWrites: [],
      enricherOutcomes: [
        {
          enricher: 'CtnBeReviewEnricher',
          outcome: 'FAILED',
          failureReason: 'vies-http-502',
          failedStep: 'ViesEnricher',
        },
      ],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.text()).toContain('VIES VAT check: The VIES VAT check could not be completed.')
    expect(failure.text()).not.toContain('try again')
    expect(failure.text()).not.toContain('502')
    expect(failure.text()).not.toContain('vies-http')
  })

  it('falls back to the enricher label for a legacy outcome recorded before failedStep existed', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000097',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'NlKvkEnricher: register unreachable',
      blockedWrites: [],
      enricherOutcomes: [
        { enricher: 'NlKvkEnricher', outcome: 'FAILED', failureReason: 'register unreachable', failedStep: null },
      ],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.text()).toContain('KvK register lookup: This step could not be completed.')
  })

  it('shows the generic label, never the raw name, for an unmapped enricher/step', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000096',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'SomeFutureEnricher: something broke',
      blockedWrites: [],
      enricherOutcomes: [
        {
          enricher: 'SomeFutureEnricher',
          outcome: 'FAILED',
          failureReason: 'something broke',
          failedStep: 'SomeFutureStep',
        },
      ],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.text()).toContain('Enrichment step: This step could not be completed.')
    expect(failure.text()).not.toContain('SomeFutureStep')
    expect(failure.text()).not.toContain('SomeFutureEnricher')
  })

  it("shows the failing step's reason on a CONFLICT run that also recorded an enricher failure", async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000094',
      trigger: 'MANUAL',
      status: 'CONFLICT',
      failureReason: 'guard conflict in NlKvkEnricher',
      blockedWrites: [],
      enricherOutcomes: [
        {
          enricher: 'CtnNlSubmissionEnricher',
          outcome: 'FAILED',
          failureReason: 'register unreachable',
          failedStep: 'NlKvkEnricher',
        },
      ],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.exists()).toBe(true)
    expect(failure.text()).toContain('KvK register lookup: This step could not be completed.')
  })

  it('names the guard conflict on a CONFLICT run with no FAILED enricher outcome, since the steps after it never ran', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000093',
      trigger: 'MANUAL',
      status: 'CONFLICT',
      failureReason: 'guard conflict in NlKvkEnricher',
      blockedWrites: [],
      enricherOutcomes: [{ enricher: 'CtnNlSubmissionEnricher', outcome: 'OK', failureReason: null, failedStep: null }],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.exists()).toBe(true)
    expect(failure.find('[data-testid="enrichment-run-conflict"]').text()).toBe(
      i18n.global.t('details.enrichmentConflict'),
    )
    expect(failure.text()).not.toContain(i18n.global.t('details.enrichmentFailed'))
  })

  it('shows no enrichment banner on a SUCCEEDED run', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000092',
      trigger: 'MANUAL',
      status: 'SUCCEEDED',
      failureReason: null,
      blockedWrites: [],
      enricherOutcomes: [{ enricher: 'CtnNlSubmissionEnricher', outcome: 'OK', failureReason: null, failedStep: null }],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(wrapper.find('[data-testid="enrichment-run-failure"]').exists()).toBe(false)
  })

  it('shows the message without a reason when a FAILED run recorded no enricher outcomes', async () => {
    setMockEnrichmentRun(UNDER_REVIEW, {
      id: '55555555-0000-4000-8000-000000000095',
      trigger: 'MANUAL',
      status: 'FAILED',
      failureReason: 'CtnNlSubmissionEnricher: register unreachable',
      blockedWrites: [],
      enricherOutcomes: [],
      ranAt: '2026-07-05T00:00:00Z',
    })
    vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    const failure = wrapper.find('[data-testid="enrichment-run-failure"]')
    expect(failure.exists()).toBe(true)
    expect(failure.text().length).toBeGreaterThan(0)
    expect(failure.text()).not.toContain('register unreachable')
    expect(failure.text()).not.toContain('CtnNlSubmissionEnricher')
  })

  it('builds no in-flight/"still checking" indicator (explicit non-goal)', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(wrapper.find('[data-testid="enrichment-checking"]').exists()).toBe(false)
    expect(wrapper.text().toLowerCase()).not.toContain('checking')
  })

  it('still renders the existing evaluation when enrichNow rejects', async () => {
    vi.spyOn(onboardingDataSource, 'enrichNow').mockRejectedValue(new Error('502'))
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const wrapper = await mountDetails(UNDER_REVIEW)

    // The evaluation read must still happen even though enrichNow rejected —
    // regression guard for the mustFix: an unguarded await used to leave
    // `evaluation` undefined and the whole Review panel empty for the rest
    // of the mount whenever enrich failed at the HTTP level. A populated
    // check row proves `evaluation` is not undefined.
    const checkRows = wrapper.findAll('[data-testid="decision-check"]')
    expect(checkRows.length).toBeGreaterThan(0)
    consoleError.mockRestore()
  })

  it('issues one enrichNow call even when mounted twice in quick succession against the same request', async () => {
    const enrichSpy = vi.spyOn(onboardingDataSource, 'enrichNow')

    router.push(`/admin/requests/${UNDER_REVIEW}`)
    await router.isReady()
    const first = mount(RequestDetailsView, {
      props: { requestId: UNDER_REVIEW },
      global: { plugins: [pinia, router, i18n] },
    })
    const second = mount(RequestDetailsView, {
      props: { requestId: UNDER_REVIEW },
      global: { plugins: [pinia, router, i18n] },
    })
    await flushPromises()
    void first
    void second

    expect(enrichSpy).toHaveBeenCalledOnce()
  })
})

describe('RequestDetailsView — activity feed reads recorded events', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-07-06T12:00:00Z'))
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders one row per event the seam returns, NOT one derived from the current status', async () => {
    // Approved, yet its own feed still shows an earlier send-back — a status-derived
    // timeline could never render this; it can only exist by reading real events.
    setMockActivity(Approved, [
      wire.onboardingActivity({ kind: 'approved', actor: null, occurredAt: '2026-07-05T12:00:00Z', reason: 'All good.' }),
      wire.onboardingActivity({ kind: 'sent-back', actor: null, occurredAt: '2026-07-03T12:00:00Z', reason: 'Missing address.' }),
      wire.onboardingActivity({ kind: 'created', actor: null, occurredAt: '2026-07-01T12:00:00Z', reason: null }),
    ])

    const wrapper = await mountDetails(Approved)
    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('[data-testid="activity-event"]')
    expect(rows).toHaveLength(3)
    expect(wrapper.text()).toContain('Sent back: Missing address.')
    expect(wrapper.text()).toContain('Approved: All good.')
  })

  it('renders an evidence upload and replacement with their labels and the actor name', async () => {
    setMockActivity(UNDER_REVIEW, [
      wire.onboardingActivity({ kind: 'evidence-replaced', actor: null, actorName: 'Alice Applicant', occurredAt: '2026-07-05T12:00:00Z', reason: null }),
      wire.onboardingActivity({ kind: 'evidence-uploaded', actor: null, actorName: 'Alice Applicant', occurredAt: '2026-07-03T12:00:00Z', reason: null }),
    ])

    const wrapper = await mountDetails(UNDER_REVIEW)
    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('[data-testid="activity-event"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Evidence item replaced')
    expect(rows[0]!.text()).toContain('Alice Applicant')
    expect(rows[1]!.text()).toContain('Evidence item uploaded')
    expect(rows[1]!.text()).toContain('Alice Applicant')
  })

  it('renders a legacy authorized-to-sign answer beside a terms-and-conditions-accepted one', async () => {
    setMockActivity(UNDER_REVIEW, [
      wire.onboardingActivity({ kind: 'decision-rejected', actor: null, occurredAt: '2026-07-05T12:00:00Z', reason: 'terms-and-conditions-accepted' }),
      wire.onboardingActivity({ kind: 'decision-verified', actor: null, occurredAt: '2026-07-03T12:00:00Z', reason: 'authorized-to-sign' }),
    ])

    const wrapper = await mountDetails(UNDER_REVIEW)
    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="activity-event"]')).toHaveLength(2)
    expect(wrapper.text()).toContain('Decision rejected: Terms & conditions signed')
    expect(wrapper.text()).toContain('Decision verified: authorized-to-sign')
  })

  it('renders sensibly for a request with nothing but its creation', async () => {
    setMockActivity(UNDER_REVIEW, [
      wire.onboardingActivity({ kind: 'created', actor: null, occurredAt: '2026-07-01T12:00:00Z', reason: null }),
    ])

    const wrapper = await mountDetails(UNDER_REVIEW)
    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('[data-testid="activity-event"]')).toHaveLength(1)
    expect(wrapper.find('[data-testid="activity-empty"]').exists()).toBe(false)
  })

  it('renders the empty state when the feed carries nothing at all', async () => {
    setMockActivity(UNDER_REVIEW, [])

    const wrapper = await mountDetails(UNDER_REVIEW)
    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('[data-testid="activity-empty"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="activity-event"]')).toHaveLength(0)
  })

  // Checklist bullet 2 requires actor alongside timestamp and reason: the actor is named, a former
  // user or currently unavailable, and an event without one shows none.
  it.each([
    ['en-GB', 'Known', 'Jane Admin', 'By Jane Admin'],
    ['en-GB', 'FormerUser', undefined, 'By former user (00000000-0000-4000-8000-000000000002)'],
    ['en-GB', 'Unavailable', undefined, 'By name currently unavailable (00000000-0000-4000-8000-000000000002)'],
    ['nl-NL', 'FormerUser', undefined, 'Door voormalige gebruiker (00000000-0000-4000-8000-000000000002)'],
    ['nl-NL', 'Unavailable', undefined, 'Door naam momenteel niet beschikbaar (00000000-0000-4000-8000-000000000002)'],
  ] as const)(
    "shows an event's actor as %s %s, and omits it when the event carries none",
    async (locale, resolution, actorName, expected) => {
      i18n.global.locale.value = locale
      setMockActivity(Approved, [
        wire.onboardingActivity({
          kind: 'approved',
          actor: '00000000-0000-4000-8000-000000000002',
          actorName,
          actorResolution: resolution,
          occurredAt: '2026-07-05T12:00:00Z',
          reason: 'All good.',
        }),
        wire.onboardingActivity({ kind: 'created', actor: null, occurredAt: '2026-07-01T12:00:00Z', reason: null }),
      ])

      const wrapper = await mountDetails(Approved)
      await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
      await flushPromises()

      const actorNodes = wrapper.findAll('[data-testid="activity-event-actor"]')
      expect(actorNodes).toHaveLength(1)
      expect(actorNodes[0]!.text()).toContain(expected)
    },
  )

  it('names the reader of a document-viewed entry exactly once, and keeps the actor line on other kinds', async () => {
    setMockActivity(Approved, [
      wire.onboardingActivity({
        kind: 'document-viewed',
        actor: '00000000-0000-4000-8000-000000000003',
        actorName: 'Ada Admin',
        fileName: 'mandate.pdf',
        readCount: 3,
        occurredAt: '2026-07-06T12:00:00Z',
        reason: null,
      }),
      wire.onboardingActivity({
        kind: 'approved',
        actor: '00000000-0000-4000-8000-000000000002',
        actorName: 'Bo Reviewer',
        occurredAt: '2026-07-05T12:00:00Z',
        reason: 'All good.',
      }),
    ])

    const wrapper = await mountDetails(Approved)
    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    const rows = wrapper.findAll('[data-testid="activity-event"]')
    const viewed = rows.find((r) => r.text().includes('mandate.pdf'))
    expect(viewed).toBeDefined()
    expect(viewed!.text().split('Ada Admin')).toHaveLength(2)
    expect(viewed!.find('[data-testid="activity-event-actor"]').text()).toContain('Ada Admin')
    const approved = rows.find((r) => r.text().includes('Bo Reviewer'))
    expect(approved).toBeDefined()
    expect(approved!.find('[data-testid="activity-event-actor"]').text()).toContain('Bo Reviewer')
  })

  it('unflags a flagged request with its own reason shown on the activity entry', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)
    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-flag"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('Needs a second look')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-unflag"]').trigger('click')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    expect(wrapper.text()).toContain('Unflagged: Needs a second look')
  })

  /**
   * View/Download are always-enabled per-row buttons; the per-evidence-item verdicts sit behind a
   * per-row kebab and render nowhere else. Inside that kebab a verdict keeps the very testid it
   * would carry outside one — `evidence-<verdict>-<evidence id>`, with no prefix of the menu's
   * own — so finding a verdict testid proves the kebab is open, and there is no second, always
   * rendered code path a test could be picking up instead.
   */
  describe('document-row actions', () => {
    const APPROVED_EXTRACT = 'eeee2222-0000-0000-0000-000000000001'
    const PENDING_DOCUMENT = 'eeee2222-0000-0000-0000-000000000002'
    const APPROVED_SIGNATURE = 'eeee2222-0000-0000-0000-000000000003'

    function stubBlobUrls() {
      vi.stubGlobal('URL', {
        ...URL,
        createObjectURL: vi.fn(() => 'blob:mock-doc'),
        revokeObjectURL: vi.fn(),
      })
    }

    it('offers View and Download, enabled whatever the validation status, on a row with a stored document', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.get(`[data-testid="document-view-${PENDING_DOCUMENT}"]`).attributes('disabled')).toBeUndefined()
      expect(wrapper.get(`[data-testid="document-download-${PENDING_DOCUMENT}"]`).attributes('disabled')).toBeUndefined()
    })

    it('omits View and Download for evidence that never stored a document or details', async () => {
      // APPROVED_SIGNATURE stripped of its details: with no documentId either, there is no file or
      // structured details to view/download.
      const readOne = onboardingDataSource.getOnboardingRequest.bind(onboardingDataSource)
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(async (id: string) => {
        const real = await readOne(id)
        const terms = real?.termsAndConditionsSigned
        if (!real || !terms) return real
        return (
          {
            ...real,
            termsAndConditionsSigned: {
              ...terms,
              evidences: terms.evidences.map((evidence) => ({ ...evidence, details: {} })),
            },
          }
        )
      })
      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.find(`[data-testid="document-view-${APPROVED_SIGNATURE}"]`).exists()).toBe(false)
      expect(wrapper.find(`[data-testid="document-download-${APPROVED_SIGNATURE}"]`).exists()).toBe(false)
    })

    it('offers View but omits Download for structured electronic evidence without a binary document', async () => {
      // APPROVED_EXTRACT has details but no documentId: View is offered (opening EvidenceDetailsModal),
      // while Download is omitted.
      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.find(`[data-testid="document-view-${APPROVED_EXTRACT}"]`).exists()).toBe(true)
      expect(wrapper.find(`[data-testid="document-download-${APPROVED_EXTRACT}"]`).exists()).toBe(false)

      await wrapper.get(`[data-testid="document-view-${APPROVED_EXTRACT}"]`).trigger('click')
      await flushPromises()

      expect(document.querySelector('[data-testid="evidence-details-modal"]')).not.toBeNull()
      expect(document.querySelector('[data-testid="evidence-details-modal"]')?.textContent).toContain(
        'Nordwind Fracht GmbH',
      )
    })

    it('renders View/Download from the read-one endpoint even when the shared queue-list projection carries no evidence details', async () => {
      // Mirrors AdminOnboardingReqResp.forAdminList (Map.of()) vs. forById (the real evidenceMapper):
      // the list response never carries an evidence's `details`, only the byId read does.
      const evidenceId = 'eeee9999-0000-0000-0000-000000000001'
      const listRequest: AdminOnboardingRequest = wire.adminOnboardingRequest({
        createdAt: '2026-07-01T09:00:00Z',
        id: UNDER_REVIEW,
        status: 'NeedsReview',
        legalName: 'Nordwind Fracht GmbH',
        intakeCountry: 'DE',
        identifiers: [
          wire.identifier({
            validationStatus: 'Pending',
            label: 'KvK 68750110',
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
            id: 'aaaa2222-0000-0000-0000-000000000001',
            evidences: [
              wire.evidence({
                createdAt: '2026-07-01T09:00:00Z',
                id: evidenceId,
                type: 'Mandate',
                validationStatus: 'Pending',
                source: 'ByParticipant',
              }),
            ],
          }),
        ],
      })
      const detailRequest: AdminOnboardingRequest = {
        ...listRequest,
        identifiers: [
          {
            ...listRequest.identifiers![0]!,
            evidences: [
              {
                ...listRequest.identifiers![0]!.evidences![0]!,
                details: {
                  documentId: '66666666-0000-4000-8000-000000000099',
                  fileName: 'vollmacht.pdf',
                },
              },
            ],
          },
        ],
      }
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([listRequest])
      const getSpy = vi
        .spyOn(onboardingDataSource, 'getOnboardingRequest')
        .mockResolvedValue(detailRequest)
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.find(`[data-testid="document-view-${evidenceId}"]`).exists()).toBe(true)
      expect(wrapper.find(`[data-testid="document-download-${evidenceId}"]`).exists()).toBe(true)
      getSpy.mockRestore()
    })

    it('offers View on a register extract the register rejected, whose details are all empty, and shows why', async () => {
      const evidenceId = 'eeee9999-0000-0000-0000-000000000002'
      const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
        createdAt: '2026-07-01T09:00:00Z',
        id: UNDER_REVIEW,
        status: 'NeedsReview',
        legalName: 'Nordwind Fracht GmbH',
        intakeCountry: 'NL',
        identifiers: [
          wire.identifier({
            validationStatus: 'Pending',
            label: 'KvK 68750110',
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
            id: 'aaaa2222-0000-0000-0000-000000000001',
            evidences: [
              wire.evidence({
                createdAt: '2026-07-01T09:00:00Z',
                id: evidenceId,
                type: 'RegisterExtract',
                validationStatus: 'Rejected',
                source: 'Automatic',
                reason: 'Not found in the register',
                reasonCode: 'NotFoundInRegister',
                details: { registrationNumber: null, officialName: null, alternativeNames: null },
              }),
            ],
          }),
        ],
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValueOnce([request])
      const getSpy = vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(request)
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

      try {
        const wrapper = await mountDetails(UNDER_REVIEW)
        await wrapper.get(`[data-testid="document-view-${evidenceId}"]`).trigger('click')
        await flushPromises()

        expect(document.querySelector('[data-testid="evidence-field-reason"]')?.textContent).toContain(
          'Not found in the register',
        )
      } finally {
        getSpy.mockRestore()
      }
    })

    it('opens the preview modal for the row whose View was clicked', async () => {
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
        new Blob(['%PDF-mock'], { type: 'application/pdf' }),
      )
      stubBlobUrls()
      const wrapper = await mountDetails(UNDER_REVIEW)

      await wrapper.get(`[data-testid="document-view-${PENDING_DOCUMENT}"]`).trigger('click')
      await flushPromises()

      // DocumentPreviewModal teleports to <body>, so wrapper.find cannot reach across it.
      expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()
      expect(onboardingDataSource.downloadDocument).toHaveBeenCalledWith(
        '66666666-0000-4000-8000-000000000003',
      )
    })

    it("downloads the row's own document when Download is clicked", async () => {
      const downloadDocument = vi
        .spyOn(onboardingDataSource, 'downloadDocument')
        .mockResolvedValue(new Blob(['%PDF-mock'], { type: 'application/pdf' }))
      stubBlobUrls()
      const wrapper = await mountDetails(UNDER_REVIEW)

      await wrapper.get(`[data-testid="document-download-${PENDING_DOCUMENT}"]`).trigger('click')
      await flushPromises()

      expect(downloadDocument).toHaveBeenCalledWith('66666666-0000-4000-8000-000000000003')
    })

    it('shows a download refused by an unreachable backend in Dutch, not the backend\'s detail', async () => {
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockRejectedValueOnce(
        new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
      )
      i18n.global.locale.value = 'nl-NL'
      const wrapper = await mountDetails(UNDER_REVIEW)

      await wrapper.get(`[data-testid="document-download-${PENDING_DOCUMENT}"]`).trigger('click')
      await flushPromises()

      const shown = wrapper.get('[data-testid="action-error-message"]').text()
      expect(shown).toBe(UNREACHABLE_NL)
      expect(shown).not.toContain(UNREACHABLE_DETAIL)
    })

    it('shows a download that timed out in English, not the backend\'s detail', async () => {
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
      const wrapper = await mountDetails(UNDER_REVIEW)

      await wrapper.get(`[data-testid="document-download-${PENDING_DOCUMENT}"]`).trigger('click')
      await flushPromises()

      const shown = wrapper.get('[data-testid="action-error-message"]').text()
      expect(shown).toBe(TIMEOUT_EN)
      expect(shown).not.toContain(TIMEOUT_DETAIL)
    })

    it('shows the verdicts on the row itself, with no menu to open first', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.find(`[data-testid^="document-menu-toggle-"]`).exists()).toBe(false)
      expect(wrapper.find(`[data-testid="evidence-expire-${APPROVED_EXTRACT}"]`).exists()).toBe(true)
      expect(wrapper.find(`[data-testid="evidence-approve-${APPROVED_EXTRACT}"]`).exists()).toBe(false)
    })

    it('offers Approve and Reject on a Pending row', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      expect(wrapper.find(`[data-testid="evidence-approve-${PENDING_DOCUMENT}"]`).exists()).toBe(true)
      expect(wrapper.find(`[data-testid="evidence-reject-${PENDING_DOCUMENT}"]`).exists()).toBe(true)
      expect(wrapper.find(`[data-testid="evidence-expire-${PENDING_DOCUMENT}"]`).exists()).toBe(false)
    })

    it('offers no verdict at all on an Expired row — there is nothing left to do to it', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)
      await wrapper.get(`[data-testid="evidence-expire-${APPROVED_EXTRACT}"]`).trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      // An Expired row has no legal verdict left at all, so it shows no verdict button.
      const row = wrapper
        .findAll('[data-testid="document-row"]')
        .find((candidate) => candidate.find(`[data-testid="document-view-${APPROVED_EXTRACT}"]`).exists())
      expect(row).toBeDefined()
      expect(row!.find('button[data-testid^="evidence-"]').exists()).toBe(false)
      // The status still reads Expired; it is a label on the row, never an offered action.
      expect(wrapper.find(`[data-testid="evidence-expire-${APPROVED_EXTRACT}"]`).exists()).toBe(false)
    })

    it('keeps the Approved indicator on the row itself', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      const row = wrapper
        .findAll('[data-testid="document-row"]')
        .find((candidate) => candidate.find(`[data-testid="evidence-expire-${APPROVED_EXTRACT}"]`).exists())
      expect(row).toBeDefined()
      expect(row!.get('[data-testid="evidence-status"]').text()).toContain('Approved')
      expect(row!.find('[data-testid="evidence-approved-check"]').exists()).toBe(true)
    })

    it('keeps an open document preview modal open through a transient queue-store refresh that empties the queue array', async () => {
      vi.spyOn(onboardingDataSource, 'downloadDocument').mockResolvedValue(
        new Blob(['%PDF-mock'], { type: 'application/pdf' }),
      )
      stubBlobUrls()
      const wrapper = await mountDetails(UNDER_REVIEW)

      await wrapper.get(`[data-testid="document-view-${PENDING_DOCUMENT}"]`).trigger('click')
      await flushPromises()
      expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()

      // Simulate the store mid-refresh: the queue array is momentarily empty while `loading` is
      // true, the exact condition the stable-request ref exists to ride out.
      const store = useOnboardingRequestsStore()
      store.loading = true
      store.requests = []
      await nextTick()
      await flushPromises()

      expect(wrapper.find('[data-testid="details-back"]').exists()).toBe(true)
      expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()
    })

    // The row's View, Download and verdict buttons all carry the named `rounded-icon` token,
    // not the arbitrary `rounded-[7px]` literal.
    it('renders View, Download and the verdict buttons with rounded-icon, not the arbitrary literal', async () => {
      const wrapper = await mountDetails(UNDER_REVIEW)

      const view = wrapper.get(`[data-testid="document-view-${PENDING_DOCUMENT}"]`)
      expect(view.classes()).toContain('rounded-icon')
      expect(view.classes()).not.toContain('rounded-[7px]')

      const download = wrapper.get(`[data-testid="document-download-${PENDING_DOCUMENT}"]`)
      expect(download.classes()).toContain('rounded-icon')
      expect(download.classes()).not.toContain('rounded-[7px]')

      for (const verdict of ['approve', 'reject']) {
        const button = wrapper.get(`[data-testid="evidence-${verdict}-${PENDING_DOCUMENT}"]`)
        expect(button.classes()).toContain('rounded-icon')
        expect(button.classes()).not.toContain('rounded-[7px]')
      }
    })

    it('deduplicates documents when multiple identifiers share the same evidence ID (TDR-INLANDBASE-0075)', async () => {
      const sharedEvidenceId = 'eeee9999-0000-0000-0000-000000000001'
      const detailRequest: AdminOnboardingRequest = wire.adminOnboardingRequest({
        createdAt: '2026-07-01T09:00:00Z',
        id: UNDER_REVIEW,
        status: 'NeedsReview',
        legalName: 'Test BV',
        intakeCountry: 'NL',
        identifiers: [
          wire.identifier({
            validationStatus: 'Pending',
            label: 'KvK 68750110',
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
            id: 'aaaa1111-0000-0000-0000-000000000001',
            evidences: [
              wire.evidence({
                createdAt: '2026-07-01T09:00:00Z',
                id: sharedEvidenceId,
                type: 'RegisterExtract',
                validationStatus: 'Approved',
                source: 'Automatic',
                details: { kvkNummer: '68750110', naam: 'Test BV' },
              }),
            ],
          }),
          wire.identifier({
            validationStatus: 'Pending',
            label: 'KvK 68750110',
            identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
            id: 'aaaa2222-0000-0000-0000-000000000002',
            evidences: [
              wire.evidence({
                createdAt: '2026-07-01T09:00:00Z',
                id: sharedEvidenceId,
                type: 'RegisterExtract',
                validationStatus: 'Approved',
                source: 'Automatic',
                details: { kvkNummer: '68750110', naam: 'Test BV' },
              }),
            ],
          }),
        ],
      })
      const getSpy = vi
        .spyOn(onboardingDataSource, 'getOnboardingRequest')
        .mockResolvedValue(detailRequest)
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValueOnce([])

      const wrapper = await mountDetails(UNDER_REVIEW)

      const docRows = wrapper.findAll('[data-testid="document-row"]')
      expect(docRows).toHaveLength(1)
      getSpy.mockRestore()
    })
  })

  describe('identifiers card actions', () => {
    it('renders the identifiers card and calls verifyIdentifier when Verify is clicked', async () => {
      const verifySpy = vi.spyOn(onboardingDataSource, 'verifyIdentifier').mockResolvedValue(undefined)
      const wrapper = await mountDetails(SUBMITTED)

      const card = wrapper.find('[data-testid="identifiers-card"]')
      expect(card.exists()).toBe(true)

      const verifyBtn = card.find('[data-testid^="identifier-verify-"]')
      expect(verifyBtn.exists()).toBe(true)
      const identifierId = verifyBtn.attributes('data-testid')!.replace('identifier-verify-', '')
      await verifyBtn.trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      expect(verifySpy).toHaveBeenCalledWith(SUBMITTED, identifierId, REASON)
    })

    it('shows a verified identifier in the Dutch Activity feed with its scheme and value', async () => {
      i18n.global.locale.value = 'nl-NL'
      const wrapper = await mountDetails(SUBMITTED)
      const verifyBtn = wrapper.find('[data-testid="identifiers-card"] [data-testid^="identifier-verify-"]')
      expect(verifyBtn.exists()).toBe(true)

      await verifyBtn.trigger('click')
      await confirmReason(wrapper)
      await flushPromises()
      await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
      await flushPromises()

      expect(wrapper.text()).toMatch(/Identificatienummer geverifieerd: \S+ \S+/)
      expect(wrapper.text()).not.toContain('Identifier verified')
      expect(wrapper.text()).not.toContain('Activiteit geregistreerd')
    })

    it.each([
      ['en-GB', 'Reason: Checked against the source document'],
      ['nl-NL', 'Reden: Checked against the source document'],
    ])('shows the reason given with an identifier verdict under its Activity event in %s', async (locale, line) => {
      i18n.global.locale.value = locale as 'en-GB' | 'nl-NL'
      const wrapper = await mountDetails(SUBMITTED)
      await wrapper.get('[data-testid="identifiers-card"] [data-testid^="identifier-verify-"]').trigger('click')
      await confirmReason(wrapper)
      await flushPromises()
      await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
      await flushPromises()

      expect(wrapper.get('[data-testid="activity-event-reason"]').text()).toBe(line)
    })

    it('calls rejectIdentifier when Reject is clicked on a pending identifier', async () => {
      const rejectSpy = vi.spyOn(onboardingDataSource, 'rejectIdentifier').mockResolvedValue(undefined)
      const wrapper = await mountDetails(SUBMITTED)

      const card = wrapper.find('[data-testid="identifiers-card"]')
      expect(card.exists()).toBe(true)

      const rejectBtn = card.find('[data-testid^="identifier-reject-"]')
      expect(rejectBtn.exists()).toBe(true)
      const identifierId = rejectBtn.attributes('data-testid')!.replace('identifier-reject-', '')
      await rejectBtn.trigger('click')
      await confirmReason(wrapper)
      await flushPromises()

      expect(rejectSpy).toHaveBeenCalledWith(SUBMITTED, identifierId, REASON)
    })

    it('shows a rejected identifier in the Activity feed with its label and a rejected dot', async () => {
      const request = (await onboardingDataSource.getOnboardingRequest(SUBMITTED))!
      const pending = request.identifiers!.find((i) => i.validationStatus === 'Pending')
      expect(pending).toBeDefined()
      const wrapper = await mountDetails(SUBMITTED)

      const rejectBtn = wrapper.find(`[data-testid="identifier-reject-${pending!.id}"]`)
      expect(rejectBtn.exists()).toBe(true)
      await rejectBtn.trigger('click')
      await confirmReason(wrapper)
      await flushPromises()
      await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
      await flushPromises()

      expect(pending!.label).toBeTruthy()
      const expected = i18n.global.t('details.activity.withReason', {
        label: i18n.global.t('details.activity.kind.identifierRejected'),
        reason: pending!.label,
      })
      const event = wrapper
        .findAll('[data-testid="activity-event"]')
        .find((e) => e.text().includes(expected))
      expect(event).toBeDefined()
      expect(event!.get('[data-testid="activity-event-dot"]').classes()).toContain('bg-status-rejected')
    })
  })
})

describe('RequestDetailsView — left column and page chrome (2026-08-31 admin-portal drop)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-08-10T12:00:00Z'))
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders the header status chip at the large variant, distinct from a list-row chip', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const chip = wrapper.get('[data-testid="details-status-chip"]')
    expect(chip.classes()).toContain('h-[34px]')
    expect(chip.classes()).toContain('tracking-[0.06em]')
  })

  it('renders the action-error banner full-width with an icon, and clears it on Dismiss', async () => {
    vi.spyOn(onboardingDataSource, 'flag').mockRejectedValueOnce(
      new ConflictError('This request is already flagged.', [], 'marker-already-applied'),
    )
    const wrapper = await mountDetails(Approved)

    await openHeaderMenu(wrapper)
    await wrapper.find('[data-testid="action-flag"]').trigger('click')
    await inBody().find('[data-testid="modal-note"]').setValue('Needs a second look')
    await inBody().find('[data-testid="modal-confirm"]').trigger('click')
    await flushPromises()

    const banner = wrapper.get('[data-testid="action-error"]')
    expect(banner.classes()).toContain('w-full')
    expect(banner.find('svg').exists()).toBe(true)

    await wrapper.get('[data-testid="action-error-dismiss"]').trigger('click')
    await nextTick()

    expect(wrapper.find('[data-testid="action-error"]').exists()).toBe(false)
  })

  it('gives Company details and Documents cards a header row with a bottom border', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(wrapper.get('[data-testid="company-details-header"]').classes()).toContain('border-b')
    expect(wrapper.get('[data-testid="documents-card-header"]').classes()).toContain('border-b')
  })

  it('renders the two-column grid at 1.55fr 1fr, with 190px label columns', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const grid = wrapper.get('[data-testid="company-details"]').element.parentElement!.parentElement!
    expect(grid.className).toContain('grid-cols-[1.55fr_1fr]')
    expect(
      wrapper.get('[data-testid="company-registered-name"]').classes(),
    ).toContain('grid-cols-[190px_1fr]')
  })

  it('renders View and Download document buttons at 32x32', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const viewButton = wrapper.find('[data-testid^="document-view-"]')
    expect(viewButton.exists()).toBe(true)
    expect(viewButton.classes()).toEqual(expect.arrayContaining(['h-[32px]', 'w-[32px]']))

    const downloadButton = wrapper.find('[data-testid^="document-download-"]')
    expect(downloadButton.classes()).toEqual(expect.arrayContaining(['h-[32px]', 'w-[32px]']))
  })

  it('renders the empty-Documents dashed box with an icon and heading when there are no documents', async () => {
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue({
      id: SUBMITTED,
      identifiers: [],
    } as unknown as AdminOnboardingRequest)

    const wrapper = await mountDetails(SUBMITTED)

    const empty = wrapper.find('[data-testid="documents-empty"]')
    expect(empty.exists()).toBe(true)
    expect(empty.find('svg').exists()).toBe(true)
    expect(empty.text()).not.toBe('')
  })

  it('renders activity dots with a ring style and a connector between consecutive entries, absent after the last', async () => {
    setMockActivity(UNDER_REVIEW, [
      wire.onboardingActivity({ kind: 'created', actor: null, occurredAt: '2026-07-01T12:00:00Z', reason: null }),
      wire.onboardingActivity({ kind: 'sent-back', actor: null, occurredAt: '2026-07-03T12:00:00Z', reason: 'Missing address.' }),
    ])
    const wrapper = await mountDetails(UNDER_REVIEW)
    await wrapper.find('[data-testid="details-tab-activities"]').trigger('click')
    await flushPromises()

    const events = wrapper.findAll('[data-testid="activity-event"]')
    expect(events.length).toBeGreaterThan(1)

    events.forEach((event) => {
      expect(event.get('[data-testid="activity-event-dot"]').classes()).toEqual(
        expect.arrayContaining(['ring-[3px]', 'ring-white']),
      )
    })

    events.slice(0, -1).forEach((event) => {
      expect(event.find('[data-testid="activity-event-connector"]').exists()).toBe(true)
    })
    expect(events[events.length - 1]!.find('[data-testid="activity-event-connector"]').exists()).toBe(
      false,
    )
  })
})

describe('RequestDetailsView decision panel by status', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
  })

  it('shows the outcome of an Approved request from its activity feed, with no To review pill on the page', async () => {
    setMockActivity(Approved, [
      wire.onboardingActivity({ kind: 'approved', actor: null, actorName: 'Annelies Admin', occurredAt: '2026-07-05T12:00:00Z', reason: 'All good.' }),
    ])

    const wrapper = await mountDetails(Approved)

    expect(wrapper.get('[data-testid="decision-outcome"]').text()).toMatch(/Approved by Annelies Admin on /)
    expect(wrapper.find('[data-testid="decision-row"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('To review')
  })

  it('shows the WAITING FOR checklist for a sent-back request', async () => {
    const wrapper = await mountDetails(CHANGES_REQUESTED)

    expect(wrapper.find('[data-testid="decision-waiting"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="decision-send-reminder"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('To review')
  })

  it('reads the evaluation and the byId view once (the store row refresh) and the activity feed once after a reminder', async () => {
    const wrapper = await mountDetails(CHANGES_REQUESTED)
    const evaluationSpy = vi.spyOn(onboardingDataSource, 'getEvaluation')
    const feedSpy = vi.spyOn(onboardingDataSource, 'listActivity')
    const requestSpy = vi.spyOn(onboardingDataSource, 'getOnboardingRequest')
    evaluationSpy.mockClear()
    feedSpy.mockClear()
    requestSpy.mockClear()

    await wrapper.get('[data-testid="decision-send-reminder"]').trigger('click')
    await flushPromises()

    expect(evaluationSpy).toHaveBeenCalledTimes(1)
    expect(requestSpy).toHaveBeenCalledTimes(1)
    expect(feedSpy).toHaveBeenCalledTimes(1)
  })

  it('keeps the criteria for a request under review', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(wrapper.find('[data-testid="acceptance-criteria"]').exists()).toBe(true)
  })
})

describe('RequestDetailsView aligned with the design drop', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
  })

  it('draws the head as one white card holding the title, chip and kebab, with the breadcrumb above it', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const card = wrapper.get('[data-testid="details-head-card"]').element
    for (const token of ['rounded-card', 'border', 'border-line', 'bg-white']) {
      expect(card.classList.contains(token)).toBe(true)
    }
    expect(card.contains(wrapper.get('h1').element)).toBe(true)
    expect(card.contains(wrapper.get('[data-testid="details-status-chip"]').element)).toBe(true)
    expect(card.contains(wrapper.get('[data-testid="header-menu-toggle"]').element)).toBe(true)
    expect(card.contains(wrapper.get('[data-testid="details-back"]').element)).toBe(false)
    expect(wrapper.find('h1 + [data-testid="details-ref"]').exists()).toBe(false)
  })

  it('labels the postal code Postcode', async () => {
    const wrapper = await mountDetails(SUBMITTED)

    expect(wrapper.get('[data-testid="address-postal-code"] dt').text()).toBe('Postcode')
  })

  it('shows Created and Last update in the head', async () => {
    const rows = (await onboardingDataSource.listOnboardingRequests()).map((row) =>
      row.id === SUBMITTED
        ? { ...row, createdAt: '2026-03-02T09:00:00Z', updatedAt: '2026-04-11T09:00:00Z' }
        : row,
    )
    const spy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue(rows)
    try {
      const wrapper = await mountDetails(SUBMITTED)

      const created = wrapper.get('[data-testid="details-head-created"]').text()
      expect(created).toContain('Created')
      expect(created).toContain('2 Mar 2026')
      const updated = wrapper.get('[data-testid="details-head-updated"]').text()
      expect(updated).toContain('Last update: ')
      expect(wrapper.get('[data-testid="details-subtitle"]').text()).toMatch(
        /^Ref \S+ • [^•]+ • Created 2 Mar 2026 • Last update: 11 Apr 2026$/,
      )
      expect(updated).toContain('11 Apr 2026')
    } finally {
      spy.mockRestore()
    }
  })

  it('renders the Last update date into the mounted head subline', async () => {
    const rows = (await onboardingDataSource.listOnboardingRequests()).map((row) =>
      row.id === SUBMITTED ? { ...row, updatedAt: '2026-04-11T09:00:00Z' } : row,
    )
    const spy = vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue(rows)
    try {
      const wrapper = await mountDetails(SUBMITTED)

      expect(wrapper.get('[data-testid="details-subtitle"]').text()).toMatch(/ • Last update: 11 Apr 2026$/)
    } finally {
      spy.mockRestore()
    }
  })

  it('names the activity tab Activity', async () => {
    const wrapper = await mountDetails(SUBMITTED)

    expect(wrapper.get('[data-testid="details-tab-activities"]').text()).toBe('Activity')
  })
})

describe('RequestDetailsView — accepted terms & conditions version', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  type TermsEvidence = NonNullable<
    NonNullable<AdminOnboardingRequest['termsAndConditionsSigned']>['evidences']
  >[number]

  const signature = (id: string, version: unknown, createdAt: string, supersededAt?: string): TermsEvidence => (wire.evidence({
    id,
    type: 'TermsAndConditionsSignature',
    validationStatus: 'Pending',
    source: 'ByParticipant',
    details: { version },
    createdAt,
    supersededAt: supersededAt ?? null,
  }))

  /**
   * Gives every request these signatures in place of its own, in both reads: the read-one view with
   * their `details`, the queue's list without them, as the backend's two projections carry them.
   */
  function withSignatures(...evidences: TermsEvidence[]) {
    const readOne = onboardingDataSource.getOnboardingRequest.bind(onboardingDataSource)
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(async (id: string) => {
      const real = await readOne(id)
      return real && { ...real, termsAndConditionsSigned: real.termsAndConditionsSigned && { ...real.termsAndConditionsSigned, evidences } }
    })
    const listed = evidences.map((evidence) => ({ ...evidence, details: {} }))
    const readList = onboardingDataSource.listOnboardingRequests.bind(onboardingDataSource)
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockImplementation(async (...args) =>
      (await readList(...args)).map((request) => ({
        ...request,
        termsAndConditionsSigned: request.termsAndConditionsSigned && { ...request.termsAndConditionsSigned, evidences: listed },
      })),
    )
  }

  const termsValue = (wrapper: Awaited<ReturnType<typeof mountDetails>>) =>
    wrapper.get('[data-testid="company-terms"] dd').text()

  const termsSignatureRows = (wrapper: Awaited<ReturnType<typeof mountDetails>>) =>
    wrapper
      .findAll('[data-testid="document-row"]')
      .filter((row) => row.text().includes(i18n.global.t('evidence.type.TermsAndConditionsSignature')))

  it('shows the signed version beside the status in the Company details row', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(termsValue(wrapper)).toBe('Verified · Version 2.0.0')
  })

  it.each([
    ['no version', undefined],
    ['an empty version', ''],
  ])('shows only the status when the signature records %s', async (_label, version) => {
    withSignatures(signature('sig-1', version, '2026-01-01T00:00:00Z'))
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(termsValue(wrapper)).toBe('Verified')
    expect(termsSignatureRows(wrapper)[0].text()).not.toMatch(/version/i)
  })

  it('leaves the row as the status alone when there is no signature evidence at all', async () => {
    // Every seeded request past submit holds a signature, so drop it from both reads.
    const readOne = onboardingDataSource.getOnboardingRequest.bind(onboardingDataSource)
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(async (id: string) => {
      const real = await readOne(id)
      return real && { ...real, termsAndConditionsSigned: null }
    })
    const readList = onboardingDataSource.listOnboardingRequests.bind(onboardingDataSource)
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockImplementation(async (...args) =>
      (await readList(...args)).map((request) => ({ ...request, termsAndConditionsSigned: null })),
    )
    const wrapper = await mountDetails(SUBMITTED)

    expect(termsValue(wrapper)).toBe('—')
  })

  it('shows only the status when the attribute carries a status but no signature evidence', async () => {
    withSignatures()
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(termsValue(wrapper)).toBe('Verified')
  })

  it('shows the newest non-replaced signature in Company details, and each signature row its own version', async () => {
    withSignatures(
      signature('sig-old', '1.0.0', '2026-01-01T00:00:00Z', '2026-02-01T00:00:00Z'),
      signature('sig-new', '2.1.0', '2026-02-01T00:00:00Z'),
    )
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(termsValue(wrapper)).toBe('Verified · Version 2.1.0')
    const rows = termsSignatureRows(wrapper)
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Version 1.0.0')
    expect(rows[0].text()).not.toContain('2.1.0')
    expect(rows[1].text()).toContain('Version 2.1.0')
    expect(rows[1].text()).not.toContain('1.0.0')
  })

  it('adds no version to document rows of other evidence types', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const others = wrapper
      .findAll('[data-testid="document-row"]')
      .filter((row) => !row.text().includes(i18n.global.t('evidence.type.TermsAndConditionsSignature')))
    expect(others.length).toBeGreaterThan(0)
    for (const row of others) expect(row.text()).not.toMatch(/version/i)
  })

  it.each([
    ['nl-NL', 'Versie 2.0.0'],
    ['de-DE', 'Version 2.0.0'],
  ])('words the version in %s', async (locale, expected) => {
    i18n.global.locale.value = locale as typeof i18n.global.locale.value
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(termsValue(wrapper)).toContain(expected)
    expect(termsSignatureRows(wrapper)[0].text()).toContain(expected)
  })
})

describe('RequestDetailsView — verification method and terms row in Company details', () => {
  const REQUEST_ID = '99999999-9999-4999-8999-999999999995'

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  const eHerkenning = (flagged = false): NonNullable<AdminOnboardingRequest['evidenceDetails']> => ({
    type: 'EHerkenning',
    matched: !flagged,
    flagged,
    status: flagged ? 'Rejected' : 'Approved',
    assuranceLevel: 'SUBSTANTIAL',
    verifiedAt: '2026-07-05T00:00:00Z',
    details: {},
  })

  const mandate = wire.evidence({
    id: 'aaaa1117-0000-4000-8000-000000000001',
    type: 'Mandate',
    validationStatus: 'Pending',
    source: 'ByParticipant',
    createdAt: '2026-07-05T00:00:00Z',
  })

  /** The one identifier a request in this block holds, carrying `evidences`. */
  const kvkIdentifier = (id: string, evidences: Evidence[]) =>
    wire.identifier({
      id,
      label: 'KvK 68750110',
      identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' },
      primary: true,
      validationStatus: 'Pending',
      evidences,
    })

  /** Serves `overrides` as the one request in the queue and as its read-one view. */
  async function mountWith(overrides: Partial<AdminOnboardingRequest>) {
    const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: REQUEST_ID,
      status: 'NeedsReview',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      ...overrides,
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([request])
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(request)
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValue([])
    return mountDetails(REQUEST_ID)
  }

  const TERMS_ATTRIBUTE_ID = 'cccc1117-0000-4000-8000-000000000001'

  const withMandate = { identifiers: [kvkIdentifier('bbbb1117-0000-4000-8000-000000000001', [mandate])] }

  const methodValue = (wrapper: Awaited<ReturnType<typeof mountDetails>>) =>
    wrapper.get('[data-testid="company-verification-method"] dd').text()

  const termsValue = (wrapper: Awaited<ReturnType<typeof mountDetails>>) =>
    wrapper.get('[data-testid="company-terms"] dd').text()

  it('names uploaded documents as the verification method', async () => {
    const wrapper = await mountWith(withMandate)

    expect(methodValue(wrapper)).toBe('Uploaded documents')
  })

  it('names eHerkenning when the step-up matched', async () => {
    const wrapper = await mountWith({ evidenceDetails: eHerkenning() })

    expect(methodValue(wrapper)).toBe('eHerkenning')
  })

  it('names no method for a step-up that did not match, as the wizard counts no verification for it', async () => {
    const wrapper = await mountWith({ evidenceDetails: eHerkenning(true) })

    expect(methodValue(wrapper)).toBe('—')
  })

  it('names both when the applicant used eHerkenning and uploaded documents', async () => {
    const wrapper = await mountWith({ ...withMandate, evidenceDetails: eHerkenning() })

    expect(methodValue(wrapper)).toBe('eHerkenning, Uploaded documents')
  })

  it('shows no method when neither path produced evidence, nor for a register extract', async () => {
    const registerOnly = {
      identifiers: [
        kvkIdentifier('bbbb1117-0000-4000-8000-000000000002', [
          { ...mandate, id: 'aaaa1117-0000-4000-8000-000000000002', type: 'RegisterExtract', source: 'Automatic' },
        ]),
      ],
    }
    const wrapper = await mountWith(registerOnly)

    expect(methodValue(wrapper)).toBe('—')
  })

  it('names a matched step-up of another type by its own type, never as eHerkenning', async () => {
    const wrapper = await mountWith({ evidenceDetails: { ...eHerkenning(), type: 'RegisterExtract' } })

    expect(methodValue(wrapper)).toBe(i18n.global.t('evidence.type.RegisterExtract'))
  })

  it.each([['Rejected'], ['Expired']] as const)(
    'counts no upload the review marked %s and nobody replaced',
    async (verdict) => {
      const flaggedOnly = {
        identifiers: [kvkIdentifier('bbbb1117-0000-4000-8000-000000000003', [{ ...mandate, validationStatus: verdict }])],
      }
      const wrapper = await mountWith(flaggedOnly)

      expect(methodValue(wrapper)).toBe('—')
    },
  )

  it('counts the replacement of a rejected upload', async () => {
    const replaced = {
      identifiers: [
        kvkIdentifier('bbbb1117-0000-4000-8000-000000000004', [
            { ...mandate, validationStatus: 'Rejected' as const, supersededAt: '2026-07-06T00:00:00Z' },
            { ...mandate, id: 'aaaa1117-0000-4000-8000-000000000004' },
        ]),
      ],
    }
    const wrapper = await mountWith(replaced)

    expect(methodValue(wrapper)).toBe('Uploaded documents')
  })

  it('counts nothing when the replacement of a rejected upload is rejected too', async () => {
    const bothRejected = {
      identifiers: [
        kvkIdentifier('bbbb1117-0000-4000-8000-000000000005', [
            { ...mandate, validationStatus: 'Rejected' as const, supersededAt: '2026-07-06T00:00:00Z' },
            { ...mandate, id: 'aaaa1117-0000-4000-8000-000000000006', validationStatus: 'Rejected' as const },
        ]),
      ],
    }
    const wrapper = await mountWith(bothRejected)

    expect(methodValue(wrapper)).toBe('—')
  })

  it.each([
    ['nl-NL', 'Geüploade documenten'],
    ['de-DE', 'Hochgeladene Dokumente'],
  ])('words uploaded documents in %s', async (locale, expected) => {
    i18n.global.locale.value = locale as typeof i18n.global.locale.value
    const wrapper = await mountWith(withMandate)

    expect(methodValue(wrapper)).toBe(expected)
  })

  const signature = wire.evidence({
    id: 'aaaa1117-0000-4000-8000-000000000003',
    type: 'TermsAndConditionsSignature',
    validationStatus: 'Pending',
    source: 'ByParticipant',
    details: { version: '2.0.0' },
    createdAt: '2026-07-05T00:00:00Z',
  })

  it('reads a signature nobody has reviewed yet as signed, not pending', async () => {
    const wrapper = await mountWith({
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [signature] },
    })

    expect(termsValue(wrapper)).toBe('Signed · Version 2.0.0')
  })

  it.each([
    ['no signature at all', []],
    ['only a replaced signature', [{ ...signature, supersededAt: '2026-07-06T00:00:00Z' }]],
  ] as const)('keeps pending when the request has %s', async (_label, evidences) => {
    const wrapper = await mountWith({
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [...evidences] },
    })

    expect(termsValue(wrapper)).toBe('Pending')
  })

  it.each([
    ['Rejected', 'Signature rejected · Version 2.0.0'],
    ['Expired', 'Signature expired · Version 2.0.0'],
  ] as const)(
    'names the verdict on a signature the review marked %s while the attribute is still pending',
    async (verdict, expected) => {
      const wrapper = await mountWith({
        termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [{ ...signature, validationStatus: verdict }] },
      })

      expect(termsValue(wrapper)).toBe(expected)
    },
  )

  it('words a rejected signature in nl-NL', async () => {
    i18n.global.locale.value = 'nl-NL'
    const wrapper = await mountWith({
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [{ ...signature, validationStatus: 'Rejected' }] },
    })

    expect(termsValue(wrapper)).toBe('Handtekening afgewezen · Versie 2.0.0')
  })

  it('adds no version when no current signature is on file, even if the byId read holds one the queue read lists not', async () => {
    const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: REQUEST_ID,
      status: 'NeedsReview',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [] },
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([request])
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(wire.adminOnboardingRequest({
      ...request,
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [{ ...signature, id: 'aaaa1117-0000-4000-8000-000000000099' }] },
    }))
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValue([])
    const wrapper = await mountDetails(REQUEST_ID)

    expect(termsValue(wrapper)).toBe('Pending')
  })

  it('gives a verified acceptance the version that was approved, not a newer re-sign awaiting review', async () => {
    const wrapper = await mountWith({
      termsAndConditionsSigned: {
        id: TERMS_ATTRIBUTE_ID,
        validationStatus: 'Verified',
        evidences: [
          { ...signature, id: 'aaaa1117-0000-4000-8000-000000000007', validationStatus: 'Approved', details: { version: '1.0.0' } },
          { ...signature, createdAt: '2026-07-06T00:00:00Z' },
        ],
      },
    })

    expect(termsValue(wrapper)).toBe('Verified · Version 1.0.0')
  })

  it('keeps a rejected signature reading as rejected', async () => {
    const wrapper = await mountWith({
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Rejected', evidences: [{ ...signature, validationStatus: 'Rejected' }] },
    })

    expect(termsValue(wrapper)).toBe('Rejected · Version 2.0.0')
  })

  it('calls the newest signature what it is, not an older one the review left alone', async () => {
    const wrapper = await mountWith({
      termsAndConditionsSigned: {
        id: TERMS_ATTRIBUTE_ID,
        validationStatus: 'Pending',
        evidences: [
          { ...signature, id: 'aaaa1117-0000-4000-8000-000000000005', details: { version: '1.0.0' } },
          { ...signature, validationStatus: 'Rejected', createdAt: '2026-07-06T00:00:00Z' },
        ],
      },
    })

    expect(termsValue(wrapper)).toBe('Signature rejected · Version 2.0.0')
  })

  it('follows the live queue read when the byId read lags behind it', async () => {
    const queued: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: REQUEST_ID,
      status: 'NeedsReview',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Verified', evidences: [{ ...signature, validationStatus: 'Approved' }] },
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([queued])
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(wire.adminOnboardingRequest({
      ...queued,
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [signature] },
    }))
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValue([])
    const wrapper = await mountDetails(REQUEST_ID)

    expect(termsValue(wrapper)).toBe('Verified · Version 2.0.0')
  })

  it('still shows both rows from the queue read when the byId read fails', async () => {
    const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: REQUEST_ID,
      status: 'NeedsReview',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      ...withMandate,
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [signature] },
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([request])
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockRejectedValue(new Error('session expired'))
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValue([])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const wrapper = await mountDetails(REQUEST_ID)

    expect(methodValue(wrapper)).toBe('Uploaded documents')
    expect(termsValue(wrapper)).toBe('Signed')
  })

  it("shows the new request's rows, not the previous one's, while its byId read is still under way", async () => {
    const OTHER_ID = '99999999-9999-4999-8999-999999999994'
    const first: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: REQUEST_ID,
      status: 'NeedsReview',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      evidenceDetails: eHerkenning(),
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [signature] },
    })
    const second: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: OTHER_ID,
      status: 'NeedsReview',
      legalName: 'Second Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      ...withMandate,
      termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [] },
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([first, second])
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation((id: string) =>
      id === REQUEST_ID ? Promise.resolve(first) : new Promise(() => {}),
    )
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValue([])
    const wrapper = await mountDetails(REQUEST_ID)
    expect(termsValue(wrapper)).toBe('Signed · Version 2.0.0')

    await wrapper.setProps({ requestId: OTHER_ID })
    await flushPromises()

    expect(methodValue(wrapper)).toBe('Uploaded documents')
    expect(termsValue(wrapper)).toBe('Pending')
  })

  describe('Documents card across a request switch', () => {
    const OTHER_ID = '99999999-9999-4999-8999-999999999994'
    const rowCount = (wrapper: Awaited<ReturnType<typeof mountDetails>>) =>
      wrapper.findAll('[data-testid="document-row"]').length

    function setup() {
      const first: AdminOnboardingRequest = wire.adminOnboardingRequest({
        id: REQUEST_ID,
        status: 'NeedsReview',
        legalName: 'Fresh Freight B.V.',
        intakeCountry: 'NL',
        createdAt: '2026-07-06T00:00:00Z',
        evidenceDetails: eHerkenning(),
        termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [signature] },
      })
      const second: AdminOnboardingRequest = wire.adminOnboardingRequest({
        id: OTHER_ID,
        status: 'NeedsReview',
        legalName: 'Second Freight B.V.',
        intakeCountry: 'NL',
        createdAt: '2026-07-06T00:00:00Z',
        ...withMandate,
        termsAndConditionsSigned: { id: TERMS_ATTRIBUTE_ID, validationStatus: 'Pending', evidences: [] },
      })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([first, second])
      vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValue([])
      const resolvers: Record<string, (value: AdminOnboardingRequest) => void> = {}
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(
        (id: string) =>
          new Promise<AdminOnboardingRequest>((resolve) => {
            resolvers[id] = resolve
          }),
      )
      return { first, second, resolvers }
    }

    it("shows B's documents, not A's, when A's byId read resolves last", async () => {
      const { first, second, resolvers } = setup()
      const wrapper = await mountDetails(REQUEST_ID)
      await flushPromises()
      await wrapper.setProps({ requestId: OTHER_ID })
      await flushPromises()

      resolvers[OTHER_ID](second)
      await flushPromises()
      resolvers[REQUEST_ID](first)
      await flushPromises()

      expect(rowCount(wrapper)).toBe(1)
      expect(wrapper.get('[data-testid="document-row"]').text()).not.toContain('Terms')
      expect(wrapper.find('[data-testid="documents-empty"]').exists()).toBe(false)
    })

    it("clears A's documents as soon as the request changes, before B's read returns", async () => {
      const { first, resolvers } = setup()
      const wrapper = await mountDetails(REQUEST_ID)
      await flushPromises()
      resolvers[REQUEST_ID](first)
      await flushPromises()
      expect(rowCount(wrapper)).toBeGreaterThan(0)

      await wrapper.setProps({ requestId: OTHER_ID })
      await flushPromises()

      expect(rowCount(wrapper)).toBe(0)
      expect(wrapper.find('[data-testid="documents-empty"]').exists()).toBe(true)
    })
  })

  describe('Evaluation, activity and enrichment run across a request switch', () => {
    const OTHER_ID = '99999999-9999-4999-8999-999999999996'
    type Wrapper = Awaited<ReturnType<typeof mountDetails>>
    type Evaluation = Awaited<ReturnType<typeof onboardingDataSource.getEvaluation>>
    type Activity = Awaited<ReturnType<typeof onboardingDataSource.listActivity>>
    type Run = Awaited<ReturnType<typeof onboardingDataSource.getLatestEnrichmentRun>>

    const evaluationA = { requestId: REQUEST_ID, marker: 'A' } as unknown as Evaluation
    const evaluationB = { requestId: OTHER_ID, marker: 'B' } as unknown as Evaluation
    const activityA: Activity = [wire.onboardingActivity({ kind: 'created', actor: null, occurredAt: '2026-07-01T12:00:00Z', reason: null })]
    const activityB: Activity = [
      wire.onboardingActivity({ kind: 'approved', actor: null, occurredAt: '2026-07-05T12:00:00Z', reason: null }),
      wire.onboardingActivity({ kind: 'sent-back', actor: null, occurredAt: '2026-07-03T12:00:00Z', reason: null }),
    ]
    const conflictRunA: Run = {
      id: '55555555-0000-4000-8000-000000000a01',
      trigger: 'MANUAL',
      status: 'CONFLICT',
      failureReason: 'guard conflict',
      blockedWrites: [],
      enricherOutcomes: [],
      ranAt: '2026-07-05T00:00:00Z',
    }

    const failedRunB: Run = { ...conflictRunA!, id: '55555555-0000-4000-8000-000000000b01', status: 'FAILED' }

    function setup({ deferRuns = false } = {}) {
      const runs: Record<string, (value: Run) => void> = {}
      const base = {
        status: 'NeedsReview',
        intakeCountry: 'NL',
        createdAt: '2026-07-06T00:00:00Z',
      } as const
      const first: AdminOnboardingRequest = wire.adminOnboardingRequest({ id: REQUEST_ID, legalName: 'Fresh Freight B.V.', ...base })
      const second: AdminOnboardingRequest = wire.adminOnboardingRequest({ id: OTHER_ID, legalName: 'Second Freight B.V.', ...base })
      vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([first, second])
      vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(async (id: string) =>
        id === REQUEST_ID ? first : second,
      )
      vi.spyOn(onboardingDataSource, 'enrichNow').mockResolvedValue(undefined)
      const evaluations: Record<string, (value: Evaluation) => void> = {}
      const activities: Record<string, (value: Activity) => void> = {}
      vi.spyOn(onboardingDataSource, 'getEvaluation').mockImplementation(
        (id: string) => new Promise<Evaluation>((resolve) => void (evaluations[id] = resolve)),
      )
      vi.spyOn(onboardingDataSource, 'listActivity').mockImplementation(
        (id: string) => new Promise<Activity>((resolve) => void (activities[id] = resolve)),
      )
      vi.spyOn(onboardingDataSource, 'getLatestEnrichmentRun').mockImplementation((id: string) =>
        deferRuns
          ? new Promise<Run>((resolve) => void (runs[id] = resolve))
          : Promise.resolve(id === REQUEST_ID ? conflictRunA : failedRunB),
      )
      return { evaluations, activities, runs }
    }

    const shownEvaluation = (wrapper: Wrapper) => wrapper.findComponent(DecisionPanel).props('evaluation')
    const eventCount = (wrapper: Wrapper) => wrapper.findAll('[data-testid="activity-event"]').length

    it("shows B's activity and evaluation, not A's, when A's reads resolve last", async () => {
      const { evaluations, activities } = setup()
      const wrapper = await mountDetails(REQUEST_ID)
      await flushPromises()
      await wrapper.setProps({ requestId: OTHER_ID })
      await flushPromises()

      evaluations[OTHER_ID](evaluationB)
      activities[OTHER_ID](activityB)
      await flushPromises()
      evaluations[REQUEST_ID](evaluationA)
      activities[REQUEST_ID](activityA)
      await flushPromises()

      expect(eventCount(wrapper)).toBe(2)
      expect(shownEvaluation(wrapper)).toStrictEqual(evaluationB)
    })

    it("clears A's activity and evaluation as soon as the request changes, before B's reads return", async () => {
      const { evaluations, activities } = setup()
      const wrapper = await mountDetails(REQUEST_ID)
      await flushPromises()
      evaluations[REQUEST_ID](evaluationA)
      activities[REQUEST_ID](activityA)
      await flushPromises()
      expect(eventCount(wrapper)).toBe(1)
      expect(shownEvaluation(wrapper)).toStrictEqual(evaluationA)

      await wrapper.setProps({ requestId: OTHER_ID })
      await flushPromises()

      expect(eventCount(wrapper)).toBe(0)
      expect(wrapper.find('[data-testid="activity-empty"]').exists()).toBe(true)
      expect(shownEvaluation(wrapper)).toBeUndefined()
    })

    it("shows B's enrichment run, not A's, after a switch", async () => {
      setup()
      const wrapper = await mountDetails(REQUEST_ID)
      await flushPromises()
      expect(wrapper.find('[data-testid="enrichment-run-conflict"]').exists()).toBe(true)

      await wrapper.setProps({ requestId: OTHER_ID })
      await flushPromises()

      expect(wrapper.find('[data-testid="enrichment-run-conflict"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="enrichment-run-failure"]').exists()).toBe(true)
    })

    it("shows B's enrichment run, not A's, when A's run read resolves last", async () => {
      const { runs } = setup({ deferRuns: true })
      const wrapper = await mountDetails(REQUEST_ID)
      await flushPromises()
      await wrapper.setProps({ requestId: OTHER_ID })
      await flushPromises()

      runs[OTHER_ID](failedRunB)
      await flushPromises()
      runs[REQUEST_ID](conflictRunA)
      await flushPromises()

      expect(wrapper.find('[data-testid="enrichment-run-conflict"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="enrichment-run-failure"]').exists()).toBe(true)
    })

    it("clears A's enrichment run as soon as the request changes, before B's run returns", async () => {
      const { runs } = setup({ deferRuns: true })
      const wrapper = await mountDetails(REQUEST_ID)
      await flushPromises()
      runs[REQUEST_ID](conflictRunA)
      await flushPromises()
      expect(wrapper.find('[data-testid="enrichment-run-conflict"]').exists()).toBe(true)

      await wrapper.setProps({ requestId: OTHER_ID })
      await flushPromises()

      expect(wrapper.find('[data-testid="enrichment-run-conflict"]').exists()).toBe(false)
    })
  })
})

describe('RequestDetailsView — eHerkenning summary for a step-up that is neither matched nor flagged', () => {
  const REQUEST_ID = '99999999-9999-4999-8999-999999999993'

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  const stepUp = (validationStatus: 'Approved' | 'Rejected' | 'Expired' | 'Pending') =>
    wire.evidence({
      id: 'aaaa1846-0000-4000-8000-000000000001',
      type: 'EHerkenning',
      validationStatus,
      source: 'Automatic',
      createdAt: '2026-07-05T00:00:00Z',
    })

  /** A request whose step-up evidence has `validationStatus`, with the summary the backend derives from it. */
  async function mountWithStepUp(validationStatus: 'Approved' | 'Rejected' | 'Expired' | 'Pending') {
    const request: AdminOnboardingRequest = wire.adminOnboardingRequest({
      id: REQUEST_ID,
      status: 'NeedsReview',
      legalName: 'Fresh Freight B.V.',
      intakeCountry: 'NL',
      createdAt: '2026-07-06T00:00:00Z',
      identifiers: [wire.identifier({ validationStatus: 'Pending', label: 'KvK 68750110', identifierUri: { scheme: { value: 'urn:iso6523:0106' }, value: '68750110' }, id: 'bbbb1846-0000-4000-8000-000000000001', evidences: [stepUp(validationStatus)] })],
      evidenceDetails: {
        type: 'EHerkenning',
        matched: validationStatus === 'Approved',
        flagged: validationStatus === 'Rejected',
        status: validationStatus,
        assuranceLevel: 'SUBSTANTIAL',
        verifiedAt: '2026-07-05T00:00:00Z',
        details: {},
      },
    })
    vi.spyOn(onboardingDataSource, 'listOnboardingRequests').mockResolvedValue([request])
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockResolvedValue(request)
    vi.spyOn(onboardingDataSource, 'listActivity').mockResolvedValue([])
    return mountDetails(REQUEST_ID)
  }

  const summary = (wrapper: Awaited<ReturnType<typeof mountDetails>>) =>
    wrapper.get('[data-testid="control-evidence-summary"]')

  it('reads an expired step-up as Expired, agreeing with the verification method beside it', async () => {
    const wrapper = await mountWithStepUp('Expired')

    expect(summary(wrapper).find('[data-testid="control-evidence-expired"]').text()).toBe('Expired')
    expect(wrapper.get('[data-testid="company-verification-method"] dd').text()).toBe('—')
  })

  it('reads a step-up that is neither matched, flagged nor expired as not yet verified, never as matched', async () => {
    const wrapper = await mountWithStepUp('Pending')

    expect(summary(wrapper).find('[data-testid="control-evidence-notYetVerified"]').exists()).toBe(true)
    expect(summary(wrapper).find('[data-testid="control-evidence-matched"]').exists()).toBe(false)
  })

  it.each([
    ['Approved', 'matched'],
    ['Rejected', 'flagged'],
  ] as const)('keeps a %s step-up reading %s', async (validationStatus, state) => {
    const wrapper = await mountWithStepUp(validationStatus)

    expect(summary(wrapper).find(`[data-testid="control-evidence-${state}"]`).exists()).toBe(true)
  })

  it('reads Expired in the mock environment once the step-up there is expired', async () => {
    await onboardingDataSource.expireEvidence(
      UNDER_REVIEW,
      'eeee2222-0000-0000-0000-000000000004',
      'Step-up older than policy allows',
    )
    const wrapper = await mountDetails(UNDER_REVIEW)

    expect(summary(wrapper).find('[data-testid="control-evidence-expired"]').text()).toBe('Expired')
    expect(wrapper.get('[data-testid="company-verification-method"] dd').text()).toBe('Uploaded documents')
  })

  it.each([
    ['nl-NL', 'Verlopen'],
    ['de-DE', 'Abgelaufen'],
  ])('words Expired in %s', async (locale, expected) => {
    i18n.global.locale.value = locale as typeof i18n.global.locale.value
    const wrapper = await mountWithStepUp('Expired')

    expect(summary(wrapper).get('[data-testid="control-evidence-expired"]').text()).toBe(expected)
  })
})

describe('RequestDetailsView — a judgement reopened on a freshly loaded request', () => {
  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    resetMockOnboardingData()
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  const JUDGE_SUB = '3f1b7c22-0000-4000-8000-00000000abcd'

  /** The judged signatory check, declaring the judgement's evidence row the way the service's composition check does. */
  const judgedEvaluation: Evaluation = {
    rollup: 'ATTENTION',
    checks: [
      {
        checkId: 'terms.signatory-authorized',
        outcome: 'SATISFIED',
        submitObs: 'ADVISORY',
        acceptObs: 'ADVISORY',
        messageKey: 'onboarding.evaluation.check.terms.signatory-authorized',
        defaultMessage: 'Signatory is authorised to represent the company',
        overridableAtApproval: false,
        restatableByAdmin: false,
        awaitingStep: null,
        awaitingStepOutcome: null,
        awaitingStepFailureReason: null,
        evidence: [
          {
            attestationId: 'attestation-judgement-1',
            evidenceId: 'judgement-1',
            evidenceType: 'AdminJudgement',
            attestationType: 'judged',
            support: 'Supported',
          },
        ],
      },
    ],
    attributeRequirements: [],
  }
  judgedEvaluation.attributeRequirements = [
    {
      id: 'terms-and-conditions-accepted',
      labelKey: 'onboarding.evaluation.decision.terms-and-conditions-accepted',
      defaultLabel: 'Terms & conditions signed',
      suggestedRollup: 'ATTENTION',
      checks: judgedEvaluation.checks,
      validationStatus: null,
    },
  ]

  function withJudgementRow(judgements: AdminOnboardingRequest['judgements']) {
    const readOne = onboardingDataSource.getOnboardingRequest.bind(onboardingDataSource)
    vi.spyOn(onboardingDataSource, 'getOnboardingRequest').mockImplementation(async (id: string) => {
      const real = await readOne(id)
      return real && { ...real, judgements }
    })
    vi.spyOn(onboardingDataSource, 'getEvaluation').mockResolvedValue(judgedEvaluation)
  }

  it('reads who judged, when and why off the request\'s own judgement row', async () => {
    withJudgementRow([
      {
        id: 'judgement-1',
        type: 'AdminJudgement',
        validationStatus: 'Approved',
        source: 'ByAdmin',
        reason: null,
        reasonCode: null,
        createdAt: '2026-09-01T10:00:00Z',
        createdBy: { id: JUDGE_SUB, name: 'Anneke de Vries', resolution: 'Known' },
        updatedAt: null,
        supersededAt: null,
        supersededByEvidenceId: null,
        details: { judgedBy: { id: JUDGE_SUB, name: 'Anneke de Vries', resolution: 'Known' }, judgedAt: '2026-09-01T10:00:00Z', rationale: 'Mandate checked.' },
      },
    ])
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.get('[data-testid="decision-view-evidence-terms-and-conditions-accepted"]').trigger('click')

    expect(inBody().find('[data-testid="modal-judgement-already-decided"]').exists()).toBe(false)
    expect(inBody().get('[data-testid="modal-judgement-recorded-terms.signatory-authorized"]').text()).toBe(
      'Approved by Anneke de Vries on 1 Sept 2026 — Mandate checked.',
    )
  })

  it('does not list the judgement among the request\'s documents', async () => {
    withJudgementRow([
      {
        id: 'judgement-1',
        type: 'AdminJudgement',
        validationStatus: 'Approved',
        source: 'ByAdmin',
        reason: null,
        reasonCode: null,
        createdAt: '2026-09-01T10:00:00Z',
        createdBy: null,
        updatedAt: null,
        supersededAt: null,
        supersededByEvidenceId: null,
        details: { judgedBy: { id: JUDGE_SUB, name: 'Anneke de Vries', resolution: 'Known' }, judgedAt: '2026-09-01T10:00:00Z', rationale: 'Mandate checked.' },
      },
    ])
    const withJudgement = await mountDetails(UNDER_REVIEW)
    const rowsWithJudgement = withJudgement.findAll('[data-testid="document-row"]').length
    expect(withJudgement.find('[data-testid="document-menu-toggle-judgement-1"]').exists()).toBe(false)
    withJudgement.unmount()

    // The spy reads through the real data source, so it is restored before the second one wraps it.
    vi.restoreAllMocks()
    withJudgementRow([])
    const withoutJudgement = await mountDetails(UNDER_REVIEW)

    expect(rowsWithJudgement).toBe(withoutJudgement.findAll('[data-testid="document-row"]').length)
  })

  it('still falls back to "already decided" when the request carries no row for the judged check', async () => {
    withJudgementRow([])
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.get('[data-testid="decision-view-evidence-terms-and-conditions-accepted"]').trigger('click')

    expect(inBody().find('[data-testid="modal-judgement-already-decided"]').exists()).toBe(true)
  })

  it('opens the evidence modal over the whole page, not inside the sticky review column', async () => {
    withJudgementRow([])
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.get('[data-testid="decision-view-evidence-terms-and-conditions-accepted"]').trigger('click')
    await settleDialog()

    const mask = document.querySelector('[data-testid="evidence-modal-mask"]')
    expect(mask).not.toBeNull()
    expect(wrapper.get('[data-testid="review-column"]').element.contains(mask)).toBe(false)
  })
})

/** PrimeVue's Dialog settles its open transition over a real double requestAnimationFrame. */
async function settleDialog() {
  await flushPromises()
  await new Promise((resolve) => setTimeout(resolve, 50))
  await flushPromises()
}

describe('RequestDetailsView review column dialogs', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    router = createRouter({ history: createMemoryHistory(), routes })
    i18n.global.locale.value = 'en-GB'
  })

  it('opens the decision confirm dialog over the whole page, not inside the sticky review column', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    await wrapper.get('[data-testid="action-reject"]').trigger('click')
    await settleDialog()

    const mask = document.querySelector('[data-testid="decision-confirm-modal-mask"]')
    expect(mask).not.toBeNull()
    expect(wrapper.get('[data-testid="review-column"]').element.contains(mask)).toBe(false)
  })

  it('keeps the review column decision buttons keyboard-reachable inside its inner scroll area', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const buttons = wrapper.get('[data-testid="review-column"]').findAll('[data-testid^="action-"]')
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) {
      expect(button.element.tagName).toBe('BUTTON')
      expect(button.attributes('tabindex')).not.toBe('-1')
      expect(button.attributes('disabled')).toBeUndefined()
    }
  })

  it('makes the Activity/Notes tab body a focusable tabpanel, so the keyboard can scroll it', async () => {
    const wrapper = await mountDetails(UNDER_REVIEW)

    const body = wrapper.get('[data-testid="details-tab-body"]')
    expect(body.attributes('role')).toBe('tabpanel')
    expect(body.attributes('tabindex')).toBe('0')
    // The card clips overflow, so the focus ring is inset to stay visible.
    expect(body.classes()).toEqual(
      expect.arrayContaining(['focus-visible:ring-2', 'focus-visible:ring-inset', 'focus-visible:ring-accent']),
    )
    expect(body.attributes('aria-label')).toBe(wrapper.get('[data-testid="details-tab-activities"]').text())

    await wrapper.get('[data-testid="details-tab-notes"]').trigger('click')
    expect(wrapper.get('[data-testid="details-tab-body"]').attributes('aria-label')).toBe(
      wrapper.get('[data-testid="details-tab-notes"]').text(),
    )
  })
})
