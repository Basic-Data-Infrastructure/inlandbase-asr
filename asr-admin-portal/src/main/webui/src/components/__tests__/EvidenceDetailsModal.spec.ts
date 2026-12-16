import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {flushPromises, mount} from '@vue/test-utils'
import PrimeVue from 'primevue/config'

import EvidenceDetailsModal from '@/components/EvidenceDetailsModal.vue'
import {i18n} from '@/i18n'
import type {Evidence} from '@/data'
import * as wire from '@/data/mock/wire'

function modal() {
    return document.querySelector<HTMLElement>('[data-testid="evidence-details-modal"]')
}

function backdrop() {
    return document.querySelector<HTMLElement>('[data-testid="evidence-details-backdrop"]')
}

function closeButton() {
    return document.querySelector<HTMLElement>('[data-testid="evidence-details-close"]')
}

async function settle() {
    await flushPromises()
    await new Promise((resolve) => setTimeout(resolve, 50))
    await flushPromises()
}

function mountModal(evidence: Evidence) {
    const trigger = document.createElement('button')
    document.body.appendChild(trigger)
    trigger.focus()

    const wrapper = mount(EvidenceDetailsModal, {
        props: {evidence},
        attachTo: document.body,
        global: {plugins: [i18n, PrimeVue], stubs: {transition: false}},
    })
    return {wrapper, trigger}
}

