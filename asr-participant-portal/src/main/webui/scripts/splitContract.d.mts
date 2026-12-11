/** An OpenAPI document, as far as the split reads it. */
export interface OpenApiContract {
  paths: Record<string, Record<string, unknown>>
  components: { schemas: Record<string, unknown>; [component: string]: unknown }
  tags?: { name: string; [field: string]: unknown }[]
  [field: string]: unknown
}

export function isAssociationPath(path: string): boolean

export function splitContract<C extends OpenApiContract>(contract: C): { core: C; association: C }
