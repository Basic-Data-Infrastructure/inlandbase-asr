{{/* Labels every object carries. Selectors and pod labels never use them. */}}
{{- define "bdi-asr.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service | quote }}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end }}

{{/* Public hosts. */}}
{{- define "bdi-asr.host" -}}
asr.{{ .Values.domainLabel }}.inlandbase.com
{{- end }}
{{- define "bdi-asr.adminHost" -}}
asr-admin.{{ .Values.domainLabel }}.inlandbase.com
{{- end }}
{{- define "bdi-asr.idHost" -}}
id.{{ .Values.domainLabel }}.inlandbase.com
{{- end }}

{{/*
The image and imagePullPolicy lines of one container; takes repository, tag and digest.
A digest (with or without a sha256: prefix) renders repo@sha256:<digest> with IfNotPresent
(the reference is immutable); without one it renders repo:tag with Always (the tag moves).
*/}}
{{- define "bdi-asr.image" -}}
{{- $hex := trimPrefix "sha256:" (default "" .digest) -}}
{{- if and $hex (not (regexMatch "^[0-9a-f]{64}$" $hex)) -}}
{{- fail (printf "image digest must be 64 hex characters, optionally prefixed sha256: (got %q)" .digest) -}}
{{- end -}}
{{- if $hex -}}
image: {{ printf "%s@sha256:%s" .repository $hex | quote }}
imagePullPolicy: IfNotPresent
{{- else -}}
image: {{ printf "%s:%s" .repository .tag | quote }}
imagePullPolicy: Always
{{- end -}}
{{- end }}

{{/*
The image and imagePullPolicy lines of one of the chart's images; takes the root context as
"root" and the image's key in images, imageTags and imageDigests as "key". Its tag is
imageTags.<key>, or imageTag when that is empty; its digest, when set, overrides both.
The published chart names no default image (scripts/publish/stamp-charts.sh --clear-images), so
an empty repository, or an empty tag without a digest, fails the render, naming the value to set.
*/}}
{{- define "bdi-asr.imageOf" -}}
{{- $v := .root.Values -}}
{{- /* A map set to null is absent to Helm; index of nil would fail without naming the value. */ -}}
{{- $repository := index ($v.images | default dict) .key | default "" -}}
{{- /* Each tag as a string first: --set reads 0 as an integer, which default would take for empty. */ -}}
{{- $own := index ($v.imageTags | default dict) .key -}}
{{- /* A values file reads an unquoted number as a float, which can lose the tag: 1.10 is 1.1. */ -}}
{{- if kindIs "float64" $own -}}
{{- fail (printf "imageTags.%s is the number %v: quote it, a tag is a string" .key $own) -}}
{{- end -}}
{{- if kindIs "float64" $v.imageTag -}}
{{- fail (printf "imageTag is the number %v: quote it, a tag is a string" $v.imageTag) -}}
{{- end -}}
{{- $own = ternary "" (toString $own) (kindIs "invalid" $own) -}}
{{- $shared := ternary "" (toString $v.imageTag) (kindIs "invalid" $v.imageTag) -}}
{{- $tag := ternary $own $shared (ne $own "") -}}
{{- $digest := index ($v.imageDigests | default dict) .key | default "" -}}
{{- if not $repository -}}
{{- fail (printf "images.%s is empty: set it to the repository of the image to run; this chart names no default image" .key) -}}
{{- end -}}
{{- if and (not $tag) (not $digest) -}}
{{- fail (printf "imageTag is empty: set it, or imageTags.%s or imageDigests.%s, to the image of images.%s to run; this chart names no default tag" .key .key .key) -}}
{{- end -}}
{{- include "bdi-asr.image" (dict "repository" $repository "tag" $tag "digest" $digest) }}
{{- end }}

{{/*
The image and imagePullPolicy lines of the backend image. The ctn-asr-api container and the
liquibase-update container both render it, so the two run one reference.
*/}}
{{- define "bdi-asr.apiImage" -}}
{{- include "bdi-asr.imageOf" (dict "root" . "key" "api") }}
{{- end }}

{{/*
Where the migration runs: "job" (the pre-install/pre-upgrade hook Job) or "initContainer" (the
liquibase-update init container of ctn-asr-api). Any other value fails the render.
*/}}
{{- define "bdi-asr.migrationMode" -}}
{{- $mode := .Values.migrations.mode | default "job" -}}
{{- if not (has $mode (list "job" "initContainer")) -}}
{{- fail (printf "migrations.mode must be job or initContainer (got %q)" $mode) -}}
{{- end -}}
{{- $mode -}}
{{- end }}

{{/*
The labels ctn-asr-api's Deployment selects on and its Service selects by: the name, plus
app.kubernetes.io/version when apiSelectorVersion is set.
*/}}
{{- define "bdi-asr.apiSelectorLabels" -}}
app.kubernetes.io/name: ctn-asr-api
{{- with .Values.apiSelectorVersion }}
app.kubernetes.io/version: {{ . | quote }}
{{- end }}
{{- end }}

{{/*
The liquibase-update container: the backend image in Quarkus init-and-exit mode with the
ctn-asr-db-migration Secret's credentials. The migration Job and the init container both
render it, so the two modes run one command.
*/}}
{{- define "bdi-asr.migrationContainer" -}}
- name: liquibase-update
  {{- include "bdi-asr.apiImage" . | nindent 2 }}
  {{- include "bdi-asr.containerSecurityContext" . | nindent 2 }}
  {{- include "bdi-asr.tmpMount" . | nindent 2 }}
  env:
    - name: ASR_ADMIN_REALM_ADMIN_CLIENT_CLIENT_SECRET
      value: unused-during-migration
    - name: ASR_ONBOARDING_PARTICIPANT_PORTAL_BASE_URI
      value: http://unused-during-migration.invalid
    {{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_DATASOURCE_PASSWORD" "secret" "ctn-asr-db-migration" "key" "password") | nindent 4 }}
    {{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_DATASOURCE_USERNAME" "secret" "ctn-asr-db-migration" "key" "username") | nindent 4 }}
    {{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_DATASOURCE_JDBC_URL" "secret" "ctn-asr-db-migration" "key" "jdbc-url") | nindent 4 }}
    - name: QUARKUS_LIQUIBASE_MIGRATE_AT_START
      value: "true"
    - name: QUARKUS_INIT_AND_EXIT
      value: "true"
    {{- with .Values.migrations.contexts }}
    - name: QUARKUS_LIQUIBASE_CONTEXTS
      value: {{ . | quote }}
    {{- end }}
    - name: JAVA_MAX_MEM_RATIO
      value: {{ .Values.migrations.javaMaxMemRatio | quote }}
    {{- include "bdi-asr.javaToolOptionsEnv" . | nindent 4 }}
  resources:
    {{- toYaml .Values.migrations.resources | nindent 4 }}
{{- end }}

{{/* JDBC URL of the asr database. */}}
{{- define "bdi-asr.dbUrl" -}}
jdbc:postgresql://{{ .Values.database.host }}:5432/{{ .Values.database.name }}?sslmode=require
{{- end }}

{{/* One env entry read from a Secret key; takes name, secret and key. */}}
{{- define "bdi-asr.secretEnv" -}}
- name: {{ .name }}
  valueFrom:
    secretKeyRef:
      name: {{ .secret }}
      key: {{ .key }}
{{- end }}

{{/* The pod securityContext of every workload; the image user (UID 185) comes from values. */}}
{{- define "bdi-asr.podSecurityContext" -}}
securityContext:
  {{- toYaml .Values.securityContext.pod | nindent 2 }}
{{- end }}

{{/* The container securityContext of every container. */}}
{{- define "bdi-asr.containerSecurityContext" -}}
securityContext:
  {{- toYaml .Values.securityContext.container | nindent 2 }}
{{- end }}

{{/*
The /tmp volume mount and the emptyDir behind it; the JVM writes its Vert.x cache there.
tmpMount goes under a container and tmpVolume under its pod: include them as a pair.
*/}}
{{- define "bdi-asr.tmpMount" -}}
volumeMounts:
  - name: tmp
    mountPath: /tmp
{{- end }}
{{- define "bdi-asr.tmpVolume" -}}
volumes:
  - name: tmp
    emptyDir: {}
{{- end }}

{{/*
The extra env entries of one container, as a YAML list; takes container (its name), own (the
chart's own env of that container, as rendered) and extra (the entries from values). An entry
whose name the chart's own env already sets fails the render, naming the variable and the
container: Kubernetes keeps the last of two entries with one name, so the extra entry would
silently replace the chart's. Two extra entries with one name fail the render the same way.
*/}}
{{- define "bdi-asr.extraEnv" -}}
{{- $own := list -}}
{{- range fromYamlArray .own -}}
{{- $own = append $own .name -}}
{{- end -}}
{{- $seen := list -}}
{{- range .extra -}}
{{- if has .name $own -}}
{{- fail (printf "extra env %s of container %s is an env name the chart already sets there" .name $.container) -}}
{{- end -}}
{{- if has .name $seen -}}
{{- fail (printf "extra env %s of container %s is set twice in the extra env" .name $.container) -}}
{{- end -}}
{{- $seen = append $seen .name -}}
{{- end -}}
{{- toYaml .extra -}}
{{- end }}

{{/*
Mitigation for CVE-2026-114938 ("Java4Shell"), remove once the base image ships a fixed JDK:
  https://nvd.nist.gov/vuln/detail/cve-2026-114938
  https://thehackernews.com/2026/11/java4shell-cve-2026-114938-enables-pre.html
UseAVX is an x86-only flag: on the arm64 nodes an unrecognised -XX option stops the JVM from
starting, so IgnoreUnrecognizedVMOptions comes first. UseBASE64Intrinsics exists on both.
*/}}
{{- define "bdi-asr.javaToolOptionsEnv" -}}
- name: JAVA_TOOL_OPTIONS
  value: "-XX:+IgnoreUnrecognizedVMOptions -XX:-UseBASE64Intrinsics -XX:UseAVX=2"
{{- end }}

{{/* The chart's own env of the ctn-asr-api container. */}}
{{- define "bdi-asr.apiEnv" -}}
{{ include "bdi-asr.javaToolOptionsEnv" . }}
- name: JAVA_MAX_MEM_RATIO
  value: "50"
{{- if .Values.eherkenning.tokenPublicKeyLocation }}
- name: EHERKENNING_TOKEN_PUBLIC_KEY_LOCATION
  value: {{ .Values.eherkenning.tokenPublicKeyLocation | quote }}
{{- end }}
{{- if .Values.eherkenning.trustOwnRealm }}
- name: EHERKENNING_TOKEN_TRUST_OWN_REALM
  value: "true"
{{- end }}
- name: KVK_API_BASE_URL
  value: {{ .Values.kvk.baseUrl | quote }}
{{- if .Values.registerCredentials.enabled }}
{{- include "bdi-asr.secretEnv" (dict "name" "KVK_API_KEY" "secret" "asr-register-credentials" "key" "kvk-api-key") | nindent 0 }}
{{- include "bdi-asr.secretEnv" (dict "name" "CBE_KBODATA_TOKEN" "secret" "asr-register-credentials" "key" "kbodata-token") | nindent 0 }}
{{- else }}
- name: KVK_API_KEY
  value: {{ .Values.kvk.apiKey | quote }}
{{- end }}
- name: ASR_ONBOARDING_PARTICIPANT_PORTAL_BASE_URI
  value: "https://{{ include "bdi-asr.host" . }}"
{{- if not (regexMatch "^[^<>]*[^<>\\s][^<>]*<[^<>]+@[^<>]+>\\s*$" (.Values.mailFrom | default "")) }}
{{- fail (printf "mailFrom must be \"Display Name <address>\" (got %q)" (.Values.mailFrom | default "")) }}
{{- end }}
- name: ASR_MAIL_FROM
  value: {{ .Values.mailFrom | quote }}
- name: QUARKUS_MAILER_HOST
  value: mailpit.{{ .Values.mailpitNamespace }}.svc
- name: QUARKUS_MAILER_PORT
  value: "1025"
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_MAILER_USERNAME" "secret" "asr-mailpit-smtp" "key" "username") | nindent 0 }}
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_MAILER_PASSWORD" "secret" "asr-mailpit-smtp" "key" "password") | nindent 0 }}
- name: QUARKUS_OIDC_AUTH_SERVER_URL
  value: "https://{{ include "bdi-asr.idHost" . }}/realms/asr-participant"
- name: QUARKUS_OIDC_CLIENT_ID
  value: quarkus-app
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_OIDC_CREDENTIALS_SECRET" "secret" "asr-keycloak-clients" "key" "quarkus-app") | nindent 0 }}
- name: QUARKUS_KEYCLOAK_ADMIN_CLIENT_SERVER_URL
  value: "http://keycloak.{{ .Values.keycloakNamespace }}.svc:8080"
- name: QUARKUS_KEYCLOAK_ADMIN_CLIENT_REALM
  value: asr-participant
- name: QUARKUS_KEYCLOAK_ADMIN_CLIENT_CLIENT_ID
  value: asr-service-admin
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_KEYCLOAK_ADMIN_CLIENT_CLIENT_SECRET" "secret" "asr-keycloak-clients" "key" "asr-service-admin") | nindent 0 }}
- name: QUARKUS_KEYCLOAK_ADMIN_CLIENT_GRANT_TYPE
  value: CLIENT_CREDENTIALS
- name: QUARKUS_OIDC_ADMIN_AUTH_SERVER_URL
  value: "https://{{ include "bdi-asr.idHost" . }}/realms/asr-admin"
{{- include "bdi-asr.secretEnv" (dict "name" "ASR_ADMIN_REALM_ADMIN_CLIENT_CLIENT_SECRET" "secret" "asr-keycloak-clients" "key" "asr-admin-realm-service-admin") | nindent 0 }}
- name: KUBERNETES_NAMESPACE
  valueFrom:
    fieldRef:
      fieldPath: metadata.namespace
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_DATASOURCE_PASSWORD" "secret" "ctn-asr-db-runtime" "key" "password") | nindent 0 }}
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_DATASOURCE_USERNAME" "secret" "ctn-asr-db-runtime" "key" "username") | nindent 0 }}
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_DATASOURCE_JDBC_URL" "secret" "ctn-asr-db-runtime" "key" "jdbc-url") | nindent 0 }}
{{- end }}

{{/* The chart's own env of the asr-admin-portal container. */}}
{{- define "bdi-asr.adminPortalEnv" -}}
{{ include "bdi-asr.javaToolOptionsEnv" . }}
- name: JAVA_MAX_MEM_RATIO
  value: "35"
- name: QUARKUS_OIDC_AUTH_SERVER_URL
  value: "https://{{ include "bdi-asr.idHost" . }}/realms/asr-admin"
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_OIDC_CREDENTIALS_SECRET" "secret" "asr-keycloak-clients" "key" "asr-admin-portal") | nindent 0 }}
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_OIDC_TOKEN_STATE_MANAGER_ENCRYPTION_SECRET" "secret" "asr-keycloak-clients" "key" "asr-admin-portal-token-state-key") | nindent 0 }}
- name: QUARKUS_HTTP_PROXY_PROXY_ADDRESS_FORWARDING
  value: "true"
- name: QUARKUS_HTTP_PROXY_ENABLE_FORWARDED_HOST
  value: "true"
- name: PORTAL_ALLOWED_ORIGINS
  value: "https://{{ include "bdi-asr.adminHost" . }}"
- name: ASR_SERVICE_API_URL
  value: http://ctn-asr-api
{{- end }}

{{/*
The images the smoke Job expects the pods to run, one "<app label> <64 hex digest>" per line.
An image without a digest in imageDigests fails the render, naming the key: with no digest the
Job would have nothing to compare the running pods against.
*/}}
{{- define "bdi-asr.smokeImages" -}}
{{- $out := list -}}
{{- range $key, $app := dict "api" "ctn-asr-api" "participantPortal" "asr-frontend" "adminPortal" "asr-admin-portal" -}}
{{- $hex := trimPrefix "sha256:" (default "" (index ($.Values.imageDigests | default dict) $key)) -}}
{{- if not $hex -}}
{{- fail (printf "smoke.enabled needs imageDigests.%s: the smoke Job compares the running pods against it" $key) -}}
{{- end -}}
{{- $out = append $out (printf "%s %s" $app $hex) -}}
{{- end -}}
{{- join "\n" $out -}}
{{- end }}

{{/* The chart's own env of the asr-frontend container. */}}
{{- define "bdi-asr.participantPortalEnv" -}}
{{ include "bdi-asr.javaToolOptionsEnv" . }}
- name: JAVA_MAX_MEM_RATIO
  value: "35"
- name: QUARKUS_OIDC_AUTH_SERVER_URL
  value: "https://{{ include "bdi-asr.idHost" . }}/realms/asr-participant"
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_OIDC_CREDENTIALS_SECRET" "secret" "asr-keycloak-clients" "key" "asr-frontend") | nindent 0 }}
{{- include "bdi-asr.secretEnv" (dict "name" "QUARKUS_OIDC_TOKEN_STATE_MANAGER_ENCRYPTION_SECRET" "secret" "asr-keycloak-clients" "key" "asr-frontend-token-state-key") | nindent 0 }}
- name: QUARKUS_HTTP_PROXY_PROXY_ADDRESS_FORWARDING
  value: "true"
- name: QUARKUS_HTTP_PROXY_ENABLE_FORWARDED_HOST
  value: "true"
- name: PORTAL_ALLOWED_ORIGINS
  value: "https://{{ include "bdi-asr.host" . }}"
- name: ASR_SERVICE_API_URL
  value: http://ctn-asr-api
{{- end }}
