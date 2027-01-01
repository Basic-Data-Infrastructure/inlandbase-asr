import { readScenario, type PortalRouter } from '../bridge'
import type { Scenario } from '../scenario'

/**
 * Design feedback on the mock portals: a reviewer (the PO) pins comments on elements and sends them back as one HTML
 * file. The interaction is the html-feedback skill's (Feedback, click an element, type, save; Esc to browse), moved from a
 * packed single-file demo into the running SPA, so it works on the dev server and the hosted design preview alike.
 *
 * The saved file carries the pins in a `<script type="application/json" id="feedback-data">` block, the format
 * `feedback.py review` reads, next to a readable list with a cropped screenshot per pin. Pins stay in localStorage
 * until the reviewer clears them, so a reload or a page change loses nothing.
 */

interface Pin {
  id?: string
  number: number
  portal: string
  route: string
  scenario?: Scenario
  pageTitle: string
  target: { selector: string; tag: string; role: string | null; name: string }
  offset: { x: number; y: number }
  viewport: { width: number; height: number }
  comment: string
  status: 'open' | 'resolved'
  createdAt?: string
  updatedAt?: string
}

interface Stored {
  pins: Pin[]
  /** Cropped screenshot per pin id, as a JPEG data URL; kept apart so `feedback.py review` prints the pins alone. */
  shots: Record<string, string>
}

const STYLE = `
*{box-sizing:border-box;font:14px/1.45 "IBM Plex Sans",system-ui,sans-serif;color:#202734}[hidden]{display:none!important}
button,textarea,.panel,.dock,#shield{pointer-events:auto}
button{cursor:pointer;border:none;background:transparent;font-weight:600;padding:9px 12px;border-radius:20px}
button:hover{background:#eff1f6}button:focus-visible,textarea:focus-visible{outline:3px solid #2f7a5f}button:disabled{opacity:.5;cursor:default}
.primary,.pin{color:white;background:#0f3d2e}.primary:hover,.pin:hover{background:#165240}
#toggle{display:inline-flex;align-items:center;gap:8px;background:#0f3d2e;color:white;font-size:16px;padding:14px 22px;border-radius:26px}#toggle *{color:inherit;font:inherit}#toggle:hover{background:#165240}#toggle[aria-pressed=true]{font-size:14px;padding:9px 16px}#toggle .count{background:#7ee2b0;color:#0f3d2e;border-radius:12px;padding:0 8px;font-size:13px;line-height:22px}
.panel,.dock,#hint{position:absolute;background:white;border:1px solid #dfe1e8;box-shadow:0 6px 26px #14172c22;border-radius:16px;padding:14px}
.dock{bottom:16px;right:16px;padding:5px;border-radius:26px;display:flex;align-items:stretch;gap:3px;max-width:calc(100vw - 32px)}.dock.open{width:min(340px,calc(100vw - 32px))}.dock.open button{flex:1 1 auto;justify-content:center;text-align:center}
.panel{bottom:80px;right:16px;width:min(340px,calc(100vw - 32px));max-height:65vh;overflow:auto}
#hint{top:12px;left:50%;transform:translateX(-50%);background:#202734;color:white;padding:8px 16px;font-size:13px;border:none;text-align:center}
#shield{position:absolute;inset:0;cursor:crosshair}#outline{position:absolute;outline:2px solid #1f9d6b;background:#1f9d6b14;border-radius:5px}
.pin{position:absolute;transform:translate(-3px,-100%);border:2px solid white;box-shadow:0 2px 6px #0003;border-radius:18px 18px 18px 2px;min-width:30px;padding:3px 6px}
.done{background:#64748b}h2{font-size:16px;font-weight:650;margin:0 0 8px}small{display:block;color:#596478;font-size:12px;margin:2px 0 0}
textarea{width:100%;margin:12px 0 6px;padding:10px;border:1px solid #aaaebc;border-radius:9px;resize:vertical}
.row{display:flex;align-items:center;justify-content:space-between;gap:5px}
.item{text-align:left;display:flex;align-items:flex-start;gap:10px;width:100%;padding:10px 6px;border-radius:9px;overflow-wrap:anywhere}
.number{flex:none;padding:2px 6px;border-radius:14px 14px 14px 2px;background:#dcf5e9;color:#0f3d2e;font-weight:650}
.danger{color:#b0223b}#editor{z-index:2}#context{overflow-wrap:anywhere}
@media(max-width:680px){.panel{bottom:124px;max-height:52vh}.dock button{font-size:12px;padding:8px}}`

