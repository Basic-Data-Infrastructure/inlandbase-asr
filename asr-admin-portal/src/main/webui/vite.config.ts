import { realpathSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, URL } from 'node:url'

import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export const APP_SRC = fileURLToPath(new URL('./src', import.meta.url))
export const PORTAL_SRC = fileURLToPath(new URL('./node_modules/@basic-data-infrastructure/admin-portal/src', import.meta.url))
export const SHARED_SRC = fileURLToPath(new URL('./node_modules/@basic-data-infrastructure/core-ui/src', import.meta.url))

// Bare packages imported by core-ui are peers resolved from this portal's node_modules.
const SHARED_PACKAGES = ['vue', 'pinia', 'vue-i18n', 'vue-router', 'primevue', '@primeuix/themes', 'openapi-fetch']

const CANDIDATE_SUFFIXES = ['', '.ts', '.vue', '.json', '.d.ts', '/index.ts']

// A file, not a directory: this portal keeps e.g. src/data/ for its specs while data/index.ts is shared.
const isFile = (path: string) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

/**
 * `@/x` resolves to this portal's app overrides, then the admin package, then the installed core-ui source.
 * Mirrors the `@/*` paths entry in tsconfig.app.json.
 */
function portalSharedOverlay(): Plugin {
  // Resolve linked source before Vite sees a node_modules path. Otherwise Vite adds a dependency
  // version and browsers cache editable modules as immutable across edits and full reloads.
  const roots = [APP_SRC, realDirectory(PORTAL_SRC), realDirectory(SHARED_SRC)]
  return {
    name: 'portal-source-overlay',
    enforce: 'pre',
    resolveId(source, importer, options) {
      if (!source.startsWith('@/')) return null
      const rest = source.slice(2)
      const root = roots.find((base) =>
        CANDIDATE_SUFFIXES.some((suffix) => isFile(join(base, rest) + suffix)),
      )
      return root ? this.resolve(join(root, rest), importer, { ...options, skipSelf: true }) : null
    },
  }
}

/** The directory a package symlink points at; the path itself when it is not installed yet. */
function realDirectory(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [portalSharedOverlay(), vue(), tailwindcss()],
  resolve: {
    dedupe: SHARED_PACKAGES,
  },
  server: {
    // The packages are symlinks into the repository; Vite checks a `?raw` import (core-ui's theme reads tokens.css so)
    // against the file's real path, so the real directories are allowed as well.
    fs: { allow: ['.', ...[PORTAL_SRC, SHARED_SRC].flatMap((dir) => [dir, realDirectory(dir)])] },
    // Not Vite's default 5173: that is the participant portal's dev server (application.properties).
    port: 5174,
    strictPort: true,
  },
  // Vite emits to `dist/`; Quinoa consumes this via quarkus.quinoa.build-dir=dist.
  build: {
    outDir: 'dist',
  },
})
