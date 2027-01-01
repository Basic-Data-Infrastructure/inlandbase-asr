// Generates core-ui's API types, src/data/api-types.gen.d.ts, from the committed Core snapshot
// openapi/openapi.json (TDR-CORE-0010). The package prepack and each portal's generate:api run it; an association portal runs it a
// second time with arguments, on its own OpenAPI part, for the types of the association endpoints it calls.
//
//   node <core-ui>/scripts/generate-api-types.mjs [<input> <output> <scratch root>]
//
// With the monorepo's local file dependencies, both portals write the same package source file. Under `./mvnw -T`, one
// portal's generate:api can run while the other portal's vue-tsc and vitest read core-ui's source, and asr-service's
// tests walk the repository. So the file is never written in place: the generator writes openapi-typescript's output
// into a scratch directory under the calling portal's node_modules/.cache, which every repository walker skips, and
// the result replaces the file by rename, only when its content differs. A reader sees the old file or the new one,
// never a partial one; a failed run leaves the old file as it was. The rename is atomic only within one filesystem;
// when node_modules is on another one the run fails rather than write the file in place.
//
// openapi-typescript is resolved from the working directory's package, as `npm run` would. This works
// both from a portal build and from the core-ui package's prepack lifecycle. It runs in this process
// rather than through its CLI in a second node: the CLI's startup and module load cost as much as the
// generation itself, and under a busy `./mvnw -T` build that doubled startup is what pushes a run past a test's time limit.
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const sharedDir = resolve(import.meta.dirname, '..')
const [
  input = join(sharedDir, 'openapi/openapi.json'),
  output = join(sharedDir, 'src/data/api-types.gen.d.ts'),
  scratchRoot = join(process.cwd(), 'node_modules/.cache'),
] = process.argv.slice(2)

const readOrNull = (path) => {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return null
  }
}

// The entry below mirrors the package's "." import export (dist/index.mjs, openapi-typescript 7.13.0);
// it is built by hand, so revisit it when the dependency is upgraded.
const portal = createRequire(join(process.cwd(), 'package.json'))
const openapiTypescript = pathToFileURL(
  join(dirname(portal.resolve('openapi-typescript/package.json')), 'dist/index.mjs'),
).href

mkdirSync(scratchRoot, { recursive: true })
const scratch = mkdtempSync(join(scratchRoot, 'generate-api-types-'))
try {
  const generated = join(scratch, 'api-types.gen.d.ts')
  let succeeded = false
  try {
    const { default: openapiTS, astToString, COMMENT_HEADER } = await import(openapiTypescript)
    const ast = await openapiTS(pathToFileURL(resolve(input)))
    writeFileSync(generated, `${COMMENT_HEADER}${astToString(ast)}`, 'utf8')
    succeeded = true
  } catch (error) {
    console.error(`generate-api-types: could not generate the types from ${input}: ${error.message}`)
    process.exitCode = 1
  }
  if (succeeded && readOrNull(generated) !== readOrNull(output)) {
    mkdirSync(dirname(output), { recursive: true })
    try {
      renameSync(generated, output)
    } catch (error) {
      if (error.code !== 'EXDEV') throw error
      console.error(
        `generate-api-types: ${scratchRoot} and ${dirname(output)} are on different filesystems, so the` +
          ' types cannot be replaced atomically; put node_modules on the same filesystem as the repository',
      )
      process.exitCode = 1
    }
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
