<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { storeToRefs } from 'pinia'

import EmptyState from '@/components/EmptyState.vue'
import ServiceUnavailable from '@/components/ServiceUnavailable.vue'
import StatusChip from '@/components/StatusChip.vue'
import { ANOTHER_REGISTRATION_QUERY } from '@basic-data-infrastructure/participant-portal/publicIntake'
import { useMyRequestsStore } from '@/stores/myRequests'
import { formatDate, shortRef } from '@/lib/format'
import { openWizard } from '@/lib/openWizard'
import { revokedSignatoriesOf, signatoryInvitationOf } from '@/lib/signatoryInvitation'
import type { OnboardingRequest } from '@/data'

/**
 * The applicant's own applications (D2, COMP-258).
 * Owner-scoped: the lists come from the seam reads, never the admin queue.
 * Authenticated-only via the applicant guard; the backend's
 * @RolesAllowed(requestor) + owner-scope is the real authority, so a stray
 * non-applicant simply sees the empty state.
 */
const { t, locale } = useI18n()
const store = useMyRequestsStore()
const router = useRouter()
/**
 * MOCK DESIGN: the invited signatory sees the request in this same list, marked as theirs to sign. The viewer's role on
 * each request is a backend ask; the mock carries it in the query, as the wizard does.
 */
const asSignatory = useRoute().query.as === 'signatory'
const viewerQuery: Record<string, string> = asSignatory ? { as: 'signatory' } : {}

/** The requestor invited the signatory on this unfinished request: it now waits for them, not for the requestor. */
function waitsForSignatory(request: OnboardingRequest): boolean {
  return !asSignatory && isEditable(request) && request.status !== 'SentBack' && signatoryInvitationOf(request.id) !== null
}

/**
 * Two people on one request: the row opens the status page first, where "Betrokkenen" shows who is involved and where
 * the invitation stands, and "Ga verder" leads into the wizard. For the signatory always, for the requestor once they
 * invited someone (waiting, or sent back to both).
 */
function opensStatusPageFirst(request: OnboardingRequest): boolean {
  return asSignatory || signatoryInvitationOf(request.id) !== null
}
const { requests, loaded, loadError } = storeToRefs(store)

onMounted(async () => {
  store.currentError = null
  store.currentBlockers = []
  store.load()
})

/**
 * Every request still in the application phase: open and not yet decided
 * (Created, InProgress, NeedsReview or SentBack). Approved and Declined
 * requests are out of the application phase and carry no card.
 *
 * Each one gets its own card with its own action, so an editable request is
 * reachable however many other requests are open alongside it.
 */
const applications = computed(() =>
  visibleRequests.value.filter(
    (request) =>
      request.status === 'Created' ||
      request.status === 'InProgress' ||
      request.status === 'NeedsReview' ||
      request.status === 'SentBack',
  ),
)

/** The requests this viewer may still open: a signatory who lost access no longer sees the request. */
const visibleRequests = computed(() => (asSignatory ? requests.value.filter((request) => !lostAccess(request)) : requests.value))

/**
 * MOCK DESIGN: a signatory who was replaced, or would not sign, has no access to the request any more, so it leaves
 * their list. The mock has one signatory per request: nobody invited now, but someone was before.
 */
function lostAccess(request: OnboardingRequest): boolean {
  return signatoryInvitationOf(request.id) === null && revokedSignatoriesOf(request.id).length > 0
}

/**
 * Whether a request leads to the editable wizard (Created, InProgress,
 * SentBack) or the read-only status page (NeedsReview) — COMP-902. Mirrors the
 * backend's own EDITABLE_STATES, which is the real authority.
 */
function isEditable(request: OnboardingRequest | undefined): boolean {
  const status = request?.status
  return status === 'Created' || status === 'InProgress' || status === 'SentBack'
}

