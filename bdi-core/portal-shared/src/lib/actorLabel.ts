import type { NameResolution } from '../data'

/** The one translate function shape every shared label helper takes. */
type Translate = (key: string, values?: Record<string, unknown>) => string

/**
 * An actor as the register's responses carry them: the `sub`, the display name (present only when
 * the actor was named) and how far they could be named.
 */
export interface ActorRef {
  readonly id?: string | null
  readonly name?: string | null
  readonly resolution?: NameResolution | null
}

/**
 * How an actor can be named: by their display name, or — with no name — by id as a former user no identity
 * provider knows any more, or by id while the identity provider does not answer.
 */
export type ActorNaming =
  | { readonly kind: 'name'; readonly name: string }
  | { readonly kind: 'FormerUser' | 'Unavailable'; readonly id: string }

/**
 * The one decision of how an actor can be named, shared by every surface that names one in its own wording
 * ({@link actorLabel}, and the "Uploaded by …" provenance line). Undefined when there is nothing to name — no
 * actor recorded, or an id with no name and no reason why — never the bare id on its own, which says nothing a
 * reader can act on.
 */
export function actorNaming(actor: ActorRef): ActorNaming | undefined {
  if (actor.name) return { kind: 'name', name: actor.name }
  if (!actor.id) return undefined
  if (actor.resolution === 'FormerUser' || actor.resolution === 'Unavailable') {
    return { kind: actor.resolution, id: actor.id }
  }
  return undefined
}

/**
 * How an admin surface names an actor: the display name when the actor was named, "former user ({id})"
 * when no identity provider knows them any more, "name currently unavailable ({id})" while the identity
 * provider does not answer. Undefined when {@link actorNaming} has nothing to name.
 */
export function actorLabel(t: Translate, actor: ActorRef): string | undefined {
  const naming = actorNaming(actor)
  if (!naming) return undefined
  if (naming.kind === 'name') return naming.name
  return t(naming.kind === 'FormerUser' ? 'actor.formerUser' : 'actor.unavailable', { id: naming.id })
}
