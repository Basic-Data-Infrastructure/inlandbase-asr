<script setup lang="ts">
// Read at build time from the brand block itself, the same way the PrimeVue preset reads it, so this page cannot drift.
import tokensCss from '../../../../../../../bdi-core/portal-shared/src/theme/tokens.css?raw'
import { BRAND_SLOTS, brandScale } from '@/theme/brandScale'

const scale = brandScale(tokensCss)
const declared = new Map([...tokensCss.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [name!, value!.trim()]))

/** Follows var(--x) to the literal value it ends at. */
function resolve(value: string): string {
  const ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  return ref && declared.has(ref) ? resolve(declared.get(ref)!) : value
}

const roles = [
  { name: '--color-accent', use: 'buttons, links, selected items, the brand mark' },
  { name: '--color-accent-soft', use: 'selected rows and the soft accent fill' },
  { name: '--color-accent-ring', use: 'the focus ring wash' },
  { name: '--color-accent-dark', use: 'hover on a solid accent fill (participant portal, login)' },
  { name: '--color-accent-raised', use: 'hover on accent text (admin portal)' },
].map((role) => ({ ...role, value: declared.get(role.name) ?? '', resolved: resolve(declared.get(role.name) ?? '') }))

/** White text on the darker half of the scale, so every label stays readable whatever the client's colour. */
const onDark = (slot: number) => slot >= 500
</script>

<template>
  <div class="flex max-w-4xl flex-col gap-8 text-body text-ink">
    <section class="flex flex-col gap-3">
      <h2 class="text-panel-title font-semibold">Scale · --color-brand-50 … -950</h2>
      <p class="text-meta text-ink-secondary">
        PrimeVue's primary colour reads this scale. Slot 600 is the brand colour itself.
      </p>
      <ol class="grid grid-cols-11 overflow-hidden rounded-card border border-line">
        <li
          v-for="slot in BRAND_SLOTS"
          :key="slot"
          class="flex h-24 flex-col justify-end gap-0.5 p-2 font-mono text-mono-chip"
          :class="onDark(slot) ? 'text-surface' : 'text-ink'"
          :style="{ background: scale[slot] }"
        >
          <span class="font-semibold">{{ slot }}</span>
          <span>{{ scale[slot] }}</span>
        </li>
      </ol>
    </section>

    <section class="flex flex-col gap-3">
      <h2 class="text-panel-title font-semibold">Roles the screens use</h2>
      <table class="w-full border-collapse">
        <tbody>
          <tr v-for="role in roles" :key="role.name" class="border-b border-line">
            <td class="w-28 py-3 pr-4 align-middle">
              <span class="block h-10 w-20 rounded-control border border-line" :style="{ background: role.resolved }" />
            </td>
            <td class="py-3 pr-4 align-middle font-mono text-meta">{{ role.name }}</td>
            <td class="py-3 pr-4 align-middle font-mono text-meta text-ink-secondary">
              {{ role.value }}<template v-if="role.resolved !== role.value"> → {{ role.resolved }}</template>
            </td>
            <td class="py-3 align-middle text-meta text-ink-secondary">{{ role.use }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="flex flex-col gap-2 text-meta text-ink-secondary">
      <h2 class="text-panel-title font-semibold text-ink">Changing the brand for a client</h2>
      <p>
        Change the brand block in <code class="font-mono">bdi-core/portal-shared/src/theme/tokens.css</code>: all eleven slots and
        the ring and hover values beside them. The portals, PrimeVue and the Keycloak login follow on their next build.
      </p>
      <p>
        The favicons and the e-mail templates cannot read CSS, so they carry the hex themselves.
        <code class="font-mono">brandCopies.spec.ts</code> fails until each of them carries the new colour, and names the file.
      </p>
    </section>
  </div>
</template>
