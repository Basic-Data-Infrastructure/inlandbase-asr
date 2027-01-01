{{/* Labels every object carries. Selectors and pod labels never use them. */}}
{{- define "bdi-keycloak.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service | quote }}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end }}

{{/* The labels of the Keycloak pods and of the objects that select them. */}}
{{- define "bdi-keycloak.appLabels" -}}
app.kubernetes.io/name: keycloak
app.kubernetes.io/part-of: platform
{{- end }}

{{/* Public host name. */}}
{{- define "bdi-keycloak.host" -}}
id.{{ .Values.domainLabel }}.inlandbase.com
{{- end }}

{{/*
The admin console's private host on the internal ingress; fails the render, naming the value,
when adminConsole.internalIngress is on without it.
*/}}
{{- define "bdi-keycloak.internalHost" -}}
{{- required "adminConsole.internalHost is required when adminConsole.internalIngress is true: the admin console's private host, a name that resolves only inside the VPN" .Values.adminConsole.internalHost -}}
{{- end }}

{{/* JDBC URL shared by the Deployment and the master-users Job: both name one database. */}}
{{- define "bdi-keycloak.dbUrl" -}}
jdbc:postgresql://{{ .Values.database.host }}:5432/{{ .Values.database.name }}?sslmode=require
{{- end }}

{{/*
The Keycloak digest, without the sha256: prefix; fails the render unless it is 64 hex characters.
Both `sha256:<hex>` and bare `<hex>` are accepted. Empty when no digest is set.
*/}}
{{- define "bdi-keycloak.digest" -}}
{{- with .Values.image.digest -}}
{{- $hex := trimPrefix "sha256:" . -}}
{{- if not (regexMatch "^[0-9a-f]{64}$" $hex) -}}
{{- fail (printf "image.digest must be 64 hex characters, optionally prefixed sha256: (got %q)" .) -}}
{{- end -}}
{{- $hex -}}
{{- end -}}
{{- end }}

{{/*
The image reference of a Keycloak container (Deployment and master-users Job): repo@sha256:<digest>
when a digest is set, else repo:tag.
*/}}
{{- define "bdi-keycloak.image" -}}
{{- $digest := include "bdi-keycloak.digest" . -}}
{{- if $digest -}}
{{ .Values.image.repository }}@sha256:{{ $digest }}
{{- else -}}
{{ .Values.image.repository }}:{{ .Values.image.tag }}
{{- end -}}
{{- end }}

{{/* IfNotPresent for a digest reference (immutable), Always for a tag (it moves). */}}
{{- define "bdi-keycloak.imagePullPolicy" -}}
{{- if include "bdi-keycloak.digest" . -}}IfNotPresent{{- else -}}Always{{- end -}}
{{- end }}

{{/* The pod securityContext of every workload; the image user (UID 1000) comes from values. */}}
{{- define "bdi-keycloak.podSecurityContext" -}}
securityContext:
  {{- toYaml .Values.securityContext.pod | nindent 2 }}
{{- end }}

{{/* The container securityContext of every container. */}}
{{- define "bdi-keycloak.containerSecurityContext" -}}
securityContext:
  {{- toYaml .Values.securityContext.container | nindent 2 }}
{{- end }}

{{/*
The extra env entries of one container, as a YAML list; takes container (its name), own (the
chart's own env of that container, as rendered) and extra (the entries from values). An entry
whose name the chart's own env already sets fails the render, naming the variable and the
container: Kubernetes keeps the last of two entries with one name, so one of the two values
would silently be lost. Two extra entries with one name fail the render the same way.
*/}}
{{- define "bdi-keycloak.extraEnv" -}}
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

{{/* KC_LOG_LEVEL when logLevel is set: the Keycloak container's first env entry, ahead of extraEnv. */}}
{{- define "bdi-keycloak.logLevelEnv" -}}
{{- with .Values.logLevel -}}
- name: KC_LOG_LEVEL
  value: {{ . | quote }}
{{- end -}}
{{- end }}

{{/*
Mitigation for CVE-2026-114938 ("Java4Shell"), remove once the base image ships a fixed JDK:
  https://nvd.nist.gov/vuln/detail/cve-2026-114938
  https://thehackernews.com/2026/11/java4shell-cve-2026-114938-enables-pre.html
UseAVX is an x86-only flag: on the arm64 nodes an unrecognised -XX option stops the JVM from
starting, so IgnoreUnrecognizedVMOptions comes first. UseBASE64Intrinsics exists on both.
*/}}
{{- define "bdi-keycloak.javaToolOptionsEnv" -}}
- name: JAVA_TOOL_OPTIONS
  value: "-XX:+IgnoreUnrecognizedVMOptions -XX:-UseBASE64Intrinsics -XX:UseAVX=2"
{{- end }}

{{/* The chart's own env of the Keycloak container after extraEnv. */}}
{{- define "bdi-keycloak.env" -}}
{{ include "bdi-keycloak.javaToolOptionsEnv" . }}
# DB: private-access Flexible Server. KC_DB=postgres is baked into the image.
- name: KC_DB_URL
  value: {{ include "bdi-keycloak.dbUrl" . | quote }}
- name: KC_DB_USERNAME
  valueFrom:
    secretKeyRef:
      name: keycloak-db
      key: username
- name: KC_DB_PASSWORD
  valueFrom:
    secretKeyRef:
      name: keycloak-db
      key: password
# Public browser-facing hostname, so tokens carry a stable issuer. The
# back-channel stays dynamic so in-cluster clients can reach Keycloak on the
# service DNS name. HTTP is terminated by the proxy.
- name: KC_HOSTNAME
  value: https://{{ include "bdi-keycloak.host" . }}
{{- if .Values.adminConsole.internalIngress }}
# The admin console builds its own links and redirects from this host, the internal Ingress's;
# tokens keep the public issuer above.
- name: KC_HOSTNAME_ADMIN
  value: https://{{ include "bdi-keycloak.internalHost" . }}
{{- end }}
- name: KC_HOSTNAME_STRICT
  value: "false"
- name: KC_HOSTNAME_BACKCHANNEL_DYNAMIC
  value: "true"
- name: KC_HTTP_ENABLED
  value: "true"
- name: KC_PROXY_HEADERS
  value: xforwarded
{{- with .Values.proxyTrustedAddresses }}
# Keycloak honours the X-Forwarded-* headers only from these peers, the ingress controllers.
- name: KC_PROXY_TRUSTED_ADDRESSES
  value: {{ . | quote }}
{{- end }}
# In a pod Keycloak merges the service-account CA into a truststore file it writes
# under /opt/keycloak/data, which is read-only. Nothing Keycloak calls presents a
# certificate from that CA: it does not use the Kubernetes API, its in-cluster calls
# (SMTP, the asr backend) are plain, and its HTTPS peers have public certificates.
# So the CA stays out and Keycloak keeps the JVM's default truststore.
- name: KC_TRUSTSTORE_KUBERNETES_ENABLED
  value: "false"
# Outbound HTTP timeouts of Keycloak's shared HttpClient SPI, which the
# external-claims-mapper's SimpleHttp call rides on. The mapper sets no
# timeout of its own, so without these the OS TCP connect budget governs and an
# unreachable remoteEndpoint stalls a token request for about 70s before the
# claim goes missing. The connect timeout key is
# `establish-connection-timeout-millis`; the SPI accepts any key, so a
# misspelling is silently ignored. It only takes effect below the
# connection-request timeout, which is therefore set too. socket-timeout bounds
# a peer that accepts and then goes quiet. Retries default to 0.
- name: KC_SPI_CONNECTIONS_HTTP_CLIENT_DEFAULT_ESTABLISH_CONNECTION_TIMEOUT_MILLIS
  value: "1000"
- name: KC_SPI_CONNECTIONS_HTTP_CLIENT_DEFAULT_CONNECTION_REQUEST_TIMEOUT_MILLIS
  value: "2000"
- name: KC_SPI_CONNECTIONS_HTTP_CLIENT_DEFAULT_SOCKET_TIMEOUT_MILLIS
  value: "3000"
- name: KC_BOOTSTRAP_ADMIN_USERNAME
  valueFrom:
    secretKeyRef:
      name: keycloak-admin
      key: username
- name: KC_BOOTSTRAP_ADMIN_PASSWORD
  valueFrom:
    secretKeyRef:
      name: keycloak-admin
      key: password
# Substituted into the imported realm JSON's ${...} placeholders on a fresh
# --import-realm, so a rebuilt environment does not come back up with a
# literal "secret" on confidential clients. No effect on an existing realm.
- name: ASR_SERVICE_ADMIN_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: asr-service-admin
- name: QUARKUS_APP_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: quarkus-app
- name: EXTERNAL_CLAIMS_MAPPER_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: external-claims-mapper
- name: ASR_FRONTEND_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: asr-frontend
# The Admin Realm's confidential clients.
- name: ASR_ADMIN_PORTAL_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: asr-admin-portal
- name: ASR_ADMIN_REALM_SERVICE_ADMIN_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: asr-admin-realm-service-admin
# The demo system clients in the asr-participant realm.
- name: DEMO_SYSTEM_E01_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: demo-system-e01
- name: DEMO_SYSTEM_E02_CLIENT_SECRET
  valueFrom:
    secretKeyRef:
      name: keycloak-client-secrets
      key: demo-system-e02
# Substituted into smtpServer.from/fromDisplayName: mailFrom ("Display Name <address>") split in two.
# The address is read from inside the angle brackets: the display name may itself contain an '@'.
{{- if not (regexMatch "^[^<>]*[^<>\\s][^<>]*<[^<>]+@[^<>]+>\\s*$" .Values.mailFrom) }}
{{- fail (printf "mailFrom must be \"Display Name <address>\" (got %q)" .Values.mailFrom) }}
{{- end }}
- name: ASR_MAIL_FROM_ADDRESS
  value: {{ regexReplaceAll "^.*<([^<>]+)>\\s*$" .Values.mailFrom "${1}" | trim | quote }}
- name: ASR_MAIL_FROM_NAME
  value: {{ regexReplaceAll "\\s*<[^>]*>\\s*$" .Values.mailFrom "" | trim | quote }}
# Substituted into smtpServer.user/password; Mailpit requires SMTP auth.
- name: MAILPIT_SMTP_USER
  valueFrom:
    secretKeyRef:
      name: mailpit-smtp-credentials
      key: username
- name: MAILPIT_SMTP_PASSWORD
  valueFrom:
    secretKeyRef:
      name: mailpit-smtp-credentials
      key: password
{{- end }}

{{/*
The realm files the chart ships, as a JSON list of file names in name order: every
realms.<file name> not named in excludeRealms. The realms ConfigMap and the smoke Job's realm
list both select their realms through it.
*/}}
{{- define "bdi-keycloak.realmFileNames" -}}
{{- $names := list }}
{{- range $name, $content := .Values.realms }}
{{- if not (has $name $.Values.excludeRealms) }}
{{- $names = append $names $name }}
{{- end }}
{{- end }}
{{- toJson $names }}
{{- end }}

{{/*
The data block of the realms ConfigMap: every realm file bdi-keycloak.realmFileNames selects.
The ConfigMap renders it, and the pod template's checksum/realms hashes it, so the pod rolls on
a change to the realm files and to nothing else, not on a label or chart version change.
*/}}
{{- define "bdi-keycloak.realmsData" -}}
{{- $files := dict }}
{{- range $name := fromJsonArray (include "bdi-keycloak.realmFileNames" .) }}
{{- $_ := set $files $name (index $.Values.realms $name) }}
{{- end }}
{{- if $files -}}
data:
  {{- range $name, $content := $files }}
  {{ $name | quote }}: {{ $content | toJson }}
  {{- end }}
{{- end }}
{{- end }}

{{/*
The realms the smoke Job checks besides master, space-separated: the .realm field of every realm
file the realms ConfigMap ships (bdi-keycloak.realmFileNames). A file without one fails the
render, naming it.
*/}}
{{- define "bdi-keycloak.smokeRealms" -}}
{{- $realms := list }}
{{- range $name := fromJsonArray (include "bdi-keycloak.realmFileNames" .) }}
{{- $realm := (fromJson (index $.Values.realms $name)).realm }}
{{- if not $realm }}
{{- fail (printf "smoke.enabled: realms.%s has no .realm field to check" $name) }}
{{- end }}
{{- $realms = append $realms $realm }}
{{- end }}
{{- join " " $realms }}
{{- end }}