/**
 * One view model per card. The title is the legal organisation name, so open
 * applications can be told apart; it falls back to the generic label for a
 * request whose name is not on file yet.
 *
 * That fallback is why every card also carries a reference line: an applicant
 * may hold several open applications at once, and two of them registered
 * before a legal name is on file would otherwise render the same generic
 * title with nothing to tell them apart. The short id, shown in mono on the
 * reference line, is what tells them apart at a glance.
 */
const applicationCards = computed(() =>
  applications.value.map((request) => ({
    request,
    editable: isEditable(request) && !waitsForSignatory(request),
    waiting: waitsForSignatory(request),
    title: request.legalName?.trim() || t('applicant.apply.card.title'),
    shortId: shortRef(request.id),
    metaTail: requestMetaTail(request),
  })),
)

/**
 * What follows the short id on a card or row: " · " and a verb that says what
 * happened to the request last, and when (" · Submitted 1 Jul 2026"). Empty
 * when the request has no date, so the short id alone still tells two requests
 * apart.
 */
function requestMetaTail(request: OnboardingRequest): string {
  const verbAndDate = requestVerbAndDate(request)
  return verbAndDate ? ` · ${verbAndDate}` : ''
}

/**
 * The verb and date of a request: what happened to it last, and when. A
 * sent-back or cancelled request is dated by the update that made it so;
 * anything else by its submission once it exists, otherwise by the last save.
 * A request with no date at all gets none.
 */
function requestVerbAndDate(request: OnboardingRequest): string | undefined {
  const dated = (key: string, iso: string | null) =>
    iso ? t(key, { date: formatDate(iso, locale.value) }) : undefined
  if (request.status === 'SentBack') {
    const sentBack = dated('applicant.myRequests.sentBackOn', request.updatedAt)
    if (sentBack) return sentBack
  }
  if (request.status === 'Cancelled') {
    const cancelled = dated('applicant.myRequests.cancelledOn', request.updatedAt)
    if (cancelled) return cancelled
  }
  return (
    dated('applicant.myRequests.submittedOn', request.submittedAt) ??
    dated('applicant.myRequests.lastSaved', request.updatedAt)
  )
}

/**
 * The full list below (COMP-258) is a history of every request — but a
 * request already featured by the open "My application" card above is the
 * same request, not a second one, so it is excluded here to avoid showing it
 * twice. An approved request that admitted the organisation has no card of
 * its own and so stays in this list like any other decided request.
 *
 * This is a temporary landing spot, not a design decision to give feedback
 * on: a new design drop expected this week is still due to say how an
 * admitted request should be surfaced here.
 */
const listedRequests = computed(() => {
  const carded = new Set(applications.value.map((request) => request.id))
  return visibleRequests.value.filter((request) => !carded.has(request.id))
})

/** The card's action: Review for a request awaiting the owner, Continue when editable, else View. */
function actionLabel(card: { request: OnboardingRequest; editable: boolean }): string {
  if (card.request.awaitingHolderConfirmation) return t('applicant.myRequests.review')
  return card.editable ? t('applicant.myRequests.continue') : t('applicant.myRequests.view')
}

/**
 * Opens the application: the editable ones (Created, InProgress, SentBack) go
 * into the wizard, while the submitted ones (NeedsReview) go to the read-only
 * status page — COMP-902.
 */
async function openApplication(request: OnboardingRequest) {
  if (!request?.id) return

  // A request still waiting for the owner's confirmation has no wizard to
  // enter yet: the shell's confirmation modal already asks about it.
  if (request.awaitingHolderConfirmation) return

  if (isEditable(request) && !opensStatusPageFirst(request)) {
    await openWizard(router, request, viewerQuery)
  } else {
    router.push({ name: 'my-request-details', params: { id: request.id }, query: viewerQuery })
  }
}
</script>

