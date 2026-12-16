import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { SHARED_SRC } from '../../__tests__/tailwindCss'

/**
 * Checks a value against a schema of the committed OpenAPI snapshot, so mock data cannot carry a
 * field the API does not send, miss one it always sends, or hold an enum value it never returns.
 * It reads the contract as it is: whatever `required` lists today is what it enforces, so required
 * fields the backend adds to the snapshot later are picked up with no change here.
 *
 * Deliberately not checked: `pattern`, `format` and length limits. The mock's ids (`e1`) and
 * labels are readable on purpose; a shape check is what keeps the design honest.
 */

/** `true` takes any value, `false` none (an array with `items: false` must be empty). */
export type SchemaOrBoolean = JsonSchema | boolean

export interface JsonSchema {
  $ref?: string
  type?: string | string[]
  properties?: Record<string, SchemaOrBoolean>
  required?: string[]
  items?: SchemaOrBoolean
  enum?: unknown[]
  const?: unknown
  oneOf?: JsonSchema[]
  anyOf?: JsonSchema[]
  allOf?: JsonSchema[]
  discriminator?: { propertyName: string; mapping?: Record<string, string> }
  additionalProperties?: boolean | JsonSchema
  /** Read, never checked; see the module comment. */
  format?: string
  maxItems?: number
}

interface MediaType {
  schema?: JsonSchema
}

interface Operation {
  responses?: Record<string, { content?: Record<string, MediaType> }>
}

export interface OpenApiDocument {
  paths: Record<string, Record<string, Operation>>
  components: { schemas: Record<string, JsonSchema> }
}

export type ViolationKind =
  | 'unknown-field'
  | 'missing-required'
  | 'invalid-enum'
  | 'wrong-type'
  | 'no-matching-variant'
  | 'unused-mock-only'

export interface Violation {
  /** Where in the value, e.g. `$.linkedSystems.m2mClients[0].createdAt`. */
  path: string
  kind: ViolationKind
  message: string
}

export interface ValidateOptions {
  /**
   * Fields the mock keeps on purpose although the API does not send them: frontend-only mock
   * state, never payload. Written like a violation path with `[]` for any index, e.g.
   * `$[].awaitingHolderConfirmation`. An entry that matches no unknown field is itself reported,
   * so an allowance cannot outlive the reason it was added.
   */
  mockOnly?: readonly string[]
}

export interface ContractOptions {
  /**
   * Component schemas that stand for any JSON, whatever the snapshot says they hold. Each name
   * must exist in the contract.
   */
  freeForm?: readonly string[]
}

const SCHEMA_REF = '#/components/schemas/'
const ANY_JSON: JsonSchema = {}

export const OPENAPI_SNAPSHOT = join(SHARED_SRC, '../openapi/openapi.json')

/**
 * `JsonNode` is free-form: the snapshot describes Jackson's `JsonNode` class (its `isArray`,
 * `isObject`… getters) instead of the JSON it serialises, so a real audit payload such as
 * `{ "name": … }` would read as all unknown fields. That is the backend's schema to correct.
 */
export const SNAPSHOT_FREE_FORM = ['JsonNode'] as const

export function loadOpenApiSnapshot(path: string = OPENAPI_SNAPSHOT): OpenApiContract {
  return new OpenApiContract(JSON.parse(readFileSync(path, 'utf8')) as OpenApiDocument, {
    freeForm: SNAPSHOT_FREE_FORM,
  })
}

export class OpenApiContract {
  private readonly freeForm: ReadonlySet<string>

  constructor(
    private readonly document: OpenApiDocument,
    options: ContractOptions = {},
  ) {
    for (const name of options.freeForm ?? []) this.schema(name)
    this.freeForm = new Set(options.freeForm)
  }

  /** A reference to a named component schema; throws when the contract has no such schema. */
  schema(name: string): JsonSchema {
    if (!this.document.components.schemas[name]) {
      throw new Error(`The contract has no schema '${name}'`)
    }
    return { $ref: SCHEMA_REF + name }
  }

