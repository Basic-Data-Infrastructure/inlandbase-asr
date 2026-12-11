import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

/**
 * asr-service keeps its own copy of the locale list the backend accepts (owner: the CTN application), so it does not
 * read the core-ui source tree, which is not in this repository after the split (TDR-INLANDBASE-0100). This keeps that copy in
 * step with the list the portals offer, as the installed core-ui package ships it: the same check runs in the normal
 * portal build and in the consumer build (scripts/publish/consumer-build.sh) on the published package.
 *
 * Vitest runs from the webui directory, four levels below the repository root.
 */
const PACKAGE_LIST = resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/src/i18n/supported-locales.json')
const BACKEND_COPY = resolve(process.cwd(), '../../../../asr-service/src/main/resources/i18n/supported-locales.json')

const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'))

describe("asr-service's supported-locales.json", () => {
  it('lists exactly the locales of the installed core-ui package, in the same order', () => {
    expect(read(BACKEND_COPY), 'update asr-service/src/main/resources/i18n/supported-locales.json').toEqual(
      read(PACKAGE_LIST),
    )
  })
})
