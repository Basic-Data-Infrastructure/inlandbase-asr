# Required: -Pimages passes keycloak.version from the root pom, release.sh its KC_VERSION.
# No default and no bash-style default expansion in FROM: the ACR dependency scanner rejects it.
ARG KC_VERSION
#---------------------------------------------------
# The assets and builder stages produce architecture-independent files (jars, `kc.sh build` output),
# so they run once on the build host and never under emulation, whatever --platform asks for.
FROM --platform=$BUILDPLATFORM scratch AS assets

# 1000:0 == keycloak:root
COPY --chown=1000:0 assets .


FROM --platform=$BUILDPLATFORM quay.io/keycloak/keycloak:${KC_VERSION} AS builder

# Enable health and metrics support (mirror all changes to final build step!)
ENV KC_HEALTH_ENABLED=true
ENV KC_METRICS_ENABLED=true
ENV KC_EVENT_METRICS_USER_ENABLED=true
ENV KC_EVENT_METRICS_USER_TAGS=realm,clientId
ENV KC_DB=postgres

COPY --from=assets password-blacklists/* /opt/keycloak/data/password-blacklists/
COPY --from=assets providers/external-claims-mapper-*.jar /opt/keycloak/providers/
COPY --from=assets providers/keycloak-magic-link-*.jar /opt/keycloak/providers/
COPY --from=assets providers/kc-reset-credentials-user-by-id.jar /opt/keycloak/providers/

WORKDIR /opt/keycloak
# Work-around for https://github.com/keycloak/keycloak/issues/41268  -- should have been fixed with KC 26.3.3, but seems necessary still
RUN touch -m --date=@1743465600 /opt/keycloak/providers/*
RUN /opt/keycloak/bin/kc.sh build


#---------------------------------------------------
FROM quay.io/keycloak/keycloak:${KC_VERSION} AS bdi-base
COPY --from=builder /opt/keycloak/ /opt/keycloak/
COPY --from=assets providers/external-claims-mapper-*.jar /opt/keycloak/providers/
COPY --from=assets providers/keycloak-magic-link-*.jar /opt/keycloak/providers/
COPY --from=assets providers/kc-reset-credentials-user-by-id.jar /opt/keycloak/providers/
# Work-around for https://github.com/keycloak/keycloak/issues/41268 -- should have been fixed with KC 26.3.3, but seems necessary still
RUN touch -m --date=@1743465600 /opt/keycloak/providers/*

# Enable health and metrics support
ENV KC_HEALTH_ENABLED=true
ENV KC_METRICS_ENABLED=true
ENV KC_EVENT_METRICS_USER_ENABLED=true
ENV KC_EVENT_METRICS_USER_TAGS=realm,clientId
ENV KC_DB=postgres

# The git revision this image was built from; keycloak/build-image.sh and release.sh pass it as
# --build-arg VCS_REF ("<sha>-dirty" for a working tree with uncommitted changes). Any other build says "unknown".
ARG VCS_REF=unknown
LABEL org.opencontainers.image.revision=$VCS_REF

ENTRYPOINT ["/opt/keycloak/bin/kc.sh", \
        "start" \
      ,"--spi-theme-static-max-age=-1"\
      ,"--spi-theme-cache-themes=false"\
      ,"--spi-theme-cache-templates=false"\
        ]


# The generic base deliberately has no association theme. Keep this final stage as the default so
# existing release builds still produce the CTN image with the same tag.
FROM bdi-base AS ctn
COPY --from=assets providers/keycloak-theme-for-kc-all-other-versions.jar /opt/keycloak/providers/
# Work-around for https://github.com/keycloak/keycloak/issues/41268 -- should have been fixed with KC 26.3.3, but seems necessary still
RUN touch -m --date=@1743465600 /opt/keycloak/providers/keycloak-theme-for-kc-all-other-versions.jar \
    && /opt/keycloak/bin/kc.sh build
