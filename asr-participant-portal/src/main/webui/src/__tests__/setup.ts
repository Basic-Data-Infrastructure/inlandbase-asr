import { vi } from 'vitest'

import { setMockAuditCaller } from '@/data/mock/auditCaller'

// The participant reads the system audit trail as a requestor, as main.ts sets it in mock mode.
setMockAuditCaller('requestor')

if (typeof window !== 'undefined') {
  // A plain function, not a `vi.fn()` implementation, so the stub stays
  // independent of any spec's mock reset or restore calls; a PrimeVue Select
  // mounted afterwards would otherwise crash on `matchMedia(...).addEventListener`.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(), // deprecated
      removeListener: vi.fn(), // deprecated
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  })
}

// Mock global fetch to avoid "Invalid URL" errors in Node/Undici for relative paths.
// A plain function so the stub stays independent of any spec's mock reset or restore calls.
global.fetch = (async () => ({
  ok: true,
  status: 200,
  json: async () => ({}),
  text: async () => '',
})) as unknown as typeof fetch

// vitest 4 narrowed vi.restoreAllMocks() to undoing vi.spyOn(): a plain vi.fn() keeps its call history
// and any mockReturnValue/mockResolvedValue/mockImplementation a test set on it. Every spec that calls
// it (mostly afterEach) was written for vitest 3, where it also reset each vi.fn() to the implementation
// it was created with, so a stub set in one test cannot leak into the next. Keep that contract here.
// Not mockReset: true in vitest.config.ts: that resets before every test, wiping the module-level and
// beforeAll stubs of specs that never call restoreAllMocks.
const restoreAllMocks = vi.restoreAllMocks.bind(vi)
vi.restoreAllMocks = () => {
  vi.resetAllMocks()
  return restoreAllMocks()
}
