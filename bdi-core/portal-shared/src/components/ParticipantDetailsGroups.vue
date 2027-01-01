<script setup lang="ts">
import type { ProfileSection } from '../views/participant/profileRows'

/**
 * The Details tab's General/Address/Other groups, one bordered inner card per
 * section: a bold title over undivided label/value rows. Shared by the
 * participant's own profile and the admin Participant detail so the two screens
 * draw the same facts the same way (design/admin-portal 2026-09-21); the
 * sections themselves come from `basicsSections`.
 */
defineProps<{ sections: ProfileSection[] }>()
</script>

<template>
  <section
    v-for="section in sections"
    :key="section.key"
    data-testid="participant-basics-section"
    :data-section-key="section.key"
    class="rounded-card border border-line px-5 py-[14px]"
  >
    <h3 class="pb-1 text-[14px] font-semibold text-ink">
      {{ section.title }}
    </h3>
    <dl>
      <div
        v-for="row in section.rows"
        :key="row.key"
        data-testid="participant-basics-row"
        class="flex flex-col gap-1 py-[12px] text-[13.5px] desktop:grid desktop:grid-cols-[190px_minmax(0,1fr)] desktop:items-baseline desktop:gap-5"
      >
        <dt class="shrink-0 text-[13px] text-ink-muted">{{ row.label }}</dt>
        <dd class="font-medium text-ink">{{ row.value || '—' }}</dd>
      </div>
    </dl>
  </section>
</template>
