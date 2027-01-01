import { isMockBuild } from '../data/dataSource'
import { mockAppVersions } from '../data/mock/versionFixtures'

/** What is running: SemVer plus build number, or the commit hash when a build has no SemVer. */
export interface AppVersions {
  readonly frontend?: string
  readonly backend?: string
}

/**
 * MOCK DESIGN: the versions the account menu and the error pages show. A product build knows neither yet, so it shows
 * nothing (backend ask: the portal's build supplies `frontend`, asr-service supplies `backend`, also to a visitor who
 * is not signed in, for the error pages).
 */
export const appVersions: AppVersions = isMockBuild(import.meta.env) ? mockAppVersions : {}
