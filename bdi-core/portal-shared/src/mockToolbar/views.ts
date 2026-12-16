/** The device widths the toolbar shows the portal at. */
export type ViewId = 'desktop' | 'laptop' | 'tablet' | 'mobile'

/** One device: its logical size, or none for the plain browser window, and its icon's SVG paths. */
export interface View {
  readonly id: ViewId
  readonly label: string
  readonly size?: { readonly width: number; readonly height: number }
  readonly icon: readonly string[]
}

/** The query parameter that carries the view to the other portal's toolbar. */
export const VIEW_PARAM = 'mockView'

const VIEW_KEY = 'asr.mockToolbar.view'

/**
 * Mobile and tablet sit under the portal's `desktop` (431px) and `wide` (835px) breakpoints in `tokens.css`, so
 * each shows its own layout. Desktop is the browser window itself: no frame, the portal shares the page with the toolbar.
 */
export const VIEWS: readonly View[] = [
  { id: 'desktop', label: 'Desktop', icon: ['M4 3.5h16a1.5 1.5 0 0 1 1.5 1.5v10a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 15V5A1.5 1.5 0 0 1 4 3.5Z', 'M8 20.5h8M12 16.5v4'] },
  { id: 'laptop', label: 'Laptop', size: { width: 1280, height: 800 }, icon: ['M5.5 4.5h13a1.5 1.5 0 0 1 1.5 1.5v9.5H4V6a1.5 1.5 0 0 1 1.5-1.5Z', 'M2 19h20'] },
  { id: 'tablet', label: 'Tablet', size: { width: 820, height: 1180 }, icon: ['M7 2.5h10a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z'] },
  { id: 'mobile', label: 'Mobile', size: { width: 390, height: 844 }, icon: ['M10 2.5h4a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2Z'] },
]

export function findView(id: ViewId): View {
  return VIEWS.find((view) => view.id === id) ?? VIEWS[0]!
}

/** The view this load shows: the link's `?mockView=`, else the one last picked in this tab, else desktop. */
export function currentView(): ViewId {
  const asked = new URL(window.location.href).searchParams.get(VIEW_PARAM) ?? sessionStorage.getItem(VIEW_KEY)
  return VIEWS.some((candidate) => candidate.id === asked) ? (asked as ViewId) : 'desktop'
}

export function storeView(id: ViewId): void {
  sessionStorage.setItem(VIEW_KEY, id)
}
