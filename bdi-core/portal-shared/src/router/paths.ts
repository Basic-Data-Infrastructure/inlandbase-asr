/**
 * Route paths that code outside the router has to name. Kept in its own module
 * with no imports so the data and auth layers can reach them without pulling in
 * the route table, which imports every view.
 */

/** The terminal screen for a navigation or session failure the SPA cannot recover from. */
export const APP_ERROR_PATH = '/error'
