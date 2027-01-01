<script setup lang="ts">
/**
 * A drawn ID card, not a real one: it shows where the citizen service number (BSN) sits, so the applicant knows what
 * to cover on their copy. The number is covered in both places it appears: in its field and in the machine-readable
 * strip at the bottom. The labels come from the caller, so the drawing holds no copy of its own.
 */
defineProps<{
  /** The label at the BSN field, e.g. "BSN". */
  bsnLabel: string
  /** The label at the machine-readable strip, e.g. "BSN in de strook". */
  stripLabel: string
}>()
</script>

<template>
  <svg viewBox="0 0 240 172" class="block" role="img" :aria-label="`${bsnLabel}, ${stripLabel}`">
    <!-- A light panel, so the drawing reads inside a dark tooltip; the card on it has an outline. -->
    <rect width="240" height="172" rx="6" class="fill-white" />
    <rect x="4" y="4" width="232" height="140" rx="10" stroke-width="1" class="fill-white stroke-line" />
    <path d="M4 14a10 10 0 0 1 10-10h212a10 10 0 0 1 10 10v84H4z" class="fill-tag-sky-soft" />
    <path d="M140 4h86a10 10 0 0 1 10 10v84h-96z" class="fill-tag-teal-soft" />

    <!-- Photo. -->
    <rect x="16" y="26" width="46" height="58" rx="4" class="fill-white" />
    <circle cx="39" cy="48" r="9" class="fill-ink-faint" />
    <path d="M23 84c0-11 7-18 16-18s16 7 16 18z" class="fill-ink-faint" />

    <!-- Name, date of birth and the other fields. -->
    <rect x="16" y="12" width="70" height="5" rx="2.5" class="fill-ink-faint" />
    <rect x="72" y="28" width="56" height="5" rx="2.5" class="fill-ink-muted" />
    <rect x="72" y="40" width="44" height="5" rx="2.5" class="fill-ink-faint" />
    <rect x="72" y="52" width="60" height="5" rx="2.5" class="fill-ink-muted" />
    <rect x="72" y="64" width="38" height="5" rx="2.5" class="fill-ink-faint" />
    <rect x="72" y="76" width="50" height="5" rx="2.5" class="fill-ink-faint" />

    <!-- The BSN field, covered. -->
    <rect x="152" y="40" width="40" height="4" rx="2" class="fill-ink-faint" />
    <rect x="152" y="50" width="62" height="10" rx="2" class="fill-ink" />
    <ellipse cx="183" cy="55" rx="40" ry="14" fill="none" stroke-width="2" class="stroke-accent" />
    <text x="183" y="30" text-anchor="middle" font-size="10" class="fill-accent font-semibold">{{ bsnLabel }}</text>

    <!-- The machine-readable strip; the BSN is in it too, covered. -->
    <g font-size="8" class="fill-ink-muted font-mono">
      <text x="14" y="114">IDNLD&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</text>
      <text x="14" y="126">8001014F3001014NLD&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</text>
      <text x="14" y="138">DE&lt;BRUIJN&lt;&lt;ANNA&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</text>
    </g>
    <rect x="122" y="106" width="58" height="10" rx="2" class="fill-ink" />
    <ellipse cx="151" cy="111" rx="38" ry="12" fill="none" stroke-width="2" class="stroke-accent" />
    <path d="M151 123v27" stroke-width="1.5" stroke-dasharray="2 2" class="stroke-accent" />
    <text x="151" y="164" text-anchor="middle" font-size="10" class="fill-accent font-semibold">{{ stripLabel }}</text>
  </svg>
</template>
