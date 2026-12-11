# Provisional home of the Keycloak container build


Provisional because it might to be split off into a separate repo.

# Building the image

From the repository root, no global node or yarn needed (Maven installs pinned ones under `keycloak-theme/node`):

```shell
./mvnw -Pimages -pl keycloak-theme,keycloak package   # bdi/keycloak:<keycloak.version>-<revision>
```

This remains the CTN image build: the final image includes the CTN theme and is still the default target. To build
the generic BDI base without an association theme, select the `bdi-base` Docker target and give it a distinct local
image tag:

```shell
./mvnw -Pimages -pl keycloak -am package -DskipTests \
  -Dkc.target=bdi-base -Dkc.base.image=bdi/keycloak-base:local
```

The base image defaults to `bdi/keycloak-base:<keycloak.version>-<revision>`, separately from the CTN tag. The base
includes the generic Keycloak extensions and password blacklist. Its provider inputs are copied explicitly; missing
required provider JARs fail the image build. The CTN image derives from that base, adds the CTN theme JAR, and runs
`kc.sh build` again so Keycloak registers the theme. Core uses Keycloak's built-in themes rather than a separate
neutral Keycloakify package; Inlandbase owns `keycloak-theme/`, which a Demonstrator may copy and adapt independently.

This builds with `docker buildx` for the host architecture and loads it into the local daemon. For a multi-arch
image, push to a registry instead (needs a buildx builder on the `docker-container` driver; select it with
`BUILDX_BUILDER=<name>`):

```shell
./mvnw -Pimages -pl keycloak -am package -DskipTests \
  -Dkc.platforms=linux/amd64,linux/arm64 -Dkc.image=localhost:5000/bdi/keycloak:multiarch
```

For `bdi-base`, add `-Dkc.target=bdi-base` and set `-Dkc.base.image` to its registry tag; do not reuse the CTN
`kc.image` tag.

`-DskipTests` also skips the theme's vitest run; `-Dmaven.test.skip=true` does not, so the theme tests still run. The image carries `org.opencontainers.image.revision` (the commit,
`-dirty` with uncommitted changes).

The Keycloak version is `<keycloak.version>` in the root `pom.xml`; `KeycloakVersionPinTest` guards the DevServices pins that repeat it.

## Core realm starting templates

`core-realms/asr-participant.yaml` and `core-realms/asr-admin.yaml` are starting copies for Core, separate from the
deployed Inlandbase files in `realms/`. They retain standard ASR clients, roles and flows, select Keycloak's built-in
themes, and contain no supplied users, organizations, literal secrets or eHerkenning mappers. Keycloak may create
internal service-account users for enabled clients. Applications maintain their own complete realm files and port
updates selectively; there is no realm composition tool.

Supply the environment placeholders and credentials for the target installation before applying either template.
The external claims mapper uses `ASR_API_HOST`; SMTP credentials use `SMTP_USER` and `SMTP_PASSWORD`. Set
`QUARKUS_APP_REDIRECT_URI` to the application's specific callback, not a wildcard, and review all other redirect URIs
and mail settings. Core disables the `quarkus-app` implicit grant and parameterizes its redirect; the existing
Inlandbase settings are unchanged and tracked separately as `COMP-2119`.

# Local testing

Directory `localTest` contains a build script and docker-compose to run a test version locally.

Export a realm from command line

```shell
REALM=ctn-o
OUTFILE=realm-${REALM}.json
POD=pods/keycloak-5fd7b86cdc-2f5wb
kubectl exec -t $POD -- /opt/keycloak/bin/kc.sh export --optimized --http-management-port 9123 --log-console-level off --file /dev/stdout --realm $REALM >${REALM}
```
