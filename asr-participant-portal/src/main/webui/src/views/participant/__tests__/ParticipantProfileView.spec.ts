import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'

const push = vi.fn()
vi.mock('vue-router', async () => {
  const actual = await vi.importActual<typeof import('vue-router')>('vue-router')
  return {
    ...actual,
    useRouter: () => ({
      push,
    }),
  }
})

import ParticipantProfileView from '@basic-data-infrastructure/participant-portal/views/participant/ParticipantProfileView.vue'
import { expectLayoutTiers, expectWideSet, STOCK_PREFIX } from '@/__tests__/responsiveContract'
import { i18n } from '@/i18n'
import { onboardingDataSource } from '@/data'
import { formatDate } from '@/lib/format'
import { resetMockOnboardingData } from '@/data/mock'
import { PARTICIPANT_ID, PARTICIPANT_PROFILE_FIXTURE } from '@/data/mock/participantFixtures'
import * as wire from '@/data/mock/wire'

/** Every evidence date on a profile, the same set the summary strip takes its minimum over. */
function allEvidenceDates(profile: typeof PARTICIPANT_PROFILE_FIXTURE): string[] {
  const evidence = [
    ...(profile.identifiers ?? []).flatMap((identifier) => identifier.evidence ?? []),
    ...(profile.termsAndConditions?.evidence ?? []),
  ]
  return evidence.map((item) => item.updatedAt ?? item.createdAt ?? '').filter(Boolean)
}

async function mountProfile(participantId: string | undefined) {
  const wrapper = mount(ParticipantProfileView, {
    props: { participantId },
    global: {
      plugins: [i18n],
      stubs: { RouterLink: RouterLinkStub },
    },
  })
  await flushPromises()
  return wrapper
}

const { t } = i18n.global

/** A tab's own label, read with its count span left out. */
function tabLabel(tab: { element: Element }): string {
  const copy = tab.element.cloneNode(true) as Element
  copy.querySelectorAll('span').forEach((span) => span.remove())
  return copy.textContent?.trim() ?? ''
}

