/**
 * Which implementation the data seam (TDR-CORE-0010) binds. Kept apart from `./index` so the mock module, which
 * `./index` imports, can read it while it is still being loaded.
 */

export type DataSourceKind = 'mock' | 'api'

/** The build-time variables the choice reads. */
export interface DataSourceEnv {
  readonly MODE?: string
  readonly VITE_DATA_SOURCE?: string
}

/**
 * Whether this is a mock build: the mock forced with `VITE_DATA_SOURCE=mock`, as the design preview and the local
 * mock dev server do. Vitest also runs on the mock, but by default, so it is not a mock build.
 */
export function isMockBuild(env: DataSourceEnv): boolean {
  return env.VITE_DATA_SOURCE === 'mock'
}

/**
 * Phase 3 selection rule: a normal build talks to asr-service through the
 * BFF's /api proxy; vitest keeps the deterministic mock; VITE_DATA_SOURCE
 * forces either (a mock-mode build stays available as a Playwright fixture
 * point without a backend).
 */
export function dataSourceKind(env: DataSourceEnv): DataSourceKind {
  if (isMockBuild(env)) return 'mock'
  if (env.VITE_DATA_SOURCE === 'api') return 'api'
  return env.MODE === 'test' ? 'mock' : 'api'
}
