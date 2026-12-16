# @basic-data-infrastructure/admin-portal

This package owns reusable admin views, components, stores, composables, helper
libraries, and the standard route table. An association supplies its
association-specific request-intake screen,
error view, error URL, and error-brand translation key when it composes the
routes; the package does not import an association's application, copy, or
theme.

Consumers install `@basic-data-infrastructure/admin-portal` alongside `@basic-data-infrastructure/core-ui`,
Vue, Vue Router, Pinia, Vue I18n, and PrimeVue, then call `createAdminPortalRoutes` from
`@basic-data-infrastructure/admin-portal/routes`. Association-specific page implementations remain in
the consuming portal assembly and are passed into that factory. The package source
uses the local-first `@/` overlay: app-specific overrides resolve first,
followed by this package and then `@basic-data-infrastructure/core-ui`.

An association portal developed beside this package may use a local `file:` dependency for
development. Validate the package by building the consumer against an
`npm pack` tarball, not only against the source directory link.