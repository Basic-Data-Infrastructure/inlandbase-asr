import type { ActivityCardItem } from '@/components/ActivityCard.vue'
import { isMockBuild } from '@/data/dataSource'
import { mockRegisterChecks } from '@/data/mock'
import type { MockRegisterCheck } from '@/data/mock/registerChecks'
import { formatDate, formatTime } from '@/lib/format'

/** One automatic look-up of the applicant in one register, and what came back. */
export type RegisterCheck = MockRegisterCheck

/**
 * Every automatic register check of this request, newest first. MOCK DESIGN: the backend will give the applicant these
 * (backend ask); until then only the mock knows them, so a real build always reads none.
 */
export function registerChecksOf(requestId: string | undefined): readonly RegisterCheck[] {
  return isMockBuild(import.meta.env) ? mockRegisterChecks(requestId) : []
}

/** A register that gave no answer is not the applicant's fault, so it is grey, never red. */
const DOT: Record<RegisterCheck['result'], string> = {
  found: 'bg-status-approved',
  differentName: 'bg-status-review',
  differentAddress: 'bg-status-review',
  differentNameAndAddress: 'bg-status-review',
  struckOff: 'bg-status-review',
  notFound: 'bg-status-review',
  failed: 'bg-line-strong',
}

/**
 * A check as a line of the applicant's activity: what we asked and what came back, in their words, with the register's
 * own answer under it. A trade register's full answer opens from the line; the others fit on it.
 */
export function registerCheckItem(
  t: (key: string, values?: Record<string, unknown>) => string,
  check: RegisterCheck,
  locale: string,
): ActivityCardItem {
  const group = check.register === 'KvK' || check.register === 'KBO' ? 'tradeRegister' : check.register
  const { officialName, statutoryName, address, registrationEndDate } = (check.extract?.details ?? {}) as Record<string, string | undefined>
  const answer = {
    found: [check.number, check.name, statutoryName ?? officialName, address],
    differentName: [statutoryName ?? officialName],
    differentAddress: [address],
    differentNameAndAddress: [statutoryName ?? officialName, address],
    struckOff: [registrationEndDate && t(`applicant.requestDetails.activity.${group}.struckOffSince`, { date: formatDate(registrationEndDate, locale) })],
    notFound: [check.number],
    failed: [],
  }[check.result]
  return {
    label: t(`applicant.requestDetails.activity.${group}.${check.result}`, { register: check.register }),
    reason: answer.filter(Boolean).join(' · ') || undefined,
    date: `${formatDate(check.ranAt, locale)} · ${formatTime(check.ranAt, locale)}`,
    dot: DOT[check.result],
    opens: check.extract !== undefined,
  }
}