describe('ParticipantProfileView — variant C (summary strip, then tabs)', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    // DocumentPreviewModal is a PrimeVue Dialog, teleported to document.body —
    // outside the mounted wrapper's own tree, so an unmount does not clean it
    // up. Left in place, it leaks into the next test's document.querySelector.
    document.body.innerHTML = ''
  })

  it('renders the Active status chip and a plain-language body line', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="participant-status-chip"]').text()).toBe('Active participant')
    expect(wrapper.text()).toContain('can share and access trade data')
  })

  it('shows the attention count for the fixture\'s non-verified attributes', async () => {
    // The default mock profile has 1 rejected LEI identifier and 1 verified KvK, plus verified T&C.
    const wrapper = await mountProfile(PARTICIPANT_ID)

    // Rejected (LEI) = 1
    const tile = wrapper.find('[data-testid="participant-attention-tile"]')
    expect(tile.text()).toContain('1 item needs your attention')
    expect(tile.classes()).toContain('bg-status-review-soft')
  })

  it('shows "All current" confirmation tile when all attributes are verified', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfile').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: (PARTICIPANT_PROFILE_FIXTURE.identifiers ?? []).map((id) => ({
        ...id,
        validationStatus: 'Verified' as const,
      })),
      termsAndConditions: {
        ...PARTICIPANT_PROFILE_FIXTURE.termsAndConditions!,
        validationStatus: 'Verified' as const,
      },
    })
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const tile = wrapper.find('[data-testid="participant-attention-tile"]')
    expect(tile.text()).toContain('Everything the register holds is current')
    expect(tile.classes()).toContain('bg-status-approved-soft')
    expect(tile.text()).not.toContain('needs your attention')
  })

  it('shows the OLDEST evidence date, not the newest', async () => {
    // Both bounds are derived from the fixture rather than hardcoded, so this
    // fails if the strip ever switches to a max — a "not the newest" assertion
    // alone passes vacuously whenever the newest date is simply absent.
    const dates = allEvidenceDates(PARTICIPANT_PROFILE_FIXTURE).sort()
    const oldest = formatDate(dates[0], 'en-GB')
    const newest = formatDate(dates[dates.length - 1], 'en-GB')
    expect(oldest).not.toBe(newest)

    const wrapper = await mountProfile(PARTICIPANT_ID)

    const tile = wrapper.find('[data-testid="participant-attention-tile"]').text()
    expect(tile).toContain(oldest)
    expect(tile).not.toContain(newest)
  })

  // COMP-954: the standalone verification tab is gone (2026-08-31 design
  // drop); the attention tile's arrow link now opens the identifiers tab,
  // the surviving surface that shows per-item validation-status chips
  // (INFERRED — the ticket named dropping the tab, not this link's new target).
  it('the "Identifiers →" link switches to the identifiers tab', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    await wrapper.find('[data-testid="participant-verification-link"]').trigger('click')

    expect(wrapper.find('[data-testid="participant-panel-identifiers"]').exists()).toBe(true)
  })

  // COMP-956: "My systems" moved off this view onto its own route
  // (ParticipantSystemsView) — this view renders exactly four tabs now.
  it('renders exactly four tabs — Details, Documents, Identifiers, Contact — and no systems tab', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    for (const tab of ['basics', 'identifiers', 'documents', 'contacts']) {
      expect(wrapper.find(`[data-testid="participant-tab-${tab}"]`).exists()).toBe(true)
    }
    expect(wrapper.findAll('[role="tab"]')).toHaveLength(4)
    expect(wrapper.find('[data-testid="participant-tab-verification"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="participant-tab-systems"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="participant-status-chip"]').exists()).toBe(true)
  })

  // COMP-985, COMP-1127: the Organisation-details tab groups its fields into 3 headed
  // sections (General/Address/Other) and shows website.
  it('the organisation-details tab groups its fields into 3 headed sections', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const sections = wrapper.findAll('[data-testid="participant-basics-section"]')
    expect(sections).toHaveLength(3)

    const text = wrapper.find('[data-testid="participant-panel-basics"]').text()
    expect(text).toContain('Website')
    expect(text).not.toContain('Nature of organisation')
    expect(text).not.toContain('Reason for joining')
  })

  it('the documents tab lists the identifiers Document evidence plus the signed T&C, with View and Download actions', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-tab-documents"]').trigger('click')

    // The fixture's identifiers carry KvkCheck/RegisterExtract/OnboardingApproval/
    // LeiCheck/SanctionScreening evidence too — none of those are Document-typed,
    // so a row count above the fixture's single Document entry plus the T&C
    // entry would mean the filter let a check/derivation row through.
    const rows = wrapper.findAll('[data-testid="document-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].find('[data-testid="document-view-button"]').exists()).toBe(true)
    expect(rows[0].find('[data-testid="document-download-button"]').exists()).toBe(true)
    expect(rows[1].find('[data-testid="document-view-button"]').exists()).toBe(true)
    expect(rows[1].find('[data-testid="document-download-button"]').exists()).toBe(true)

    // COMP-954 design drop: each row also names what the document IS FOR (its
    // type — the evidence-type label, since the fixture's row carries no
    // fileName) and when it was shared, sourced from the
    // evidence's own createdAt rather than left unrendered.
    const rowText = rows[0].text()
    expect(rowText).toContain('Uploaded document')
    expect(rowText).not.toContain('724500VKKSH9QOLTFR81')
    expect(rowText).toContain(
      formatDate(PARTICIPANT_PROFILE_FIXTURE.identifiers![1].evidence![1].createdAt!, 'en-GB'),
    )

    // The signed T&C's own evidence — dropped previously by a `type === 'Mandate'` filter that
    // never matches its `TermsAndConditionsSignature` type — now appears as its own row.
    expect(rows[1].text()).toContain(t('participant.profile.terms'))
  })

  it('a document row whose evidence never stored a file offers neither View nor Download', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfile').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: [
        {
          ...PARTICIPANT_PROFILE_FIXTURE.identifiers![0],
          evidence: [wire.evidence({ createdAt: '2026-07-01T09:00:00Z', id: 'no-doc', type: 'Mandate', validationStatus: 'Pending', source: 'ByParticipant' })],
        },
      ],
      termsAndConditions: null,
    })

    const wrapper = await mountProfile(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-tab-documents"]').trigger('click')

    const row = wrapper.get('[data-testid="document-row"]')
    expect(row.find('[data-testid="document-view-button"]').exists()).toBe(false)
    expect(row.find('[data-testid="document-download-button"]').exists()).toBe(false)
  })

  // PO ruling 2026-10-22: only an association admin sees who recorded evidence.
  // The backend leaves the creator out for a participant member; the profile
  // names no one even when a row carries one.
  it('names no person on the Documents tab, neither the uploader nor the admin who added a document', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfile').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      identifiers: [
        {
          ...PARTICIPANT_PROFILE_FIXTURE.identifiers![0],
          evidence: [
            wire.evidence({
              id: 'by-participant',
              type: 'Mandate',
              validationStatus: 'Pending',
              source: 'ByParticipant',
              createdAt: '2026-10-13T12:05:00Z',
              createdBy: { id: '3f2b9c1e-7a4d-4e8b-9c0f-1d2e3f4a5b6c', name: 'Arda Yilmaz', resolution: 'Known' },
            }),
            wire.evidence({
              id: 'by-admin',
              type: 'Mandate',
              validationStatus: 'Approved',
              source: 'ByAdmin',
              createdAt: '2026-10-14T09:30:00Z',
              createdBy: { id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d', name: 'Jane Admin', resolution: 'Known' },
            }),
          ],
        },
      ],
      termsAndConditions: null,
    })

    const wrapper = await mountProfile(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-tab-documents"]').trigger('click')

    expect(wrapper.findAll('[data-testid="document-row"]')).toHaveLength(2)
    const text = wrapper.text()
    for (const shown of ['Arda Yilmaz', 'Jane Admin', '3f2b9c1e', '9a8b7c6d']) {
      expect(text).not.toContain(shown)
    }
  })

  it('View opens the document preview modal for the clicked row', async () => {
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })
    const wrapper = await mountProfile(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-tab-documents"]').trigger('click')

    await wrapper.find('[data-testid="document-view-button"]').trigger('click')
    await flushPromises()

    expect(document.querySelector('[data-testid="document-preview-modal"]')).not.toBeNull()
  })

  it('Download calls onboardingDataSource.downloadDocument for the clicked row, without opening the preview modal', async () => {
    vi.stubGlobal('URL', { ...URL, createObjectURL: vi.fn(() => 'blob:mock-doc'), revokeObjectURL: vi.fn() })
    const downloadSpy = vi
      .spyOn(onboardingDataSource, 'downloadDocument')
      .mockResolvedValue(new Blob(['pdf-bytes'], { type: 'application/pdf' }))
    const wrapper = await mountProfile(PARTICIPANT_ID)
    await wrapper.find('[data-testid="participant-tab-documents"]').trigger('click')

    await wrapper.find('[data-testid="document-download-button"]').trigger('click')
    await flushPromises()
    // documentAccess.ts's downloadBlobAs defers its revoke by a macrotask (Firefox/Safari safety);
    // let it fire here, while the stubbed URL above is still in scope, rather than after teardown.
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(downloadSpy).toHaveBeenCalledWith('00000000-0000-4000-8000-000000000101')
    expect(document.querySelector('[data-testid="document-preview-modal"]')).toBeNull()
  })

  it('shows the contacts empty-state message when no contact is recorded', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfile').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      contacts: [],
    })

    const wrapper = await mountProfile(PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="participant-tab-contacts"]').text()).toContain('Contact')
    expect(wrapper.find('[data-testid="participant-tab-contacts"]').text()).toBe('Contact')

    await wrapper.find('[data-testid="participant-tab-contacts"]').trigger('click')
    expect(wrapper.find('[data-testid="participant-panel-contacts"]').text()).toContain(
      'No contacts have been recorded yet',
    )
  })

  it('renders a not-found state for a participant id the caller does not hold', async () => {
    const wrapper = await mountProfile('00000000-0000-0000-0000-000000000000')

    expect(wrapper.find('[data-testid="participant-profile-not-found"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="participant-status-chip"]').exists()).toBe(false)
  })

  it('renders a not-found state rather than a blank page when no id is given', async () => {
    const wrapper = await mountProfile(undefined)

    expect(wrapper.find('[data-testid="participant-profile-not-found"]').exists()).toBe(true)
  })

  // COMP-952: Suspend/Reactivate moved to the admin-facing Participant detail
  // page's header action menu (see ParticipantDetailView.spec.ts). The
  // self-service profile page is not the place a participant suspends or
  // reactivates itself, so the control and its modals are gone from here —
  // for both statuses, not just the fixture's default Active.
  it('does not show the Suspend/Reactivate control on the self-service profile (moved to admin, COMP-952)', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="suspend-participant-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="reactivate-participant-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="suspend-participant-modal"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="reactivate-participant-modal"]').exists()).toBe(false)
  })

  it('does not show the Reactivate control for a Suspended participant either (moved to admin, COMP-952)', async () => {
    vi.spyOn(onboardingDataSource, 'getParticipantProfile').mockResolvedValue({
      ...PARTICIPANT_PROFILE_FIXTURE,
      status: 'Suspended',
    })

    const wrapper = await mountProfile(PARTICIPANT_ID)

    expect(wrapper.find('[data-testid="reactivate-participant-button"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="suspend-participant-button"]').exists()).toBe(false)
  })

  // 2026-09-21 drop: the screen is headed "Organisation" with a lead; the
  // organisation's own name moves out of the h1 into the summary strip.
  it('heads the screen with a plain "Organisation" h1 and its lead, and no org-name h1', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const headings = wrapper.findAll('h1')
    expect(headings).toHaveLength(1)
    expect(headings[0].text()).toBe('Organisation')
    expect(headings[0].classes()).toContain('text-page-title')
    expect(wrapper.get('[data-testid="participant-profile-lead"]').text()).toBe(
      'The information registered for your organisation.',
    )
    expect(headings.some((h) => h.text() === PARTICIPANT_PROFILE_FIXTURE.legalEntity!.primaryLegalName)).toBe(false)
    expect(wrapper.get('[data-testid="participant-profile-header"] h2').classes()).toContain('text-detail-title')
    expect(wrapper.get('[data-testid="participant-profile-header"]').text()).toContain(
      PARTICIPANT_PROFILE_FIXTURE.legalEntity!.primaryLegalName,
    )
  })

  it('orders the tabs Details, Documents, Identifiers, Contact with a count on Documents only and no READ-ONLY badge', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const tabs = wrapper.findAll('[role="tab"]')
    expect(tabs.map(tabLabel)).toEqual([
      'Details',
      'Documents',
      'Identifiers',
      'Contact',
    ])
    expect(tabs.map((tab) => tab.find('span').exists())).toEqual([false, true, false, false])
    expect(tabs[1].get('span').text()).toBe('2')
    expect(wrapper.text()).not.toMatch(/read-only/i)
  })

  it('shows the Details footer note under the carded groups', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const panel = wrapper.get('[data-testid="participant-panel-basics"]')
    expect(panel.get('[data-testid="participant-basics-footer-note"]').text()).toBe(
      'If you would like to change details that cannot be edited here, please contact the ASR team.',
    )
    for (const section of panel.findAll('[data-testid="participant-basics-section"]')) {
      expect(section.classes()).toEqual(expect.arrayContaining(['rounded-card', 'border', 'border-line']))
    }
  })

  // Regression guards for what the restructure must not drop: items 57-59 of the register.
  it('still shows the attention tile, an identifier validation chip with the T&C row, and a typed contact', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)
    expect(wrapper.find('[data-testid="participant-attention-tile"]').exists()).toBe(true)

    await wrapper.get('[data-testid="participant-tab-identifiers"]').trigger('click')
    const identifiers = wrapper.get('[data-testid="participant-panel-identifiers"]')
    expect(identifiers.get('[data-testid="participant-identifier-status"]').text()).toBe('Verified')
    expect(identifiers.text()).toContain('Terms & conditions')

    await wrapper.get('[data-testid="participant-tab-contacts"]').trigger('click')
    const contactType = PARTICIPANT_PROFILE_FIXTURE.contacts![0].contactType!
    expect(wrapper.get('[data-testid="participant-panel-contacts"]').text()).toContain(
      t(`participant.profile.contactType.${contactType}`),
    )
  })

  it('shows Service unavailable when the profile load fails, and Retry loads it again', async () => {
    const load = vi
      .spyOn(onboardingDataSource, 'getParticipantProfile')
      .mockRejectedValueOnce(new Error('raw backend text'))
    const wrapper = await mountProfile(PARTICIPANT_ID)

    expect(wrapper.text()).toContain('Service unavailable')
    expect(wrapper.text()).not.toContain('raw backend text')
    expect(load).toHaveBeenCalledTimes(1)

    await wrapper.get('[data-testid="service-unavailable-retry"]').trigger('click')
    await flushPromises()

    expect(load).toHaveBeenCalledTimes(2)
    expect(wrapper.find('[data-testid="service-unavailable"]').exists()).toBe(false)
  })

  describe('2026-09-21 drop at 1180px', () => {
    it('sets every tab in 14.5px and the active tab in bold', async () => {
      const wrapper = await mountProfile(PARTICIPANT_ID)

      const tabs = wrapper.findAll('[role="tab"]')
      for (const tab of tabs) expect(tab.classes()).toContain('text-[14.5px]')
      const active = tabs.filter((tab) => tab.attributes('aria-selected') === 'true')
      expect(active).toHaveLength(1)
      expect(active[0].classes()).toContain('font-bold')
    })

    it('heads each Details group in sentence case, 14px semibold, with no uppercase or tracking', async () => {
      const wrapper = await mountProfile(PARTICIPANT_ID)

      const headings = wrapper.findAll('[data-testid="participant-basics-section"] h3')
      expect(headings.length).toBeGreaterThan(0)
      for (const heading of headings) {
        const classes = heading.classes()
        expect(classes).toEqual(expect.arrayContaining(['text-[14px]', 'font-semibold', 'text-ink']))
        expect(classes).not.toContain('uppercase')
        expect(classes.some((c) => c.startsWith('tracking-'))).toBe(false)
      }
      expect(headings.map((h) => h.text())).toContain('General')
    })

    it('sets a Details row in the 190px grid with a muted 13px label, left-aligned value and no hairline', async () => {
      const wrapper = await mountProfile(PARTICIPANT_ID)

      const rows = wrapper.findAll('[data-testid="participant-basics-row"]')
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        const rowClasses = row.classes()
        const ddClasses = row.get('dd').classes()
        for (const gone of ['wide:flex', 'wide:justify-between', 'wide:text-right', 'border-b']) {
          expect(rowClasses).not.toContain(gone)
          expect(ddClasses).not.toContain(gone)
        }
        expect(rowClasses.some((c) => c.startsWith('wide:'))).toBe(false)
        expect(rowClasses).toContain('desktop:grid-cols-[190px_minmax(0,1fr)]')
        expect(row.get('dt').classes()).toEqual(expect.arrayContaining(['text-[13px]', 'text-ink-muted']))
      }
    })

    it('puts the identifier scheme name on the left and the monospace value last before the validation chip', async () => {
      const wrapper = await mountProfile(PARTICIPANT_ID)
      await wrapper.get('[data-testid="participant-tab-identifiers"]').trigger('click')

      const row = wrapper.get('[data-testid="participant-identifier-row"]')
      const scheme = row.get('[data-testid="participant-identifier-scheme"]')
      const value = row.get('[data-testid="participant-identifier-value"]')
      expect(scheme.classes()).toEqual(expect.arrayContaining(['text-[13.5px]', 'font-semibold']))
      expect(value.classes()).toContain('font-mono')
      expect(
        scheme.element.compareDocumentPosition(value.element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      const chip = row.get('[data-testid="participant-identifier-status"]')
      expect(
        value.element.compareDocumentPosition(chip.element) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
      expect(chip.text()).toBe('Verified')
    })

    it('reads a document second line as "{type} · shared {date}" with no Type: prefix', async () => {
      const wrapper = await mountProfile(PARTICIPANT_ID)
      await wrapper.get('[data-testid="participant-tab-documents"]').trigger('click')

      const text = wrapper.get('[data-testid="document-row"] [data-testid="document-meta"]').text()
      expect(text).not.toContain('Type')
      expect(text).toBe(
        `Uploaded document · shared ${formatDate(PARTICIPANT_PROFILE_FIXTURE.identifiers![1].evidence![1].createdAt!, 'en-GB')}`,
      )
    })

    it.each([
      ['nl-NL', 'gedeeld'],
      ['de-DE', 'geteilt am'],
    ])('reads the document second line in %s with %s', async (locale, word) => {
      i18n.global.locale.value = locale as 'nl-NL' | 'de-DE'
      const wrapper = await mountProfile(PARTICIPANT_ID)
      await wrapper.get('[data-testid="participant-tab-documents"]').trigger('click')

      expect(wrapper.get('[data-testid="document-row"] [data-testid="document-meta"]').text()).toContain(
        ` · ${word} `,
      )
    })
  })

  it('renders the not-found title with text-modal-title, not the arbitrary literal', async () => {
    const wrapper = await mountProfile('00000000-0000-0000-0000-000000000000')

    const title = wrapper.get('[data-testid="participant-profile-not-found"] h1')
    expect(title.classes()).toContain('text-modal-title')
    expect(title.classes()).not.toContain('text-[18px]')
  })
})

