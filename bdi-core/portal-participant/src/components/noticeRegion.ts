import type { InjectionKey, Ref } from 'vue'

/**
 * What the shell gives the pills it stacks bottom-centre. Pills stay
 * presentational: the shell owns the live region and knows where focus belongs.
 */
export interface NoticeRegion {
  /** The always-rendered live region; a pill puts only its text here, so its dismiss label is never announced. */
  announcer: Ref<HTMLElement | undefined>
  /** Moves focus out of a pill that is leaving: to another open pill, or else to the page. */
  handFocusFrom: (leaving: HTMLElement) => void
}

export const NOTICE_REGION: InjectionKey<NoticeRegion> = Symbol('NoticeRegion')
