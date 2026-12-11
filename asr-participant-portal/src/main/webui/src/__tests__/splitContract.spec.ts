import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { isAssociationPath, splitContract } from '../../scripts/splitContract.mjs'

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` })

/** A contract shaped like asr-service's: Core and association paths sharing one schema, plus one schema no path names. */
const CONTRACT = {
  openapi: '3.1.0',
  info: { title: 'ASR', version: '1' },
  servers: [{ url: 'http://localhost:8080' }],
  tags: [{ name: 'Onboarding Requests' }, { name: 'CTN Onboarding (NL)' }, { name: 'Unused' }],
  paths: {
    '/v1/onboarding-requests': { get: { tags: ['Onboarding Requests'], responses: { 200: { content: { 'application/json': { schema: ref('RequestResp') } } } } } },
    '/v1/onboarding/ctn-nl': { post: { tags: ['CTN Onboarding (NL)'], requestBody: { content: { 'application/json': { schema: ref('CreateNlReq') } } }, responses: { 201: { content: { 'application/json': { schema: ref('CreatedResp') } } } } } },
    '/v1/onboarding-requests/single/ctn-nl': { post: { tags: ['Onboarding Requests'], requestBody: { content: { 'application/json': { schema: ref('CreateNlReq') } } } } },
  },
  components: {
    schemas: {
      RequestResp: { type: 'object', properties: { address: ref('Address') } },
      Address: { type: 'object' },
      CreateNlReq: { type: 'object', properties: { address: ref('Address'), kvk: ref('KvkNumber') } },
      KvkNumber: { type: 'string' },
      CreatedResp: { type: 'object', properties: { request: ref('RequestResp') } },
      Orphan: { type: 'object', properties: { number: ref('KvkNumber') } },
    },
    securitySchemes: { SecurityScheme: { type: 'openIdConnect' } },
  },
}

describe('isAssociationPath', () => {
  it.each([
    ['/v1/onboarding/ctn-nl', true],
    ['/v1/onboarding/ctn-de/{requestId}', true],
    ['/v1/onboarding-requests/single/ctn-be', true],
    ['/v1/onboarding-requests', false],
    ['/v1/ctn-network-settings', false],
  ])('%s -> %s', (path, expected) => {
    expect(isAssociationPath(path)).toBe(expected)
  })
})

describe('splitContract', () => {
  const { core, association } = splitContract(CONTRACT)

  it('puts every ctn-xx path in the association part and every other path in Core', () => {
    expect(Object.keys(association.paths)).toEqual(['/v1/onboarding/ctn-nl', '/v1/onboarding-requests/single/ctn-nl'])
    expect(Object.keys(core.paths)).toEqual(['/v1/onboarding-requests'])
  })

  it('gives the association part exactly the schemas its paths reach, shared ones included', () => {
    expect(Object.keys(association.components.schemas).sort()).toEqual(
      ['Address', 'CreateNlReq', 'CreatedResp', 'KvkNumber', 'RequestResp'].sort(),
    )
  })

  it('keeps in Core every schema the association part does not own, a schema no path names included', () => {
    // KvkNumber is reached from a CTN path, but Orphan (kept in Core) needs it too.
    expect(Object.keys(core.components.schemas).sort()).toEqual(['Address', 'KvkNumber', 'Orphan', 'RequestResp'])
  })

  it('keeps the tags each part uses, and the unused ones in Core', () => {
    expect(association.tags).toEqual([{ name: 'Onboarding Requests' }, { name: 'CTN Onboarding (NL)' }])
    expect(core.tags).toEqual([{ name: 'Onboarding Requests' }, { name: 'Unused' }])
  })

  it('copies the rest of the document into both parts unchanged', () => {
    for (const part of [core, association]) {
      expect(part.openapi).toBe(CONTRACT.openapi)
      expect(part.info).toEqual(CONTRACT.info)
      expect(part.servers).toEqual(CONTRACT.servers)
      expect(part.components.securitySchemes).toEqual(CONTRACT.components.securitySchemes)
    }
  })

  it('leaves the input unchanged', () => {
    expect(Object.keys(CONTRACT.paths)).toHaveLength(3)
    expect(Object.keys(CONTRACT.components.schemas)).toHaveLength(6)
  })

  it('splits the committed contract into two self-contained parts with no CTN path in Core', () => {
    const committed = JSON.parse(
      readFileSync(resolve(process.cwd(), 'node_modules/@basic-data-infrastructure/core-ui/openapi/openapi.json'), 'utf8'),
    )
    const association = JSON.parse(readFileSync(resolve(process.cwd(), 'openapi/ctn-openapi.json'), 'utf8'))
    const whole = {
      ...committed,
      paths: { ...committed.paths, ...association.paths },
      components: {
        ...committed.components,
        schemas: { ...committed.components.schemas, ...association.components.schemas },
      },
    }
    const split = splitContract(whole)
    expect(Object.keys(committed.paths).filter(isAssociationPath)).toEqual([])
    expect(Object.keys(split.core.components.schemas).sort()).toEqual(Object.keys(committed.components.schemas).sort())
    expect(split.association.paths).toEqual(association.paths)
    expect(split.association.components.schemas).toEqual(association.components.schemas)
  })
})
