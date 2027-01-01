<script setup lang="ts">
import { useI18n } from 'vue-i18n'

import { appVersions, type AppVersions } from '../lib/appVersions'

/**
 * The frontend and backend version as plain text, for the account menu and the error pages. A version that is not
 * known is left out: an error page may be there because the backend does not answer.
 */
const { versions = appVersions } = defineProps<{ versions?: AppVersions }>()

const { t } = useI18n()
</script>

<template>
  <div
    v-if="versions.frontend || versions.backend"
    data-testid="app-versions"
    class="flex flex-wrap gap-x-4 gap-y-0.5 text-note text-ink-muted"
  >
    <span v-if="versions.frontend" class="min-w-0 break-words">{{ t('appVersions.frontend') }} {{ versions.frontend }}</span>
    <span v-if="versions.backend" class="min-w-0 break-words">{{ t('appVersions.backend') }} {{ versions.backend }}</span>
  </div>
</template>
