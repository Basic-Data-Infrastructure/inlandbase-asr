import type { MockPage, MockScenarios } from './scenario'

/**
 * Screen names: one name per screen, written once as `meta.screenName` on the screen's route, and shown by the mock
 * toolbar. A route that paints no screen of its own, such as the post-login dispatch hop, carries `meta.hop` instead.
 * How a name is chosen: `portal-shared/design/DESIGN.md` § Names.
 */

/** A route as far as screen names go. portal-shared does not resolve `vue-router` itself, so this is its shape. */
export interface ScreenRoute {
  readonly name?: string | symbol
  readonly redirect?: unknown
  readonly meta?: { readonly screenName?: string; readonly hop?: boolean }
}

/**
 * The name and route names of a toolbar page: the screen name of `routeName`, plus `aliases`, other routes that show
 * the same screen and carry no name of their own (the public register at `/` and at `/register/:country`).
 */
export function screenPage(
  routes: readonly ScreenRoute[],
  routeName: string,
  ...aliases: string[]
): Pick<MockPage<unknown>, 'label' | 'routeNames'> {
  const route = routes.find((candidate) => candidate.name === routeName)
  const label = route?.meta?.screenName
  if (!label) throw new Error(`Mock toolbar: route ${routeName} has no screen name`)
  return { label, routeNames: [routeName, ...aliases] }
}

/** The routes that show a screen: every named route except a redirect or a hop. */
export function screenRoutes(routes: readonly ScreenRoute[]): ScreenRoute[] {
  return routes.filter((route) => typeof route.name === 'string' && !route.redirect && !route.meta?.hop)
}

/** The names of the screen routes that no toolbar page lists, in route-table order. */
export function screensMissingFromToolbar<S>(routes: readonly ScreenRoute[], scenarios: MockScenarios<S>): string[] {
  const listed = new Set(scenarios.phases.flatMap((phase) => phase.pages.flatMap((page) => page.routeNames)))
  return screenRoutes(routes)
    .map((route) => route.name as string)
    .filter((name) => !listed.has(name))
}

/** Every screen name that more than one route carries. */
export function duplicateScreenNames(routes: readonly ScreenRoute[]): string[] {
  const names = routes.flatMap((route) => (route.meta?.screenName ? [route.meta.screenName] : []))
  return [...new Set(names.filter((name, index) => names.indexOf(name) !== index))]
}
