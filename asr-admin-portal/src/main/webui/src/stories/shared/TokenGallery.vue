<script setup lang="ts">
import { computed } from 'vue'

// Read at build time, so the style guide shows exactly what tokens.css declares — it cannot drift.
import tokensCss from '@basic-data-infrastructure/core-ui/theme/tokens.css?raw'
// Tailwind's own steps (--radius-lg, --shadow-lg) that our roles point at; Tailwind drops the unused ones from the page.
import tailwindTheme from 'tailwindcss/theme.css?raw'

const props = defineProps<{ prefixes: string[] }>()

const parse = (css: string) =>
  [...css.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [name!, value!.trim()] as const)

const declared = new Map(parse(tokensCss))
const values = new Map([...parse(tailwindTheme), ...declared])

/** Follows var(--x) to the literal value it ends at. */
function resolve(value: string): string {
  const ref = /^var\((--[\w-]+)\)$/.exec(value)?.[1]
  return ref && values.has(ref) ? resolve(values.get(ref)!) : value
}

const tokens = computed(() =>
  [...declared]
    .filter(([name, value]) => value !== 'initial' && props.prefixes.some((p) => name.startsWith(p)))
    .map(([name, value]) => ({ name, value, resolved: resolve(value), kind: name.split('-')[2] })),
)
</script>

<template>
  <table class="w-full max-w-4xl border-collapse text-body">
    <tbody>
      <tr v-for="token in tokens" :key="token.name" class="border-b border-line">
        <td class="w-56 py-3 pr-4 align-middle">
          <span v-if="token.kind === 'color'" class="block h-10 w-20 rounded-control border border-line" :style="{ background: token.resolved }" />
          <span v-else-if="token.kind === 'radius'" class="block h-12 w-20 border border-line-strong bg-accent-soft" :style="{ borderRadius: token.resolved }" />
          <span v-else-if="token.kind === 'shadow'" class="block h-12 w-20 rounded-card bg-surface" :style="{ boxShadow: token.resolved }" />
          <span v-else-if="token.kind === 'text'" :style="{ fontSize: token.resolved }">The register</span>
          <span v-else-if="token.kind === 'font'" class="text-body-lg" :style="{ fontFamily: token.resolved }">The register 0123</span>
          <span v-else-if="token.kind === 'leading'" class="block w-48 text-note" :style="{ lineHeight: token.resolved }">Two lines of text to show the line height.</span>
          <span v-else-if="token.kind === 'tracking'" class="font-mono text-mono-overline uppercase" :style="{ letterSpacing: token.resolved }">Overline</span>
          <span v-else-if="token.resolved.endsWith('px')" class="block h-3 rounded-mark bg-accent" :style="{ width: token.resolved }" />
        </td>
        <td class="py-3 pr-4 align-middle font-mono text-meta text-ink">{{ token.name }}</td>
        <td class="py-3 align-middle font-mono text-meta text-ink-secondary">
          {{ token.value }}<template v-if="token.resolved !== token.value"> → {{ token.resolved }}</template>
        </td>
      </tr>
    </tbody>
  </table>
</template>
