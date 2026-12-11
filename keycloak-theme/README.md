# Provisional home of the Keycloak theme


Provisional because it might to be split off into a separate repo.

Initialized from Keycloakify: `git clone https://github.com/keycloakify/keycloakify-starter` ;
Removed VCS link back to Keycloakify origin.

## Building the theme

To build the theme and stage it for the Keycloak image (Maven installs a pinned Node and Yarn, so no
global node or yarn is needed):

```bash
./build.sh        # = ./mvnw -Pimages -pl keycloak-theme package from the repository root
```

This installs dependencies (`yarn install --frozen-lockfile --registry https://registry.npmjs.org` — no
`node_modules` required beforehand), runs `yarn build-keycloak-theme` — which type-checks and bundles the theme,
runs its unit tests (`vitest run`), and only then packages the JAR, so a red theme test fails the build — and copies
the resulting JAR to `../keycloak/docker/assets/providers/`. The JAR in `dist_keycloak/` is the build output.

`../asr-service/src/dev-services/keycloak/keycloak-login-theme.jar` is a tracked copy for DevServices.
`asr-service/testing-support/verify` reinstalls it only when the theme's entries change; commit it with the
theme change that changed it.

The Keycloak image builds the theme first:

```bash
cd .. && ./mvnw -Pimages -pl keycloak -am package
```