  /** The JSON body schema of one operation's response, e.g. `('get', '/v1/systems/{id}')`. */
  responseSchema(method: string, path: string, status = '200'): JsonSchema {
    const operation = this.document.paths[path]?.[method.toLowerCase()]
    if (!operation) throw new Error(`The contract has no operation ${method.toUpperCase()} ${path}`)
    const schema = operation.responses?.[status]?.content?.['application/json']?.schema
    if (!schema) {
      throw new Error(`${method.toUpperCase()} ${path} has no application/json body for status ${status}`)
    }
    return schema
  }

  validate(value: unknown, schema: JsonSchema, options: ValidateOptions = {}): Violation[] {
    const mockOnly = new Map((options.mockOnly ?? []).map((pattern) => [pattern, false]))
    // What goes over the wire: `undefined` members vanish, dates become strings.
    const wire: unknown = value === undefined ? undefined : JSON.parse(JSON.stringify(value))
    const violations = this.check(wire, schema, '$', mockOnly)
    for (const [pattern, used] of mockOnly) {
      if (!used) {
        violations.push({
          path: pattern,
          kind: 'unused-mock-only',
          message: 'declared mock-only, but no such unknown field is in the value; drop the allowance',
        })
      }
    }
    return violations
  }

  private resolve(schema: JsonSchema): JsonSchema {
    let current = schema
    const seen = new Set<string>()
    while (current.$ref) {
      const ref = current.$ref
      if (!ref.startsWith(SCHEMA_REF)) throw new Error(`Unsupported $ref '${ref}'`)
      if (seen.has(ref)) throw new Error(`Circular $ref '${ref}'`)
      seen.add(ref)
      const name = ref.slice(SCHEMA_REF.length)
      if (this.freeForm.has(name)) return ANY_JSON
      const target = this.document.components.schemas[name]
      if (!target) throw new Error(`Unresolvable $ref '${ref}'`)
      current = target
    }
    return current
  }

  private check(value: unknown, raw: SchemaOrBoolean, path: string, mockOnly: Map<string, boolean>): Violation[] {
    if (raw === true) return []
    if (raw === false) return [{ path, kind: 'wrong-type', message: 'is present, but the contract allows no value here' }]
    const schema = this.flattenAllOf(this.resolve(raw))

    const variants = schema.oneOf ?? schema.anyOf
    if (variants) return this.checkVariants(value, schema, variants, path, mockOnly)

    const types = typesOf(schema)
    if (types.length > 0 && !types.some((type) => matchesType(type, value))) {
      return [{ path, kind: 'wrong-type', message: `is ${jsonType(value)}, expected ${types.join(' | ')}` }]
    }
    if (schema.enum && !schema.enum.includes(value)) {
      return [{ path, kind: 'invalid-enum', message: `${JSON.stringify(value)} is not one of ${JSON.stringify(schema.enum)}` }]
    }
    if (schema.const !== undefined && schema.const !== value) {
      return [{ path, kind: 'invalid-enum', message: `${JSON.stringify(value)} is not ${JSON.stringify(schema.const)}` }]
    }

    if (Array.isArray(value)) {
      const items = schema.items
      return items !== undefined ? value.flatMap((item, index) => this.check(item, items, `${path}[${index}]`, mockOnly)) : []
    }
    return isObject(value) ? this.checkObject(value, schema, path, mockOnly) : []
  }

