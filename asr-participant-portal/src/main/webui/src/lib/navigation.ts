/**
 * A real FULL-PAGE browser navigation (window.location), as opposed to an
 * in-SPA vue-router push. The eHerkenning step-up (COMP-262/COMP-261) must
 * leave the SPA entirely so the BFF's OIDC idp_link dance owns the whole page:
 * a fetch/XHR could not follow the cross-origin Keycloak redirects, and a
 * router push would keep the SPA mounted. Isolated behind this one-line seam so
 * components trigger it uniformly and tests can observe the navigation, which
 * jsdom itself does not implement (mirrors `auth.reauthenticate`).
 */
export function fullPageNavigate(url: string): void {
  window.location.assign(url)
}
