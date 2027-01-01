import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

import NotesTab from '@basic-data-infrastructure/admin-portal/views/admin/NotesTab.vue'
import { i18n } from '@/i18n'
import { ApiError, UpstreamTimeoutError, onboardingDataSource, type OnboardingNote } from '@/data'
import { resetMockOnboardingData } from '@/data/mock'
import { formatDate } from '@/lib/format'

const UNREACHABLE_DETAIL = 'The backend is unreachable'
const TIMEOUT_DETAIL = 'The backend did not answer in time'
const UNREACHABLE_NL = 'De server is op dit moment niet bereikbaar. Probeer het later opnieuw.'
const TIMEOUT_EN =
  'The server did not answer in time. Your action may still have been processed; check before you try again.'

const REQUEST_ID = '22222222-2222-2222-2222-222222222222'

let pinia: Pinia

async function mountNotes() {
  const wrapper = mount(NotesTab, {
    props: { requestId: REQUEST_ID },
    global: { plugins: [pinia, i18n] },
  })
  await flushPromises()
  return wrapper
}

describe('NotesTab', () => {
  beforeEach(() => {
    resetMockOnboardingData()
    pinia = createPinia()
    setActivePinia(pinia)
    i18n.global.locale.value = 'en-GB'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    i18n.global.locale.value = 'en-GB'
  })

  it('says why the notes could not be read when the list is refused, instead of letting the failure escape', async () => {
    const escaped: unknown[] = []
    const onUnhandled = (reason: unknown) => escaped.push(reason)
    process.on('unhandledRejection', onUnhandled)
    try {
      vi.spyOn(onboardingDataSource, 'listNotes').mockRejectedValueOnce(
        new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
      )
      i18n.global.locale.value = 'nl-NL'
      const wrapper = await mountNotes()
      await new Promise((resolve) => setTimeout(resolve, 0))

      const shown = wrapper.get('[data-testid="note-error"]').text()
      expect(shown).toBe(UNREACHABLE_NL)
      expect(shown).not.toContain(UNREACHABLE_DETAIL)
      // Nothing was read, so the list does not claim there are no notes.
      expect(wrapper.find('[data-testid="notes-empty"]').exists()).toBe(false)
      expect(escaped).toEqual([])
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })

  it('reads the notes again on the next reload after a refused list, and drops the error', async () => {
    await onboardingDataSource.addNote(REQUEST_ID, 'A note.')
    vi.spyOn(onboardingDataSource, 'listNotes').mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    const wrapper = await mountNotes()
    expect(wrapper.get('[data-testid="note-error"]').text()).toBe(TIMEOUT_EN)

    await wrapper.setProps({ version: 1 })
    await flushPromises()

    expect(wrapper.find('[data-testid="note-error"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="note-row"]')).toHaveLength(1)
  })

  it('never claims there are no notes, nor shows the old list as current, when a reload after a good read is refused', async () => {
    const empty = await mountNotes()
    expect(empty.find('[data-testid="notes-empty"]').exists()).toBe(true)
    vi.spyOn(onboardingDataSource, 'listNotes').mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    await empty.setProps({ version: 1 })
    await flushPromises()

    expect(empty.get('[data-testid="note-error"]').text()).toBe(TIMEOUT_EN)
    expect(empty.find('[data-testid="notes-empty"]').exists()).toBe(false)

    vi.restoreAllMocks()
    await onboardingDataSource.addNote(REQUEST_ID, 'A note.')
    const listed = await mountNotes()
    expect(listed.findAll('[data-testid="note-row"]')).toHaveLength(1)
    vi.spyOn(onboardingDataSource, 'listNotes').mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    await listed.setProps({ version: 1 })
    await flushPromises()

    expect(listed.get('[data-testid="note-error"]').text()).toBe(TIMEOUT_EN)
    expect(listed.findAll('[data-testid="note-row"]')).toHaveLength(0)
  })

  it('hides the required marker while a refused read is said, as it does for a refused add', async () => {
    vi.spyOn(onboardingDataSource, 'listNotes').mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    const wrapper = await mountNotes()

    expect(wrapper.find('[data-testid="note-error"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="required-note-text"]').exists()).toBe(false)
    expect(wrapper.get('[data-testid="note-text"]').attributes('aria-describedby')).toBeUndefined()
  })

  it("says a refused read in a document's own notes too", async () => {
    vi.spyOn(onboardingDataSource, 'listNotes').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    i18n.global.locale.value = 'nl-NL'
    const wrapper = mount(NotesTab, {
      props: { requestId: REQUEST_ID, documentId: 'eeee2222-0000-0000-0000-000000000002', dense: true },
      global: { plugins: [pinia, i18n] },
    })
    await flushPromises()

    expect(wrapper.get('[data-testid="note-error"]').text()).toBe(UNREACHABLE_NL)
    expect(wrapper.findAll('[data-testid="note-row"]')).toHaveLength(0)
  })

  it('shows a rejected add from an unreachable backend in Dutch, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'addNote').mockRejectedValueOnce(
      new ApiError(502, UNREACHABLE_DETAIL, 'upstream-unreachable'),
    )
    i18n.global.locale.value = 'nl-NL'
    const wrapper = await mountNotes()

    await wrapper.find('[data-testid="note-text"]').setValue('A note.')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const shown = wrapper.get('[data-testid="note-error"]').text()
    expect(shown).toBe(UNREACHABLE_NL)
    expect(shown).not.toContain(UNREACHABLE_DETAIL)
  })

  it('shows a rejected add from a timed-out backend in English, not the backend\'s detail', async () => {
    vi.spyOn(onboardingDataSource, 'addNote').mockRejectedValueOnce(new UpstreamTimeoutError(TIMEOUT_DETAIL))
    const wrapper = await mountNotes()

    await wrapper.find('[data-testid="note-text"]').setValue('A note.')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    const shown = wrapper.get('[data-testid="note-error"]').text()
    expect(shown).toBe(TIMEOUT_EN)
    expect(shown).not.toContain(TIMEOUT_DETAIL)
  })

  it('renders the empty state when the request has no notes', async () => {
    const wrapper = await mountNotes()

    expect(wrapper.find('[data-testid="notes-empty"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-testid="note-row"]')).toHaveLength(0)
  })

  it('lists notes newest-first with their text and timestamp', async () => {
    await onboardingDataSource.addNote(REQUEST_ID, 'First note.')
    await onboardingDataSource.addNote(REQUEST_ID, 'Second note.')

    const wrapper = await mountNotes()

    const rows = wrapper.findAll('[data-testid="note-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0].text()).toContain('Second note.')
    expect(rows[1].text()).toContain('First note.')
    expect(wrapper.find('[data-testid="notes-empty"]').exists()).toBe(false)
  })

  it('shows "Name · date" for a named author and the date alone otherwise, never an id or a time', async () => {
    const SUB = '11111111-1111-1111-1111-111111111111'
    const NAMED_AT = '2026-08-27T10:05:00Z'
    const UNNAMED_AT = '2026-08-26T14:30:00Z'
    vi.spyOn(onboardingDataSource, 'listNotes').mockResolvedValueOnce([
      {
        id: 'n1',
        authorSub: SUB,
        authorName: 'Nina Named',
        authorResolution: 'Known',
        text: 'Named.',
        createdAt: NAMED_AT,
      },
      { id: 'n2', authorSub: SUB, authorName: null, authorResolution: 'Known', text: 'Unnamed.', createdAt: UNNAMED_AT },
    ])
    const wrapper = await mountNotes()

    const metas = wrapper.findAll('[data-testid="note-meta"]').map((m) => m.text())
    expect(metas).toEqual([`Nina Named · ${formatDate(NAMED_AT, 'en-GB')}`, formatDate(UNNAMED_AT, 'en-GB')])
    // On the meta line only: a note's own text may well mention a time. Either separator a locale may use.
    for (const meta of metas) {
      expect(meta).not.toMatch(/\d{1,2}[:.]\d{2}(?!\d)/)
    }
    expect(wrapper.text()).not.toContain(SUB)
  })

  it.each([
    ['en-GB', 'FormerUser', 'former user (11111111-1111-1111-1111-111111111111)'],
    ['en-GB', 'Unavailable', 'name currently unavailable (11111111-1111-1111-1111-111111111111)'],
    ['nl-NL', 'FormerUser', 'voormalige gebruiker (11111111-1111-1111-1111-111111111111)'],
  ] as const)('shows an author who did not resolve as "%s %s · date"', async (locale, resolution, wording) => {
    const SUB = '11111111-1111-1111-1111-111111111111'
    const AT = '2026-08-26T14:30:00Z'
    i18n.global.locale.value = locale
    vi.spyOn(onboardingDataSource, 'listNotes').mockResolvedValueOnce([
      { id: 'n1', authorSub: SUB, authorName: null, authorResolution: resolution, text: 'Unnamed.', createdAt: AT },
    ])
    const wrapper = await mountNotes()

    expect(wrapper.get('[data-testid="note-meta"]').text()).toBe(`${wording} · ${formatDate(AT, locale)}`)
  })

  it('submitting the add form calls addNote once with the typed text, and the note appears without a reload', async () => {
    const addSpy = vi.spyOn(onboardingDataSource, 'addNote')
    const wrapper = await mountNotes()

    await wrapper.find('[data-testid="note-text"]').setValue('A brand new note.')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(addSpy).toHaveBeenCalledExactlyOnceWith(REQUEST_ID, 'A brand new note.')
    expect(wrapper.find('[data-testid="note-row"]').text()).toContain('A brand new note.')
    // The textarea clears after a successful add, ready for the next note.
    expect((wrapper.find('[data-testid="note-text"]').element as HTMLTextAreaElement).value).toBe('')
  })

  it('note-submit carries no disabled attribute when the textarea is empty or whitespace-only', async () => {
    // COMP-793: an empty input no longer hides the control — the press is a
    // silent no-op instead, so the button stays reachable and explainable.
    const wrapper = await mountNotes()

    expect(wrapper.find('[data-testid="note-submit"]').attributes('disabled')).toBeUndefined()

    await wrapper.find('[data-testid="note-text"]').setValue('   ')
    expect(wrapper.find('[data-testid="note-submit"]').attributes('disabled')).toBeUndefined()

    await wrapper.find('[data-testid="note-text"]').setValue('Not blank.')
    expect(wrapper.find('[data-testid="note-submit"]').attributes('disabled')).toBeUndefined()
  })

  it('pressing add with an empty or whitespace-only note issues no call, no message and no row', async () => {
    const addSpy = vi.spyOn(onboardingDataSource, 'addNote')
    const wrapper = await mountNotes()

    await wrapper.find('[data-testid="note-submit"]').trigger('submit')
    await flushPromises()

    await wrapper.find('[data-testid="note-text"]').setValue('   ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(addSpy).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="note-error"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid="note-row"]')).toHaveLength(0)
  })

  it('still blocks a second press while the first add is in flight', async () => {
    let release: (note: OnboardingNote) => void = () => {}
    const addSpy = vi
      .spyOn(onboardingDataSource, 'addNote')
      .mockReturnValue(new Promise<OnboardingNote>((resolve) => (release = resolve)))
    const wrapper = await mountNotes()

    await wrapper.find('[data-testid="note-text"]').setValue('A note.')
    await wrapper.find('form').trigger('submit')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(addSpy).toHaveBeenCalledTimes(1)
    release({
      id: 'note-1',
      authorSub: '00000000-0000-4000-8000-000000000002',
      authorName: 'Admin User',
      authorResolution: 'Known',
      text: 'A note.',
      createdAt: '2026-08-27T10:00:00Z',
    })
    await flushPromises()
  })

  it('marks the empty textarea as required, and drops the marker once text is typed', async () => {
    const wrapper = await mountNotes()

    expect(wrapper.find('[data-testid="required-note-text"]').exists()).toBe(true)

    await wrapper.find('[data-testid="note-text"]').setValue('A note.')
    expect(wrapper.find('[data-testid="required-note-text"]').exists()).toBe(false)
  })

  // COMP-826 — the textarea was named only by its placeholder, and its
  // required-ness and the reason for the inert press were visual only.
  it('names the textarea with a real label element rather than the placeholder alone', async () => {
    const wrapper = await mountNotes()

    const textarea = wrapper.find('[data-testid="note-text"]')
    const id = textarea.attributes('id')
    expect(id).toBeTruthy()

    const label = wrapper.find(`label[for="${id}"]`)
    expect(label.exists()).toBe(true)
    expect(label.text().trim()).not.toBe('')
  })

  it('exposes the required-ness of the empty textarea and describes it by the marker', async () => {
    const wrapper = await mountNotes()

    const textarea = () => wrapper.find('[data-testid="note-text"]')
    expect(textarea().attributes('aria-required')).toBe('true')
    // A native `required` would raise the browser bubble COMP-793 rejected.
    expect(textarea().attributes('required')).toBeUndefined()

    const describedBy = textarea().attributes('aria-describedby')
    expect(describedBy).toBe('required-note-text')
    expect(wrapper.find(`#${describedBy}`).exists()).toBe(true)

    await textarea().setValue('A note.')
    expect(textarea().attributes('aria-describedby')).toBeUndefined()
  })

  it('drives the marker and the submit no-op from the same blank predicate, whitespace included', async () => {
    const addSpy = vi.spyOn(onboardingDataSource, 'addNote')
    const wrapper = await mountNotes()

    await wrapper.find('[data-testid="note-text"]').setValue('   ')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(wrapper.find('[data-testid="required-note-text"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="note-text"]').attributes('aria-describedby')).toBe(
      'required-note-text',
    )
    expect(addSpy).not.toHaveBeenCalled()
  })

  it('never calls verifyIdentifier/rejectIdentifier/approve/reject/sendBack — a note is orthogonal to every decision', async () => {
    const approveSpy = vi.spyOn(onboardingDataSource, 'approve')
    const rejectSpy = vi.spyOn(onboardingDataSource, 'reject')
    const sendBackSpy = vi.spyOn(onboardingDataSource, 'sendBack')
    const wrapper = await mountNotes()

    await wrapper.find('[data-testid="note-text"]').setValue('Just a note.')
    await wrapper.find('form').trigger('submit')
    await flushPromises()

    expect(approveSpy).not.toHaveBeenCalled()
    expect(rejectSpy).not.toHaveBeenCalled()
    expect(sendBackSpy).not.toHaveBeenCalled()
  })

  it('keeps the notes of two documents of one type apart, and names a note\'s document in the request list', async () => {
    const firstMandate = 'eeee1111-0000-0000-0000-00000000000a'
    const secondMandate = 'eeee1111-0000-0000-0000-00000000000b'
    const onFirst = mount(NotesTab, {
      props: { requestId: REQUEST_ID, documentId: firstMandate },
      global: { plugins: [pinia, i18n] },
    })
    await flushPromises()
    await onFirst.find('[data-testid="note-text"]').setValue('Signature matches.')
    await onFirst.find('form').trigger('submit')
    await flushPromises()

    const onSecond = mount(NotesTab, {
      props: { requestId: REQUEST_ID, documentId: secondMandate },
      global: { plugins: [pinia, i18n] },
    })
    await flushPromises()
    expect(onSecond.text()).not.toContain('Signature matches.')

    const onRequest = mount(NotesTab, {
      props: {
        requestId: REQUEST_ID,
        documentLabel: (id: string) => (id === firstMandate ? 'Mandate' : undefined),
      },
      global: { plugins: [pinia, i18n] },
    })
    await flushPromises()
    const row = onRequest.findAll('[data-testid="note-row"]').find((note) => note.text().includes('Signature matches.'))!
    expect(row.get('[data-testid="note-document-tag"]').text()).toBe('Mandate')
    expect(row.text()).not.toContain(firstMandate)
  })
})