  private checkObject(
    value: Record<string, unknown>,
    schema: JsonSchema,
    path: string,
    mockOnly: Map<string, boolean>,
  ): Violation[] {
    const properties = schema.properties ?? {}
    const violations: Violation[] = []
    for (const name of schema.required ?? []) {
      if (!(name in value)) {
        violations.push({ path: `${path}.${name}`, kind: 'missing-required', message: 'is required by the contract, but missing' })
      }
    }
    for (const [name, member] of Object.entries(value)) {
      const memberPath = `${path}.${name}`
      const declared = properties[name]
      if (declared) {
        violations.push(...this.check(member, declared, memberPath, mockOnly))
      } else if (typeof schema.additionalProperties === 'object') {
        violations.push(...this.check(member, schema.additionalProperties, memberPath, mockOnly))
      } else if (isClosed(schema)) {
        const allowance = wildcard(memberPath)
        if (mockOnly.has(allowance)) {
          mockOnly.set(allowance, true)
        } else {
          violations.push({ path: memberPath, kind: 'unknown-field', message: 'is not in the contract' })
        }
      }
    }
    return violations
  }

  private checkVariants(
    value: unknown,
    schema: JsonSchema,
    variants: JsonSchema[],
    path: string,
    mockOnly: Map<string, boolean>,
  ): Violation[] {
    const discriminator = schema.discriminator
    const tag = discriminator && isObject(value) ? value[discriminator.propertyName] : undefined
    if (discriminator && typeof tag === 'string') {
      const mapped = discriminator.mapping?.[tag]
      if (!mapped) {
        return [{
          path: `${path}.${discriminator.propertyName}`,
          kind: 'invalid-enum',
          message: `${JSON.stringify(tag)} is not one of ${JSON.stringify(Object.keys(discriminator.mapping ?? {}))}`,
        }]
      }
      return this.check(value, { $ref: mapped }, path, mockOnly)
    }
    // Without a usable tag the value fits if any variant takes it. Each attempt runs on its own
    // copy of the allowances, so a variant that did not fit cannot mark one as used.
    let closest: Violation[] | undefined
    for (const variant of variants) {
      const attempt = new Map(mockOnly)
      const violations = this.check(value, variant, path, attempt)
      if (violations.length === 0) {
        attempt.forEach((used, pattern) => mockOnly.set(pattern, used))
        return []
      }
      if (!closest || violations.length < closest.length) closest = violations
    }
    return [
      { path, kind: 'no-matching-variant', message: `fits none of the ${variants.length} variants; the closest fails on:` },
      ...(closest ?? []),
    ]
  }

  /** One object schema from an `allOf`, so a field from any part counts as known. */
  private flattenAllOf(schema: JsonSchema): JsonSchema {
    if (!schema.allOf) return schema
    const { allOf, ...rest } = schema
    return allOf
      .map((part) => this.flattenAllOf(this.resolve(part)))
      .reduce<JsonSchema>(
        (merged, part) => ({
          ...merged,
          ...part,
          properties: { ...merged.properties, ...part.properties },
          required: [...(merged.required ?? []), ...(part.required ?? [])],
        }),
        rest,
      )
  }
}

/**
 * A schema that lists its properties is closed unless it says otherwise. OpenAPI itself defaults
 * `additionalProperties` to open; mock data must not hide behind that default, which is the point
 * of the check. A schema with no properties at all is free-form.
 */
function isClosed(schema: JsonSchema): boolean {
  return schema.properties !== undefined && schema.additionalProperties !== true
}

function typesOf(schema: JsonSchema): string[] {
  if (schema.type === undefined) return schema.properties ? ['object'] : []
  return Array.isArray(schema.type) ? schema.type : [schema.type]
}

function matchesType(type: string, value: unknown): boolean {
  if (type === 'integer') return Number.isInteger(value)
  return jsonType(value) === type
}

function jsonType(value: unknown): string {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

function isObject(value: unknown): value is Record<string, unknown> {
  return jsonType(value) === 'object'
}

/** `$.a[3].b[0].c` → `$.a[].b[].c`, the form {@link ValidateOptions.mockOnly} is written in. */
export function wildcard(path: string): string {
  return path.replace(/\[\d+]/g, '[]')
}

/** One readable line per violation, for an assertion message a designer can act on. */
export function describeViolations(violations: readonly Violation[]): string {
  return violations.map((v) => `${v.path} ${v.kind}: ${v.message}`).join('\n')
}
