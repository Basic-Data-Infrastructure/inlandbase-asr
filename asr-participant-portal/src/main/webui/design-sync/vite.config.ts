import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { join } from 'node:path'

import { defineConfig, type Plugin } from 'vite'
import tailwindcss from '@tailwindcss/vite'

import { renderTokenPlaceholders } from './tokens'

/**
 * Builds the Claude Design component-library cards (COMP-240): every
 * design-sync/*.html is a static preview card styled by the app's real
 * src/assets/main.css, so the pushed library can never drift from the
 * tokens the portal actually ships. Token names and values on the cards
 * come from @basic-data-infrastructure/core-ui/theme/tokens.css, which main.css imports. Output is flat (no hashed asset dirs)
 * because the Design System pane serves cards next to their assets.
 */

const here = fileURLToPath(new URL('.', import.meta.url))

const cardInputs = Object.fromEntries(
  readdirSync(here)
    .filter((file) => file.endsWith('.html'))
    .map((file) => [file.replace(/\.html$/, ''), join(here, file)]),
)

/**
 * The Design System pane indexes cards by the FIRST line of each preview
 * HTML (`<!-- @dsCard … -->`). Vite keeps leading comments today, but a
 * silent reorder would make cards vanish from the pane — fail the build
 * instead.
 */
const dsCardMarkerGuard: Plugin = {
  name: 'ds-card-marker-guard',
  closeBundle() {
    const dist = join(here, 'dist')
    for (const file of readdirSync(dist).filter((f) => f.endsWith('.html'))) {
      const path = join(dist, file)
      const content = readFileSync(path, 'utf8')
      if (content.startsWith('<!-- @dsCard')) continue
      const marker = content.match(/^<!-- @dsCard[^]*?-->$/m)?.[0]
      if (!marker) throw new Error(`design-sync: ${file} lost its @dsCard marker`)
      writeFileSync(path, `${marker}\n${content.replace(`${marker}\n`, '')}`)
    }
  },
}

const tokenCards: Plugin = {
  name: 'ds-token-cards',
  transformIndexHtml: (html) =>
    renderTokenPlaceholders(
      html,
      readFileSync(join(here, '../node_modules/@basic-data-infrastructure/core-ui/src/theme/tokens.css'), 'utf8'),
      readFileSync(join(here, '../node_modules/tailwindcss/theme.css'), 'utf8'),
    ),
}

export default defineConfig({
  root: here,
  // Cards are served from arbitrary project paths — every reference relative.
  base: './',
  plugins: [tailwindcss(), dsCardMarkerGuard, tokenCards],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: cardInputs,
      output: {
        // Flat, un-hashed names: cards and fonts sit side by side in the
        // design project, and re-pushes overwrite instead of accumulating.
        assetFileNames: '[name][extname]',
      },
    },
  },
})