describe('EvidenceDetailsModal', () => {
    beforeEach(() => {
        i18n.global.locale.value = 'en-GB'
    })

    afterEach(() => {
        vi.restoreAllMocks()
        document.body.innerHTML = ''
    })

    it('renders all electronic register extract fields in ordered key/value rows', async () => {
        const evidence: Evidence = wire.evidence({
            id: 'ev-1',
            type: 'RegisterExtract',
            source: 'Automatic',
            validationStatus: 'Approved',
            createdAt: '2026-10-01T10:00:00Z',
            details: {
                registrationNumber: '68750110',
                officialName: 'Test BV Donald',
                statutoryName: 'Test BV Donald Statutair',
                legalForm: 'Besloten Vennootschap',
                establishmentNumber: '000012345678',
                address: 'Abebe Bikilalaan 8, 2924VP Krimpen aan den IJssel',
                registrationStartDate: '2017-06-01',
                registrationEndDate: '2028-12-31',
                alternativeNames: 'Donald Duck\nDonald B.V.',
            },
        })

        mountModal(evidence)
        await settle()

        expect(modal()).not.toBeNull()
        expect(document.querySelector('[data-testid="evidence-details-type-badge"]')?.textContent?.trim()).toBe('EVIDENCE')
        expect(modal()!.textContent).toContain('Register extract')
        expect(document.querySelector('[data-testid="evidence-details-meta"]')?.textContent).toContain('Automatic')

        expect(document.querySelector('[data-testid="evidence-field-registrationNumber"]')?.textContent).toContain('68750110')
        expect(document.querySelector('[data-testid="evidence-field-officialName"]')?.textContent).toContain('Test BV Donald')
        expect(document.querySelector('[data-testid="evidence-field-statutoryName"]')?.textContent).toContain('Test BV Donald Statutair')
        expect(document.querySelector('[data-testid="evidence-field-legalForm"]')?.textContent).toContain('Besloten Vennootschap')
        // the CTN use case stores no RSIN, so no RSIN row is rendered.
        expect(document.querySelector('[data-testid="evidence-field-rsin"]')).toBeNull()
        expect(document.querySelector('[data-testid="evidence-field-establishmentNumber"]')?.textContent).toContain('000012345678')
        expect(document.querySelector('[data-testid="evidence-field-address"]')?.textContent).toContain('Abebe Bikilalaan 8')
        expect(document.querySelector('[data-testid="evidence-field-alternativeNames"]')?.textContent).toContain('Donald Duck')
        expect(document.querySelector('[data-testid="evidence-field-alternativeNames"]')?.textContent).toContain('Donald B.V.')
    })

    it('renders a KBO register extract with name, legal form, address and start date', async () => {
        mountModal({
            id: 'ev-kbo',
            type: 'RegisterExtract',
            source: 'Automatic',
            validationStatus: 'Pending',
            createdAt: '2026-11-23T10:00:00Z',
            details: {
                registrationNumber: '0439291125',
                officialName: 'Contargo Road Logistics Belgium',
                legalForm: 'Besloten Vennootschap',
                address: 'Noorderlaan 139, 2030 Antwerpen',
                registrationStartDate: '1989-12-14',
                alternativeNames: 'Contargo Road Logistics',
            },
        })
        await settle()

        const field = (name: string) => document.querySelector(`[data-testid="evidence-field-${name}"]`)?.textContent
        expect(field('officialName')).toContain('Contargo Road Logistics Belgium')
        expect(field('legalForm')).toContain('Besloten Vennootschap')
        expect(field('address')).toContain('Noorderlaan 139, 2030 Antwerpen')
        // The modal renders dates in the locale's format, so the ISO string is not what the admin sees.
        expect(field('registrationStartDate')).toMatch(/14.+1989/)
        expect(field('alternativeNames')).toContain('Contargo Road Logistics')
    })

    it('renders alternativeNames as list elements when separated by newlines', async () => {
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-2',
            type: 'RegisterExtract',
            details: {
                officialName: 'Belgian Enterprise',
                alternativeNames: 'First Name\nSecond Name',
            },
        })

        mountModal(evidence)
        await settle()

        const altField = document.querySelector('[data-testid="evidence-field-alternativeNames"]')
        expect(altField).not.toBeNull()
        const listItems = altField!.querySelectorAll('li')
        expect(listItems.length).toBe(2)
        expect(listItems[0].textContent).toBe('First Name')
        expect(listItems[1].textContent).toBe('Second Name')
    })

    it('renders empty message when details object has no non-empty values', async () => {
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-3',
            type: 'RegisterExtract',
            details: {},
        })

        mountModal(evidence)
        await settle()

        expect(document.querySelector('[data-testid="evidence-details-empty"]')).not.toBeNull()
    })

    it('emits close and restores focus on close button click', async () => {
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-4',
            type: 'RegisterExtract',
            details: {officialName: 'Test'},
        })

        const {wrapper, trigger} = mountModal(evidence)
        await settle()

        const btn = closeButton()
        expect(btn).not.toBeNull()
        btn!.click()
        await settle()

        expect(wrapper.emitted('close')).toBeTruthy()
        wrapper.unmount()
        expect(document.activeElement).toBe(trigger)
    })

    it('closes on backdrop click', async () => {
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-6',
            type: 'RegisterExtract',
            details: {officialName: 'Test'},
        })

        const {wrapper} = mountModal(evidence)
        await settle()

        const mask = backdrop()
        expect(mask).not.toBeNull()
        mask!.dispatchEvent(new MouseEvent('mousedown', {bubbles: true}))
        mask!.dispatchEvent(new MouseEvent('mouseup', {bubbles: true}))
        await flushPromises()

        expect(wrapper.emitted('close')).toBeTruthy()
    })

    it('supports Dutch locale translations', async () => {
        i18n.global.locale.value = 'nl-NL'

        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-5',
            type: 'RegisterExtract',
            details: {
                officialName: 'Test Bedrijf',
                registrationNumber: '12345678',
                registrationEndDate: '2030-01-01',
            },
        })

        mountModal(evidence)
        await settle()

        expect(document.querySelector('[data-testid="evidence-details-type-badge"]')?.textContent?.trim()).toBe('BEWIJS')
        expect(modal()!.textContent).toContain('Registeruittreksel')
        expect(document.querySelector('[data-testid="evidence-field-officialName"]')?.textContent).toContain('Officiële naam')
        expect(document.querySelector('[data-testid="evidence-field-registrationNumber"]')?.textContent).toContain('Registratienummer')
        expect(document.querySelector('[data-testid="evidence-field-registrationEndDate"]')?.textContent).toContain('Datum einde')
    })

    it('renders Dutch labels for eHerkenning and admin-judgement fields', async () => {
        i18n.global.locale.value = 'nl-NL'

        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-nl-fields',
            type: 'EHerkenning',
            details: {
                assuranceLevel: 'substantial',
                represents: 'Test BV',
                claims: 'x',
                judgedBy: 'Jan',
                judgedAt: '2026-10-01',
                rationale: 'Gecontroleerd',
            },
        })

        mountModal(evidence)
        await settle()

        const label = (field: string) => document.querySelector(`[data-testid="evidence-field-${field}"]`)?.textContent
        expect(label('assuranceLevel')).toContain('Betrouwbaarheidsniveau')
        expect(label('represents')).toContain('Vertegenwoordigt')
        expect(label('judgedBy')).toContain('Beoordeeld door')
        expect(label('judgedAt')).toContain('Beoordeeld op')
        expect(label('rationale')).toContain('Motivering')
    })

    it.each([
        ['en-GB', 'FormerUser', 'former user (usr-12345)'],
        ['en-GB', 'Unavailable', 'name currently unavailable (usr-12345)'],
        ['nl-NL', 'FormerUser', 'voormalige gebruiker (usr-12345)'],
    ] as const)('names an unresolved signer in %s as %s, showing their id once', async (locale, resolution, expected) => {
        i18n.global.locale.value = locale
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'ByParticipant',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-signer',
            type: 'TermsAndConditionsSignature',
            details: {
                version: '1.0.0',
                signerUserId: 'usr-12345',
                signedBy: {id: 'usr-12345', name: null, resolution},
            },
        })

        mountModal(evidence)
        await settle()

        expect(document.querySelector('[data-testid="evidence-field-signedBy"]')?.textContent).toContain(expected)
        // The signer's id is already in the "Accepted by" line; a "Signer ID" row would repeat it.
        expect(document.querySelector('[data-testid="evidence-field-signerUserId"]')).toBeNull()
    })

    it('keeps the signer id when the signer cannot be named, so a signer is never lost entirely', async () => {
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'ByParticipant',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-signer-unknown',
            type: 'TermsAndConditionsSignature',
            details: {
                version: '1.0.0',
                signerUserId: 'usr-12345',
                // A resolution this portal does not know yet: the actor row is left out.
                signedBy: {id: 'usr-12345', name: null, resolution: 'SomethingNew'},
            },
        })

        mountModal(evidence)
        await settle()

        expect(document.querySelector('[data-testid="evidence-field-signedBy"]')).toBeNull()
        expect(document.querySelector('[data-testid="evidence-field-signerUserId"]')?.textContent).toContain('usr-12345')
    })

    it('recognises any actor-shaped details field, with no list of actor keys', async () => {
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-reviewer',
            type: 'EHerkenning',
            details: {reviewedBy: {id: 'usr-999', name: null, resolution: 'FormerUser'}},
        })

        mountModal(evidence)
        await settle()

        expect(document.querySelector('[data-testid="evidence-field-reviewedBy"]')?.textContent).toContain(
            'former user (usr-999)',
        )
    })

    it('heads the fields with the translated reason code, even without details', async () => {
        const evidence: Evidence = wire.evidence({
            validationStatus: 'Approved',
            source: 'Automatic',
            createdAt: '2026-07-01T09:00:00Z',
            id: 'ev-7',
            type: 'RegisterExtract',
            reason: 'Not found in the register',
            reasonCode: 'NotFoundInRegister',
        })
        i18n.global.locale.value = 'nl-NL'

        mountModal(evidence)
        await settle()

        const reasonField = document.querySelector('[data-testid="evidence-field-reason"]')
        expect(reasonField?.textContent).toContain('Reden')
        expect(reasonField?.textContent).toContain('Niet gevonden in het register')
    })

    it('shows the free-text reason verbatim when the code is unknown to the portal', async () => {
        mountModal(wire.evidence({ validationStatus: 'Approved', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-8', type: 'RegisterExtract', reason: 'Struck off', reasonCode: 'SomeFutureCode'}))
        await settle()

        expect(document.querySelector('[data-testid="evidence-field-reason"]')?.textContent).toContain('Struck off')
    })

    it('shows an admin judgement rationale once, not again as a reason row', async () => {
        const rationale = 'Confirmed by phone with the chamber.'
        mountModal(wire.evidence({ validationStatus: 'Approved', source: 'ByAdmin', createdAt: '2026-07-01T09:00:00Z', id: 'ev-10', type: 'AdminJudgement', reason: rationale, details: {rationale}}))
        await settle()

        expect(document.querySelector('[data-testid="evidence-field-reason"]')).toBeNull()
        expect(document.querySelector('[data-testid="evidence-field-rationale"]')?.textContent).toContain(rationale)
    })

    it('never translates a register value that happens to be a message key', async () => {
        mountModal(wire.evidence({ validationStatus: 'Approved', source: 'Automatic', createdAt: '2026-07-01T09:00:00Z', id: 'ev-9', type: 'RegisterExtract', details: {officialName: 'evidence.type.KvkCheck'}}))
        await settle()

        expect(document.querySelector('[data-testid="evidence-field-officialName"]')?.textContent).toContain(
            'evidence.type.KvkCheck',
        )
    })

    describe('the meta line names the uploader and the upload time', () => {
        // 12:05 UTC stays on 13 Oct in every timezone a test host runs in; only the clock
        // time follows the host's zone, so it is read back through the locale's own clock.
        const UPLOADED_AT = '2026-10-13T12:05:00Z'
        const ARDA_ID = '3f2b9c1e-7a4d-4e8b-9c0f-1d2e3f4a5b6c'
        const clock = (locale: string) =>
            new Intl.DateTimeFormat(locale, {hour: '2-digit', minute: '2-digit', hour12: false, timeZoneName: 'short'}).format(
                new Date(UPLOADED_AT),
            )
        const meta = () =>
            document.querySelector('[data-testid="evidence-details-meta"]')?.textContent?.replace(/\s+/g, ' ').trim()
        const upload: Evidence = wire.evidence({
            id: 'ev-11',
            type: 'Mandate',
            source: 'ByParticipant',
            validationStatus: 'Pending',
            createdAt: UPLOADED_AT,
            createdBy: {id: ARDA_ID, name: 'Arda Yilmaz', resolution: 'Known'},
            details: {fileName: 'mandate.pdf', documentId: 'doc-11'},
        })

        it('reads "Uploaded by <name> · <date>, <time>" in en-GB', async () => {
            mountModal(upload)
            await settle()

            expect(meta()).toBe(`Uploaded by Arda Yilmaz · 13 Oct 2026, ${clock('en-GB')}`)
        })

        it('is translated in nl-NL and de-DE', async () => {
            i18n.global.locale.value = 'nl-NL'
            mountModal(upload)
            await settle()
            expect(meta()).toBe(`Geüpload door Arda Yilmaz · 13 okt 2026, ${clock('nl-NL')}`)

            document.body.innerHTML = ''
            i18n.global.locale.value = 'de-DE'
            mountModal(upload)
            await settle()
            expect(meta()).toBe(`Hochgeladen von Arda Yilmaz · 13. Okt. 2026, ${clock('de-DE')}`)
        })

        it('keeps the source text, and names nobody, when no uploader is known', async () => {
            mountModal({...upload, id: 'ev-12', source: 'Automatic', createdBy: null})
            await settle()

            expect(meta()).toBe(`Automatic · 13 Oct 2026, ${clock('en-GB')}`)
        })

        it('keeps the source text on an applicant upload whose uploader is unknown, as the dev seed has', async () => {
            mountModal({...upload, id: 'ev-14', createdBy: null})
            await settle()

            expect(meta()).toBe(`Provided by participant · 13 Oct 2026, ${clock('en-GB')}`)
        })

        describe('names a former user by id when the backend no longer knows the uploader', () => {
            const FORMER: Evidence = {...upload, id: 'ev-15', createdBy: {id: ARDA_ID, name: null, resolution: 'FormerUser'}}

            it('in en-GB', async () => {
                mountModal(FORMER)
                await settle()

                expect(meta()).toBe(
                    `Uploaded by former user (3f2b9c1e-7a4d-4e8b-9c0f-1d2e3f4a5b6c) · 13 Oct 2026, ${clock('en-GB')}`,
                )
            })

            it('in nl-NL and de-DE', async () => {
                i18n.global.locale.value = 'nl-NL'
                mountModal(FORMER)
                await settle()
                expect(meta()).toBe(
                    `Geüpload door voormalige gebruiker (3f2b9c1e-7a4d-4e8b-9c0f-1d2e3f4a5b6c) · 13 okt 2026, ${clock('nl-NL')}`,
                )

                document.body.innerHTML = ''
                i18n.global.locale.value = 'de-DE'
                mountModal(FORMER)
                await settle()
                expect(meta()).toBe(
                    `Hochgeladen von ehemaligem Benutzer (3f2b9c1e-7a4d-4e8b-9c0f-1d2e3f4a5b6c) · 13. Okt. 2026, ${clock('de-DE')}`,
                )
            })
        })

        // A Keycloak outage says nothing about whether the uploader still exists, so a
        // living user is not called a former one while the name cannot be looked up.
        describe('says the name is unavailable, with the id, while the identity provider does not answer', () => {
            const UNAVAILABLE: Evidence = {...upload, id: 'ev-16', createdBy: {id: ARDA_ID, name: null, resolution: 'Unavailable'}}

            it('in en-GB', async () => {
                mountModal(UNAVAILABLE)
                await settle()

                expect(meta()).toBe(`Uploaded by: name currently unavailable (${ARDA_ID}) · 13 Oct 2026, ${clock('en-GB')}`)
            })

            it('in nl-NL and de-DE', async () => {
                i18n.global.locale.value = 'nl-NL'
                mountModal(UNAVAILABLE)
                await settle()
                expect(meta()).toBe(
                    `Geüpload door: naam momenteel niet beschikbaar (${ARDA_ID}) · 13 okt 2026, ${clock('nl-NL')}`,
                )

                document.body.innerHTML = ''
                i18n.global.locale.value = 'de-DE'
                mountModal(UNAVAILABLE)
                await settle()
                expect(meta()).toBe(
                    `Hochgeladen von: Name derzeit nicht verfügbar (${ARDA_ID}) · 13. Okt. 2026, ${clock('de-DE')}`,
                )
            })
        })

        describe('names the signer of a T&C signature as the one who accepted it, not uploaded it', () => {
            const SIGNATURE: Evidence = {...upload, id: 'ev-13', type: 'TermsAndConditionsSignature', details: {}}
            const FORMER_ID = '3f2b9c1e-7a4d-4e8b-9c0f-1d2e3f4a5b6c'

            it('in en-GB', async () => {
                mountModal(SIGNATURE)
                await settle()

                expect(meta()).toBe(`Accepted by Arda Yilmaz · 13 Oct 2026, ${clock('en-GB')}`)
            })

            it('in nl-NL and de-DE', async () => {
                i18n.global.locale.value = 'nl-NL'
                mountModal(SIGNATURE)
                await settle()
                expect(meta()).toBe(`Geaccepteerd door Arda Yilmaz · 13 okt 2026, ${clock('nl-NL')}`)

                document.body.innerHTML = ''
                i18n.global.locale.value = 'de-DE'
                mountModal(SIGNATURE)
                await settle()
                expect(meta()).toBe(`Akzeptiert von Arda Yilmaz · 13. Okt. 2026, ${clock('de-DE')}`)
            })

            it('as a former user by id when the backend no longer knows the signer', async () => {
                mountModal({...SIGNATURE, createdBy: {id: FORMER_ID, name: null, resolution: 'FormerUser'}})
                await settle()

                expect(meta()).toBe(`Accepted by former user (${FORMER_ID}) · 13 Oct 2026, ${clock('en-GB')}`)
            })

            it('with the name unavailable, by id, while the identity provider does not answer', async () => {
                mountModal({...SIGNATURE, createdBy: {id: FORMER_ID, name: null, resolution: 'Unavailable'}})
                await settle()

                expect(meta()).toBe(
                    `Accepted by: name currently unavailable (${FORMER_ID}) · 13 Oct 2026, ${clock('en-GB')}`,
                )
            })
        })

        // Only an admin is told which admin recorded evidence; every other reader's view
        // arrives without createdBy and reads the source instead.
        describe('names the admin who added register-recorded evidence', () => {
            const RECORDED: Evidence = {
                ...upload,
                id: 'ev-17',
                type: 'AdminJudgement',
                source: 'ByAdmin',
                createdBy: {id: ARDA_ID, name: 'Jane Admin', resolution: 'Known'},
                details: {},
            }

            it('in en-GB, nl-NL and de-DE', async () => {
                mountModal(RECORDED)
                await settle()
                expect(meta()).toBe(`Added by Jane Admin · 13 Oct 2026, ${clock('en-GB')}`)

                document.body.innerHTML = ''
                i18n.global.locale.value = 'nl-NL'
                mountModal(RECORDED)
                await settle()
                expect(meta()).toBe(`Toegevoegd door Jane Admin · 13 okt 2026, ${clock('nl-NL')}`)

                document.body.innerHTML = ''
                i18n.global.locale.value = 'de-DE'
                mountModal(RECORDED)
                await settle()
                expect(meta()).toBe(`Hinzugefügt von Jane Admin · 13. Okt. 2026, ${clock('de-DE')}`)
            })

            it('as a former user by id when the backend no longer knows the admin', async () => {
                mountModal({...RECORDED, createdBy: {id: ARDA_ID, name: null, resolution: 'FormerUser'}})
                await settle()

                expect(meta()).toBe(`Added by former user (${ARDA_ID}) · 13 Oct 2026, ${clock('en-GB')}`)
            })

            it('says only that an admin added it when the view names no one, as a non-admin reader\'s does', async () => {
                mountModal({...RECORDED, createdBy: null})
                await settle()

                expect(meta()).toBe(`Added by admin · 13 Oct 2026, ${clock('en-GB')}`)
            })
        })
    })
})