const MARKUP = `<style>${STYLE}</style><div id="shield" hidden></div><div id="outline" hidden></div><div id="marks"></div>
<div id="hint" role="status" hidden></div><section class="panel" id="list" hidden></section>
<form class="panel" id="editor" hidden><div class="row"><h2 id="heading"></h2><button type="button" id="cancel">✕</button></div>
<small id="context"></small><textarea rows="4" required maxlength="8000"></textarea>
<div class="row"><button id="delete" type="button" class="danger"></button><button type="button" id="resolve"></button><button class="primary" id="save"></button></div></form>
<div class="dock"><button id="show"></button><button id="export" class="primary"></button><button id="toggle"></button></div>`

const BUBBLE =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>'
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** Shared with MockToolbar.vue: its Feedback button posts `toggle`, this layer posts back its `state`. */
const MESSAGE_SOURCE = 'asr-design-feedback'

/** Selectors that name the element rather than walk the tree, so they survive a layout change. */
const ANCHORS = ['data-testid', 'aria-label', 'id'] as const

export function startDesignFeedback(options: { portal: 'admin' | 'participant'; router: PortalRouter }): void {
  const { portal, router } = options
  const nl = () => !document.documentElement.lang || document.documentElement.lang.toLowerCase().startsWith('nl')
  const t = (en: string, nlText: string) => (nl() ? nlText : en)
  const key = `asr.designFeedback.${portal}`
  const routeNow = () => router.currentRoute.value.fullPath

  let state: Stored = { pins: [], shots: {} }
  let persistent = true
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Stored | null
    if (stored && Array.isArray(stored.pins)) state = { pins: stored.pins, shots: stored.shots ?? {} }
  } catch {
    persistent = false
  }
  let active = false
  let draft: Pin | null = null
  let draftShot: Promise<string | null> | null = null
  let animation = 0

  const host = document.createElement('div')
  host.setAttribute('data-design-feedback', '')
  host.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647'
  document.body.append(host)
  const ui = host.attachShadow({ mode: 'open' })
  ui.innerHTML = MARKUP
  const $ = <E extends HTMLElement = HTMLElement>(s: string) => ui.querySelector(s) as E
  const field = $<HTMLTextAreaElement>('textarea')
  const editor = $<HTMLFormElement>('#editor')
  const list = $('#list')
  const label = (s: string, text: string) => ($(s).textContent = text)
  const dockButtons = ['#export', '#show', '#toggle']

  function labels() {
    label('#show', t('List', 'Lijst'))
    label('#export', t('Save feedback', 'Feedback opslaan'))
    label('#save', t('Save', 'Opslaan'))
    label('#delete', t('Delete', 'Verwijderen'))
    field.setAttribute('aria-label', t('Comment', 'Opmerking'))
    $('#cancel').ariaLabel = t('Cancel', 'Annuleren')
    $('#export').title = t('One HTML file with every comment, to send back', 'Eén HTML-bestand met alle opmerkingen, om terug te sturen')
  }
  const hint = () =>
    persistent
      ? t('Click an element to comment. Esc to browse again.', 'Klik op een onderdeel om te reageren. Esc om verder te klikken.')
      : t('Storage is blocked: save your feedback before closing.', 'Lokale opslag is geblokkeerd: sla je feedback op voor je afsluit.')

  function persist() {
    try {
      localStorage.setItem(key, JSON.stringify(state))
      persistent = true
    } catch {
      // Too many screenshots for the quota: keep the comments, drop the oldest pictures.
      const ids = Object.keys(state.shots)
      if (ids.length) {
        delete state.shots[ids[0]!]
        return persist()
      }
      persistent = false
    }
    render()
  }

  function selector(el: Element): string {
    const path: string[] = []
    for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
      const anchor = ANCHORS.map((name) => {
        const value = e!.getAttribute(name)
        if (!value) return null
        const css = name === 'id' ? `#${CSS.escape(value)}` : `[${name}="${value.replace(/["\\]/g, '\\$&')}"]`
        return document.querySelectorAll(css).length === 1 ? css : null
      }).find(Boolean)
      if (anchor) {
        path.unshift(anchor)
        break
      }
      const parent: Element | null = e.parentElement
      const siblings = parent ? [...parent.children].filter((x) => x.localName === e!.localName) : [e]
      path.unshift(CSS.escape(e.localName) + (siblings.length > 1 ? `:nth-of-type(${siblings.indexOf(e) + 1})` : ''))
    }
    return path.join(' > ')
  }

  function targetAt(x: number, y: number): Element | undefined {
    const el = document.elementsFromPoint(x, y).find((e) => e !== host && !e.closest('[data-mock-toolbar]'))
    return el?.closest('a,button,input,textarea,select,label,[role=button],[role=row],svg') ?? el
  }

  function locate(pin: Pin) {
    let el: Element | null = null
    try {
      el = document.querySelector(pin.target.selector)
    } catch {
      /* a stored selector the page no longer parses */
    }
    const r = el?.getBoundingClientRect()
    return el && r?.width && r.height ? { el, x: r.left + pin.offset.x * r.width, y: r.top + pin.offset.y * r.height } : null
  }

  function draw() {
    for (const b of $('#marks').children as HTMLCollectionOf<HTMLButtonElement & { pin: Pin }>) {
      const pos = locate(b.pin)
      b.hidden = !pos
      if (pos) {
        b.style.left = `${pos.x}px`
        b.style.top = `${Math.max(32, pos.y)}px`
      }
    }
  }
  /** The editor beside its pin's number, flipped left near the right edge, kept inside the window. */
  function placeEditor() {
    if (!draft || editor.hidden) return
    const pos = locate(draft)
    if (!pos) {
      Object.assign(editor.style, { left: '', top: '', right: '', bottom: '' })
      return
    }
    const y = Math.max(32, pos.y)
    const width = editor.offsetWidth
    const height = editor.offsetHeight
    const right = pos.x + 40
    const left = right + width + 8 > innerWidth ? Math.max(8, pos.x - width - 12) : right
    const top = Math.min(Math.max(8, y - 34), innerHeight - height - 8)
    Object.assign(editor.style, { left: `${left}px`, top: `${top}px`, right: 'auto', bottom: 'auto' })
  }

  function frame() {
    if (!active) return
    draw()
    placeEditor()
    animation = requestAnimationFrame(frame)
  }

  function open(pin: Pin) {
    for (const s of dockButtons) $<HTMLButtonElement>(s).disabled = true
    draft = pin
    editor.hidden = false
    list.hidden = true
    $('#outline').hidden = true
    label('#heading', t('Comment ', 'Opmerking ') + pin.number)
    label('#context', `${pin.pageTitle} · ${pin.target.name}`)
    field.value = pin.comment
    $('#delete').hidden = $('#resolve').hidden = !pin.id
    label('#resolve', pin.status === 'resolved' ? t('Reopen', 'Heropen') : t('Resolve', 'Opgelost'))
    if (!pin.id) {
      // A new comment's number shows while it is typed, where it will stay.
      const b = Object.assign(document.createElement('button'), { pin }) as HTMLButtonElement & { pin: Pin }
      b.className = 'pin'
      b.textContent = String(pin.number)
      b.tabIndex = -1
      $('#marks').append(b)
      draw()
    }
    placeEditor()
    field.focus({ preventScroll: true })
  }
  function close() {
    for (const s of dockButtons) $<HTMLButtonElement>(s).disabled = false
    editor.hidden = true
    draft = null
    draftShot = null
    list.hidden = !state.pins.length
    render()
  }

  async function show(pin: Pin) {
    if (pin.route !== routeNow()) await router.push(pin.route)
    requestAnimationFrame(() => {
      const pos = locate(pin)
      pos?.el.scrollIntoView({ block: 'center' })
      open(pin)
      if (!pos) label('#context', `${pin.pageTitle} · ${t('Target not visible', 'Onderdeel niet zichtbaar')} · ${pin.target.name}`)
    })
  }

  function render() {
    labels()
    // Always on screen, large, in the corner: a reviewer finds it without knowing the mock toolbar.
    $('#toggle').innerHTML = active
      ? escapeHtml(t('Done', 'Klaar'))
      : `${BUBBLE}<span>Feedback</span>${state.pins.length ? `<span class="count">${state.pins.length}</span>` : ''}`
    window.parent.postMessage({ source: MESSAGE_SOURCE, type: 'state', active, count: state.pins.length }, location.origin)
    $('#toggle').setAttribute('aria-pressed', String(active))
    // While on, the dock is as wide as the comment list above it, so the two read as one panel.
    $('.dock').classList.toggle('open', active)
    for (const s of ['#shield', '#hint', '#export', '#show']) $(s).hidden = !active
    $('#outline').hidden = true
    $('#marks').replaceChildren()
    list.replaceChildren()
    if (!active) {
      editor.hidden = list.hidden = true
      return
    }
    label('#hint', hint())
    $<HTMLButtonElement>('#export').disabled = !state.pins.length
    const head = document.createElement('div')
    head.className = 'row'
    const h = document.createElement('h2')
    h.textContent = `${t('Comments', 'Opmerkingen')} · ${state.pins.length}`
    const clear = document.createElement('button')
    clear.className = 'danger'
    clear.textContent = t('Clear all', 'Alles wissen')
    clear.onclick = () => {
      if (!confirm(t('Delete every comment? Save your feedback first.', 'Alle opmerkingen verwijderen? Sla je feedback eerst op.'))) return
      state = { pins: [], shots: {} }
      persist()
    }
    head.append(h, clear)
    list.append(head)
    const route = routeNow()
    for (const pin of state.pins) {
      const done = pin.status === 'resolved'
      const item = document.createElement('button')
      item.className = 'item'
      const n = document.createElement('span')
      n.className = 'number'
      n.textContent = String(pin.number)
      const text = document.createElement('span')
      text.textContent = pin.comment
      const meta = document.createElement('small')
      meta.textContent = pin.pageTitle + (done ? ` · ${t('Resolved', 'Opgelost')}` : '')
      text.append(meta)
      item.append(n, text)
      item.onclick = () => void show(pin)
      list.append(item)
      if (pin.route !== route) continue
      const b = Object.assign(document.createElement('button'), { pin }) as HTMLButtonElement & { pin: Pin }
      b.className = 'pin' + (done ? ' done' : '')
      b.textContent = String(pin.number)
      b.title = pin.comment
      b.onclick = () => open(pin)
      $('#marks').append(b)
    }
    draw()
  }

  function toggle() {
    active = !active
    list.hidden = !active || !state.pins.length
    render()
    cancelAnimationFrame(animation)
    if (active) animation = requestAnimationFrame(frame)
  }

  /** The pinned element in its card, outlined and numbered: what the reviewer was looking at. */
  async function capture(pin: Pin, el: Element): Promise<string | null> {
    try {
      const { domToCanvas } = await import('./screenshot')
      const frameEl = el.closest('section,[role=dialog],[role=table],article,form') ?? el
      const box = frameEl.getBoundingClientRect()
      const scale = Math.min(1.5, 1400 / Math.max(box.width, 1))
      const canvas = await domToCanvas(frameEl, {
        scale,
        backgroundColor: '#ffffff',
        timeout: 4000,
        filter: (node: Node) => node !== host && (node as Element).localName !== 'script',
      })
      const r = el.getBoundingClientRect()
      const ctx = canvas.getContext('2d')!
      const x = (r.left - box.left) * scale
      const y = (r.top - box.top) * scale
      ctx.lineWidth = 3
      ctx.strokeStyle = '#1f9d6b'
      ctx.strokeRect(x, y, r.width * scale, r.height * scale)
      const px = x + pin.offset.x * r.width * scale
      const py = Math.max(18, y + pin.offset.y * r.height * scale - 16)
      ctx.fillStyle = '#0f3d2e'
      ctx.beginPath()
      ctx.arc(px, py, 16, 0, Math.PI * 2)
      ctx.fill()
      ctx.lineWidth = 2
      ctx.strokeStyle = 'white'
      ctx.stroke()
      ctx.fillStyle = 'white'
      ctx.font = 'bold 15px system-ui'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(String(pin.number), px, py)
      return canvas.toDataURL('image/jpeg', 0.72)
    } catch {
      return null
    }
  }

  $('#toggle').onclick = toggle
  $('#show').onclick = () => {
    editor.hidden = true
    list.hidden = !list.hidden
  }
  $('#cancel').onclick = close
  $('#delete').onclick = () => {
    if (!draft || !confirm(t('Delete this comment?', 'Deze opmerking verwijderen?'))) return
    const id = draft.id
    state.pins = state.pins.filter((p) => p.id !== id)
    if (id) delete state.shots[id]
    persist()
    close()
  }
  $('#resolve').onclick = () => {
    if (!draft) return
    draft.status = draft.status === 'resolved' ? 'open' : 'resolved'
    editor.requestSubmit()
  }
  editor.onsubmit = async (e) => {
    e.preventDefault()
    if (!draft || !field.value.trim()) return
    const pin = draft
    const shot = draftShot
    const now = new Date().toISOString()
    if (!pin.id) {
      pin.id = crypto.randomUUID()
      pin.createdAt = now
      state.pins.push(pin)
    }
    pin.updatedAt = now
    pin.comment = field.value.trim()
    persist()
    close()
    const picture = await shot
    if (picture && pin.id) {
      state.shots[pin.id] = picture
      persist()
    }
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if (!active) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        if (editor.hidden) toggle()
        else close()
      } else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.composedPath().includes(field)) {
        // Enter saves, Shift+Enter adds a line. Handled here: the stopPropagation below keeps keys from the textarea.
        e.preventDefault()
        e.stopPropagation()
        editor.requestSubmit()
      } else if (e.composedPath().includes(host)) e.stopPropagation()
    },
    true,
  )

  const shield = $('#shield')
  shield.onpointermove = (e) => {
    const r = targetAt(e.clientX, e.clientY)?.getBoundingClientRect()
    if (!r) return
    Object.assign($('#outline').style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` })
    $('#outline').hidden = false
  }
  shield.onpointerleave = () => ($('#outline').hidden = true)
  // The shield covers the page, so a wheel over it scrolls whatever scrolls under the pointer.
  shield.addEventListener(
    'wheel',
    (e) => {
      let el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x !== host) ?? null
      while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement
      ;(el ?? document.scrollingElement)?.scrollBy({ top: e.deltaY, left: e.deltaX })
    },
    { passive: true },
  )
  shield.onclick = (e) => {
    if (!editor.hidden) {
      field.focus()
      return
    }
    const el = targetAt(e.clientX, e.clientY)
    if (!el) return
    const r = el.getBoundingClientRect()
    const name = String((el as HTMLElement).ariaLabel || (el as HTMLImageElement).alt || (el as HTMLElement).innerText || el.localName)
      .trim()
      .replace(/\s+/g, ' ')
      .slice(0, 100)
    const heading = document.querySelector('[aria-modal=true] h2, [role=dialog] h2') ?? document.querySelector('main h1, h1')
    const pin: Pin = {
      number: 1 + Math.max(0, ...state.pins.map((p) => p.number)),
      portal,
      route: routeNow(),
      scenario: readScenario(),
      pageTitle: heading?.textContent?.trim() || document.title,
      target: { selector: selector(el), tag: el.localName, role: el.getAttribute('role'), name },
      offset: { x: (e.clientX - r.left) / (r.width || 1), y: (e.clientY - r.top) / (r.height || 1) },
      viewport: { width: innerWidth, height: innerHeight },
      comment: '',
      status: 'open',
    }
    // Taken now, while the page still shows what was clicked, and before the editor covers it.
    draftShot = capture(pin, el)
    open(pin)
  }

  $('#export').onclick = () => {
    download(new Blob([report(state, portal, t)], { type: 'text/html;charset=utf-8' }), `feedback-${portal}`, 'html')
    label('#hint', t('Send the downloaded file back. It holds every comment.', 'Stuur het gedownloade bestand terug. Alle opmerkingen zitten erin.'))
  }

  window.addEventListener('message', (event) => {
    if (event.origin === location.origin && event.data?.source === MESSAGE_SOURCE && event.data.type === 'toggle') toggle()
  })

  router.afterEach(() => {
    if (!active) return
    if (draft && !draft.id) close()
    else render()
  })
  render()
}

function download(blob: Blob, name: string, ext: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${name}-${new Date().toISOString().slice(0, 16).replace(/:/g, '-')}.${ext}`
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000)
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** A page a person can read, with the pins as inert JSON for `feedback.py review`. */
function report(state: Stored, portal: string, t: (en: string, nl: string) => string): string {
  const title = `${t('Feedback', 'Feedback')} · ${document.title} · ${new Date().toLocaleString()}`
  const items = state.pins
    .map((pin) => {
      const shot = pin.id && state.shots[pin.id]
      const scenario = pin.scenario ? ` · ${pin.scenario.phase} / ${pin.scenario.page} / ${pin.scenario.state}` : ''
      return `<article${pin.status === 'resolved' ? ' class="done"' : ''}><h2><span>${pin.number}</span>${escape(pin.comment).replace(/\n/g, '<br>')}</h2>
<p class="meta">${escape(pin.pageTitle)} · ${escape(pin.target.name)}<br><code>${escape(pin.route)}</code>${escape(scenario)}</p>
${shot ? `<img alt="" src="${shot}">` : ''}</article>`
    })
    .join('\n')
  const data = JSON.stringify({ file: crypto.randomUUID(), portal, exportedAt: new Date().toISOString(), pins: state.pins, shots: state.shots }).replace(/</g, '\\u003c')
  return `<!doctype html><html lang="${escape(document.documentElement.lang || 'nl')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escape(title)}</title><style>
body{margin:0;background:#f6f7f9;font:15px/1.5 "IBM Plex Sans",system-ui,sans-serif;color:#202734}main{max-width:960px;margin:0 auto;padding:32px 16px}
h1{font-size:24px;margin:0 0 4px}.lead{color:#596478;margin:0 0 24px}article{background:white;border:1px solid #eceef2;border-radius:12px;padding:20px;margin:0 0 16px}
article.done{opacity:.6}h2{display:flex;gap:12px;font-size:16px;font-weight:600;margin:0 0 8px}h2 span{flex:none;color:white;background:#0f3d2e;border-radius:14px 14px 14px 2px;padding:0 8px;height:24px;font-size:13px;line-height:24px}
.meta{color:#596478;font-size:13px;margin:0 0 12px;overflow-wrap:anywhere}img{display:block;max-width:100%;border:1px solid #eceef2;border-radius:8px}
</style></head><body><main><h1>${escape(document.title)}</h1><p class="lead">${state.pins.length} ${escape(t('comments', 'opmerkingen'))} · ${escape(new Date().toLocaleString())}</p>
${items}</main><script type="application/json" id="feedback-data">${data}</script></body></html>`
}