<template>
  <section data-testid="my-requests" class="mx-auto max-w-full px-3 py-12 desktop:max-w-content desktop:px-9">
    <h1 class="mb-2 text-[24px] font-bold tracking-[-0.02em] text-ink">
      {{ t('applicant.myRequests.title') }}
    </h1>
    <p class="mb-8 text-[14px] text-ink-secondary">{{ t('applicant.myRequests.lead') }}</p>

    <!-- One card per open application, each a link into the 3-step wizard or
         the read-only status page. The list offers no withdraw control, and the
         status page does not offer one yet either, so the portal currently has
         no way to withdraw an application (follow-up). Organisation name,
         status and reference/date are what tells two open applications
         apart. -->
    <div
      v-for="card in applicationCards"
      :key="card.request.id"
      data-testid="my-application-card"
      :data-request-id="card.request.id"
      class="mb-6 flex w-full items-center justify-between gap-4 rounded-[14px] border border-line bg-surface px-6 py-5"
    >
      <button
        type="button"
        class="flex-1 text-left"
        @click="openApplication(card.request)"
      >
        <div class="flex flex-wrap items-center gap-[10px]">
          <span data-testid="my-application-title" class="text-panel-title font-semibold text-ink">
            {{ card.title }}
          </span>
          <StatusChip
            v-if="card.waiting"
            tone="warning"
            :label="t('applicant.myRequests.waitingForSignatory')"
            data-testid="my-application-waiting"
          />
          <StatusChip v-else-if="card.request.status" :status="card.request.status" />
          <StatusChip
            v-if="asSignatory"
            tone="neutral"
            :label="t('applicant.myRequests.asSignatory')"
            data-testid="my-application-as-signatory"
          />
        </div>
        <div
          data-testid="my-application-reference"
          class="mt-1 text-[12.5px] text-ink-secondary"
        >
          <span data-testid="my-application-id" class="font-mono">{{ card.shortId }}</span
          >{{ card.metaTail }}
        </div>
      </button>
      <button
        type="button"
        data-testid="my-application-continue"
        class="text-[13px] font-medium text-accent"
        @click="openApplication(card.request)"
      >
        {{ actionLabel(card) }}
      </button>
    </div>

    <ServiceUnavailable v-if="loadError" @retry="store.load({ force: true })" />

    <EmptyState
      v-else-if="loaded && visibleRequests.length === 0"
      data-testid="my-requests-empty"
      :heading="t('applicant.myRequests.emptyHeading')"
      :hint="t('applicant.myRequests.empty')"
    />

    <ul v-else class="flex flex-col gap-3" data-testid="my-requests-list">
      <li v-for="request in listedRequests" :key="request.id">
        <RouterLink
          :to="{ path: `/my-requests/${request.id}`, query: viewerQuery }"
          data-testid="my-request-row"
          :data-request-id="request.id"
          class="flex items-center gap-4 rounded-[13px] border border-line bg-surface px-5 py-4 no-underline transition-colors hover:border-accent"
        >
          <div class="min-w-0 flex-1">
            <div data-testid="my-request-name-line" class="flex min-w-0 items-center gap-[10px]">
              <span
                data-testid="my-request-name"
                class="truncate text-[15px] font-semibold text-ink"
                >{{ request.legalName }}</span
              >
              <StatusChip v-if="request.status" :status="request.status" />
            </div>
            <div data-testid="my-request-meta" class="mt-[3px] text-[12.5px] text-ink-secondary">
              <span data-testid="my-request-id" class="font-mono">{{ shortRef(request.id) }}</span
              >{{ requestMetaTail(request) }}
            </div>
          </div>
          <span class="shrink-0 text-[13px] font-medium text-accent">{{
            t('applicant.myRequests.view')
          }}</span>
        </RouterLink>
      </li>
    </ul>

    <!-- A further application is started from the public registration page, not
         from inside the portal. -->
    <p data-testid="my-requests-footer" class="mt-8 text-[13px] text-ink-secondary">
      {{ t('applicant.myRequests.footerLead') }}
      <RouterLink
        :to="{ name: 'landing', query: { [ANOTHER_REGISTRATION_QUERY]: '1' } }"
        class="font-medium text-accent"
        >{{
        t('applicant.myRequests.footerLink')
      }}</RouterLink>
    </p>
  </section>
</template>
