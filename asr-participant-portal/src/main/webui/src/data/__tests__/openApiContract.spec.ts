import { describe, expect, it } from 'vitest'

import { loadOpenApiSnapshot, OpenApiContract, wildcard, type OpenApiDocument, type Violation } from './openApiContract'

/**
 * The checker behind mockContract.spec.ts. A small hand-written contract pins each rule; the real
 * snapshot pins that the rules hold on its actual shapes ($ref chains, nullable unions, a
 * discriminated oneOf).
 */

const DOCUMENT: OpenApiDocument = {
  paths: {
    '/v1/things/{id}': {
      get: {
        responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Thing' } } } } },
      },
    },
  },
  components: {
    schemas: {
      Id: { type: 'string', format: 'uuid' },
      Colour: { type: 'string', enum: ['Red', 'Green'] },
      Thing: {
        type: 'object',
        required: ['id', 'colour'],
        properties: {
          id: { $ref: '#/components/schemas/Id' },
          colour: { $ref: '#/components/schemas/Colour' },
          note: { type: ['string', 'null'] },
          count: { type: 'integer' },
          parts: { type: 'array', items: { $ref: '#/components/schemas/Part' } },
          labels: { type: 'object', additionalProperties: { type: 'string' } },
          extras: { type: 'object', properties: { a: { type: 'string' } }, additionalProperties: true },
          payload: { $ref: '#/components/schemas/Blob' },
          none: { type: 'array', maxItems: 0, items: false },
          anything: true,
        },
      },
      Part: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } },
      Blob: { type: 'object', properties: { isArray: { type: 'boolean' } } },
      Circle: { type: 'object', required: ['kind', 'r'], properties: { kind: { type: 'string' }, r: { type: 'number' } } },
      Square: { type: 'object', required: ['kind', 'side'], properties: { kind: { type: 'string' }, side: { type: 'number' } } },
      Shape: {
        oneOf: [{ $ref: '#/components/schemas/Circle' }, { $ref: '#/components/schemas/Square' }],
        discriminator: {
          propertyName: 'kind',
          mapping: { circle: '#/components/schemas/Circle', square: '#/components/schemas/Square' },
        },
      },
      Either: { oneOf: [{ $ref: '#/components/schemas/Circle' }, { $ref: '#/components/schemas/Square' }] },
      Named: {
        allOf: [{ $ref: '#/components/schemas/Part' }, { type: 'object', properties: { size: { type: 'integer' } } }],
      },
    },
  },
}

const contract = new OpenApiContract(DOCUMENT)
const thing = contract.schema('Thing')
const valid = { id: 'thing-1', colour: 'Red' }

const kinds = (violations: Violation[]) => violations.map(({ path, kind }) => `${path} ${kind}`)