describe('ParticipantProfileView responsive layout', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    resetMockOnboardingData()
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('pads 20px on mobile, 28px from tablet, and keeps its desktop 40px by 32px at wide', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    expectLayoutTiers(wrapper.get('[data-testid="participant-profile"]').classes(), {
      mobile: ['px-5', 'py-5'],
      tablet: ['px-7', 'py-7'],
      wide: ['px-10', 'py-8'],
    })
  })

  it('stacks the header and its status card below wide, and sets them side by side at wide', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const header = wrapper.get('[data-testid="participant-profile-header"] > div')
    expectLayoutTiers(header.classes(), {
      mobile: ['flex', 'flex-col', 'gap-4'],
      wide: ['flex-row', 'items-start', 'justify-between', 'gap-6'],
    })
    const card = wrapper.get('[data-testid="participant-attention-tile"]')
    expectLayoutTiers(card.classes(), { mobile: ['w-full'], wide: ['w-[240px]', 'shrink-0'] })
  })

  it('stacks label over value on mobile and sets them in a 190px grid from tablet up, wide included', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const rows = wrapper.findAll('[data-testid="participant-basics-row"]')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expectLayoutTiers(row.classes(), {
        mobile: ['flex', 'flex-col', 'gap-1'],
        tablet: ['grid', 'grid-cols-[190px_minmax(0,1fr)]', 'gap-5', 'items-baseline'],
      })
    }
  })

  it('keeps the desktop class set of every moved container at wide', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    expectWideSet(wrapper.get('[data-testid="participant-profile"]').classes(), ['px-10', 'py-8'], {
      shadowed: ['px-5', 'py-5', 'px-7', 'py-7'],
    })
    expectWideSet(
      wrapper.get('[data-testid="participant-profile-header"] > div').classes(),
      ['flex', 'items-start', 'justify-between', 'gap-6'],
      { shadowed: ['flex-col', 'gap-4'], defaults: ['flex-row'] },
    )
    expectWideSet(
      wrapper.get('[data-testid="participant-attention-tile"]').classes(),
      ['w-[240px]', 'shrink-0', 'rounded-[12px]', 'px-[18px]', 'py-[15px]', 'bg-status-review-soft'],
      { shadowed: ['w-full'] },
    )
  })

  it('lets the tab bar scroll sideways below wide and leaves it unclipped at wide', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    const tablist = wrapper.get('[role="tablist"]').classes()
    expect(tablist).toContain('overflow-x-auto')
    expectWideSet(tablist, ['flex', 'border-b', 'border-line', 'px-5', 'overflow-visible'], {
      shadowed: ['overflow-x-auto'],
    })
  })

  it('names no stock responsive prefix', async () => {
    const wrapper = await mountProfile(PARTICIPANT_ID)

    expect(wrapper.html()).not.toMatch(STOCK_PREFIX)
  })
})
