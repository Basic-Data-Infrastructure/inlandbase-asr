// Splits asr-service's published OpenAPI contract into the Core part, which core-ui types itself from, and the CTN
// association's part, which each CTN portal types its own endpoints from. The CTN endpoints are the paths with a
// `ctn-<country>` segment: the anonymous intake and applicant edit (/v1/onboarding/ctn-nl) and the admin single create
// (/v1/onboarding-requests/single/ctn-nl), whose tag is the generic "Onboarding Requests".
//
// Each part is a self-contained document openapi-typescript can read on its own:
// - the association part holds its paths and every schema they reach, shared ones included;
// - Core holds every other path and every schema the association part does not own, so a schema no path names (or one
//   such a schema needs) stays in Core rather than disappearing;
// - tags follow the operations that use them, and an unused tag stays in Core;
// - everything else (openapi, info, servers, security schemes) is copied into both.

const ASSOCIATION_SEGMENT = /\/ctn-[a-z]{2}(?:\/|$)/

/** Whether a contract path is one of the CTN association's own endpoints. */
export function isAssociationPath(path) {
  return ASSOCIATION_SEGMENT.test(path)
}

const SCHEMA_REF = '#/components/schemas/'

/** The schema names a JSON subtree refers to directly. */
function schemaRefs(node, found = new Set()) {
  if (Array.isArray(node)) {
    for (const item of node) schemaRefs(item, found)
  } else if (node && typeof node === 'object') {
    for (const [key, value] of Object.entries(node)) {
      if (key === '$ref' && typeof value === 'string' && value.startsWith(SCHEMA_REF)) {
        found.add(value.slice(SCHEMA_REF.length))
      } else {
        schemaRefs(value, found)
      }
    }
  }
  return found
}

/** The named schemas and everything they reach, transitively. */
function closure(roots, schemas) {
  const reached = new Set()
  const pending = [...roots]
  while (pending.length > 0) {
    const name = pending.pop()
    if (reached.has(name)) continue
    if (!(name in schemas)) throw new Error(`The contract refers to an undeclared schema: ${name}`)
    reached.add(name)
    pending.push(...schemaRefs(schemas[name]))
  }
  return reached
}

const pick = (record, keep) => Object.fromEntries(Object.entries(record).filter(([key]) => keep(key)))

function usedTags(paths) {
  const used = new Set()
  for (const operations of Object.values(paths)) {
    for (const operation of Object.values(operations)) {
      for (const tag of operation?.tags ?? []) used.add(tag)
    }
  }
  return used
}

function part(contract, paths, schemaNames, keepTag) {
  const result = structuredClone({
    ...contract,
    paths,
    components: { ...contract.components, schemas: pick(contract.components?.schemas ?? {}, (name) => schemaNames.has(name)) },
  })
  if (contract.tags) result.tags = structuredClone(contract.tags.filter((tag) => keepTag(tag.name)))
  return result
}

/** Splits a contract into `{ core, association }`; the input is left unchanged. */
export function splitContract(contract) {
  const schemas = contract.components?.schemas ?? {}
  const associationPaths = pick(contract.paths ?? {}, isAssociationPath)
  const corePaths = pick(contract.paths ?? {}, (path) => !isAssociationPath(path))

  const reachedFromPaths = closure(schemaRefs(contract.paths ?? {}), schemas)
  const unnamed = Object.keys(schemas).filter((name) => !reachedFromPaths.has(name))
  const coreSchemas = closure([...schemaRefs(corePaths), ...unnamed], schemas)
  const associationSchemas = closure(schemaRefs(associationPaths), schemas)

  const associationTags = usedTags(associationPaths)
  const coreTags = usedTags(corePaths)
  return {
    core: part(contract, corePaths, coreSchemas, (tag) => coreTags.has(tag) || !associationTags.has(tag)),
    association: part(contract, associationPaths, associationSchemas, (tag) => associationTags.has(tag)),
  }
}
