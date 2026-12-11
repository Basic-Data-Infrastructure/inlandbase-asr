// Refreshes the committed OpenAPI snapshots (the Core part and the CTN part) from a local asr-service build
// (TDR-CORE-0010). This is a deliberate, reviewed step — the snapshot lag is visible
// in the diff of the committed spec — NOT part of the frontend CI build, which
// stays hermetic and never depends on an asr-service build (TDR-INLANDBASE-0004).
//
// It used to be a bare copyFile, which is how a polluted or stale spec reached
// the committed snapshot unnoticed and made hand-splicing the normal repair
// (COMP-475). The two checks below are the last point before `git add` where
// either is still cheap to catch; OpenApiContractSnapshotTest is the backstop
// that fails the build if a bad snapshot is committed anyway.
//
// Usage (after building asr-service so it writes its spec to
// target/generated/openapi/): `npm run sync-api`.

import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { glob } from 'node:fs/promises'

import { splitContract } from './splitContract.mjs'

// asr-service is a sibling of asr-participant-portal under the repo root, and portal-shared is in bdi-core;
// this script lives at asr-participant-portal/src/main/webui/scripts. The contract is split
// (splitContract.mjs): core-ui types itself from the Core part in portal-shared, and each CTN
// portal types its own endpoints from the CTN part it keeps beside its webui (ADR-00033).
const moduleDir = import.meta.dirname
const repoRoot = resolve(moduleDir, '../../../../..')
const serviceDir = resolve(repoRoot, 'asr-service')
const source = resolve(serviceDir, 'target/generated/openapi/openapi.json')
const coreDestination = resolve(repoRoot, 'bdi-core/portal-shared/openapi/openapi.json')
const associationDestinations = ['asr-participant-portal', 'asr-admin-portal'].map((portal) =>
  resolve(repoRoot, portal, 'src/main/webui/openapi/ctn-openapi.json'),
)

// Outbound @RegisterRestClient interfaces (KVK, VIES, GLEIF). smallrye-openapi
// scans them as if this service served them unless
// mp.openapi.scan.exclude.packages keeps them out; a spec carrying them was
// generated without that setting and must not become the frontend's types.
const OUTBOUND_PATHS = ['/basisprofielen/{kvkNummer}', '/check-vat-number', '/lei-records']

function fail(message) {
  console.error(message)
  process.exit(1)
}

async function readSource() {
  try {
    return await readFile(source, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') {
      fail(
        `Could not read the asr-service OpenAPI spec at:\n  ${source}\n` +
          'Build asr-service first (e.g. `./mvnw -DskipTests package` in asr-service) ' +
          'so it writes target/generated/openapi/openapi.json, then re-run `npm run sync-api`.',
      )
    }
    throw error
  }
}

function assertNotPolluted(spec) {
  const published = Object.keys(JSON.parse(spec).paths ?? {})
  const outbound = OUTBOUND_PATHS.filter((path) => published.includes(path))
  if (outbound.length > 0) {
    fail(
      `Refusing to sync: the generated spec publishes outbound third-party client paths:\n` +
        outbound.map((path) => `  ${path}`).join('\n') +
        '\n\nThese are clients asr-service calls, not endpoints it serves. Check that\n' +
        'mp.openapi.scan.exclude.packages is still set in asr-service/src/main/resources/\n' +
        'application.properties, then rebuild asr-service and re-run `npm run sync-api`.\n' +
        'Do not hand-prune the snapshot — that is what this check exists to stop.',
    )
  }
}

// The modules whose resources asr-service publishes: its own and the Core and Marketplace libraries it assembles.
const CONTRACT_SOURCES = [
  'asr-service/src/main/**/*.java',
  'bdi-core-*/src/main/**/*.java',
  'bdi-marketplace/*/src/main/**/*.java',
]

// Freshness is mtime-based on purpose: the alternative is running an
// asr-service build from here, which TDR-INLANDBASE-0004 forbids.
async function assertNotStale() {
  const generatedAt = (await stat(source)).mtimeMs
  const newer = []
  for await (const file of glob(CONTRACT_SOURCES, { cwd: repoRoot })) {
    if ((await stat(resolve(repoRoot, file))).mtimeMs > generatedAt) {
      newer.push(file)
    }
  }
  if (newer.length > 0) {
    fail(
      `Refusing to sync: ${newer.length} source file(s) changed after the spec was generated, e.g.\n` +
        newer
          .slice(0, 3)
          .map((file) => `  ${file}`)
          .join('\n') +
        '\n\nThe spec on disk predates the code it is meant to describe. Rebuild asr-service,\n' +
        'then re-run `npm run sync-api`.',
    )
  }
}

const spec = await readSource()
assertNotPolluted(spec)
await assertNotStale()

// Written as the JSON.stringify of the parsed spec, so a part reads the same however the generator indents.
const asJson = (document) => `${JSON.stringify(document, null, 2)}\n`
const { core, association } = splitContract(JSON.parse(spec))
const written = [[coreDestination, core], ...associationDestinations.map((path) => [path, association])]
for (const [path, document] of written) {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, asJson(document))
}
console.log(
  `Synced OpenAPI snapshot:\n  ${relative(process.cwd(), source)}\n` +
    written.map(([path]) => `  -> ${relative(process.cwd(), path)}`).join('\n'),
)