describe('OpenApiContract', () => {
  it('accepts a value that has the required fields and only known ones', () => {
    expect(contract.validate({ ...valid, note: null, count: 2, parts: [{ name: 'a' }] }, thing)).toEqual([])
  })

  it('reports a required field that is missing, at every depth', () => {
    const violations = contract.validate({ id: 'thing-1', parts: [{ name: 'a' }, {}] }, thing)

    expect(kinds(violations)).toEqual(['$.colour missing-required', '$.parts[1].name missing-required'])
  })

  it('treats a member set to undefined as missing, as it is once sent', () => {
    expect(kinds(contract.validate({ ...valid, colour: undefined }, thing))).toEqual(['$.colour missing-required'])
  })

  it('reports a field the contract does not have, through a $ref', () => {
    const violations = contract.validate({ ...valid, createdAt: '2026-01-01T00:00:00Z', parts: [{ name: 'a', x: 1 }] }, thing)

    expect(kinds(violations)).toEqual(['$.createdAt unknown-field', '$.parts[0].x unknown-field'])
  })

  it('reports an enum value the contract does not list, through a $ref', () => {
    expect(kinds(contract.validate({ ...valid, colour: 'Blue' }, thing))).toEqual(['$.colour invalid-enum'])
  })

  it('reports a value of the wrong JSON type, and lets a nullable union take null', () => {
    const violations = contract.validate({ ...valid, count: 1.5, note: 3, parts: 'a' }, thing)

    expect(kinds(violations)).toEqual(['$.count wrong-type', '$.note wrong-type', '$.parts wrong-type'])
    expect(contract.validate({ ...valid, note: null }, thing)).toEqual([])
  })

  it('takes only an empty array under items: false, and any value under a true schema', () => {
    expect(contract.validate({ ...valid, none: [], anything: { x: [1] } }, thing)).toEqual([])
    expect(kinds(contract.validate({ ...valid, none: [{}] }, thing))).toEqual(['$.none[0] wrong-type'])
  })

  it('checks extra keys against a schema-valued additionalProperties and allows any under true', () => {
    expect(kinds(contract.validate({ ...valid, labels: { a: 'x', b: 2 }, extras: { a: 'x', z: 1 } }, thing))).toEqual([
      '$.labels.b wrong-type',
    ])
  })

  it('picks the oneOf variant the discriminator names, and reports an unmapped tag', () => {
    const shape = contract.schema('Shape')

    expect(contract.validate({ kind: 'circle', r: 1 }, shape)).toEqual([])
    expect(kinds(contract.validate({ kind: 'circle', side: 1 }, shape))).toEqual([
      '$.r missing-required',
      '$.side unknown-field',
    ])
    expect(kinds(contract.validate({ kind: 'triangle' }, shape))).toEqual(['$.kind invalid-enum'])
  })

  it('accepts a value any variant of an undiscriminated oneOf takes, and reports one none takes', () => {
    const either = contract.schema('Either')

    expect(contract.validate({ kind: 'x', side: 2 }, either)).toEqual([])
    expect(kinds(contract.validate({ kind: 'x' }, either))[0]).toBe('$ no-matching-variant')
  })

  it('knows the fields of every allOf part', () => {
    const named = contract.schema('Named')

    expect(contract.validate({ name: 'a', size: 2 }, named)).toEqual([])
    expect(kinds(contract.validate({ size: 2, colour: 'Red' }, named))).toEqual([
      '$.name missing-required',
      '$.colour unknown-field',
    ])
  })

  it('lets declared mock-only fields through, and reports an allowance nothing uses', () => {
    const rows = [{ ...valid, marker: true }, valid]

    expect(contract.validate(rows, { type: 'array', items: thing }, { mockOnly: ['$[].marker'] })).toEqual([])
    expect(kinds(contract.validate([valid], { type: 'array', items: thing }, { mockOnly: ['$[].marker'] }))).toEqual([
      '$[].marker unused-mock-only',
    ])
  })

  it('takes any JSON under a schema declared free-form, and refuses to declare one the contract lacks', () => {
    const lenient = new OpenApiContract(DOCUMENT, { freeForm: ['Blob'] })
    const value = { ...valid, payload: { name: 'renamed' } }

    expect(kinds(contract.validate(value, thing))).toEqual(['$.payload.name unknown-field'])
    expect(lenient.validate(value, thing)).toEqual([])
    expect(() => new OpenApiContract(DOCUMENT, { freeForm: ['Nope'] })).toThrow("no schema 'Nope'")
  })

  it("finds an operation's 200 body, and refuses one the contract does not have", () => {
    expect(contract.validate(valid, contract.responseSchema('get', '/v1/things/{id}'))).toEqual([])
    expect(() => contract.responseSchema('post', '/v1/things/{id}')).toThrow('no operation POST')
    expect(() => contract.schema('Nope')).toThrow("no schema 'Nope'")
  })

  it('writes an array index as [] for a mock-only allowance', () => {
    expect(wildcard('$.a[3].b[12].c')).toBe('$.a[].b[].c')
  })
})

describe('the committed OpenAPI snapshot', () => {
  const snapshot = loadOpenApiSnapshot()

  it('refuses a creation date on a system list item, which only the detail read sends', () => {
    const system = { id: '00000000-0000-4000-8000-000000000c01', name: 'Logiflow', createdAt: '2026-07-30T09:00:00Z' }

    const unknown = (value: unknown, path: string) =>
      kinds(snapshot.validate(value, snapshot.responseSchema('get', path))).filter((v) => v.endsWith('unknown-field'))

    expect(unknown([system], '/v1/systems')).toEqual(['$[0].createdAt unknown-field'])
    expect(unknown(system, '/v1/systems/{id}')).toEqual([])
  })

  it('reports the required field a request body omits', () => {
    // Whatever the snapshot requires is enforced; no list of required fields lives in the checker.
    expect(kinds(snapshot.validate({}, snapshot.schema('SystemCreateReq')))).toContain('$.name missing-required')
  })

  it('reports an enum value through a nested $ref', () => {
    const profile = { linkedSystems: { m2mClients: [{ status: 'Paused' }] } }

    expect(kinds(snapshot.validate(profile, snapshot.schema('ParticipantProfileResp')))).toContain(
      '$.linkedSystems.m2mClients[0].status invalid-enum',
    )
  })
})
