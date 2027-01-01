import { fileURLToPath } from 'node:url'
import { mergeConfig, defineConfig, configDefaults } from 'vitest/config'
import viteConfig from './vite.config'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      // vitest 4's vi.restoreAllMocks() no longer clears the call history of a plain vi.fn(); specs
      // that relied on it to start a test from zero calls get the same guarantee here.
      clearMocks: true,
      exclude: [...configDefaults.exclude, 'e2e/**'],
      root: fileURLToPath(new URL('./', import.meta.url)),
      setupFiles: ['./src/__tests__/setup.ts'],
      // vitest empties every CSS import by default, `?raw` included. asrPreset.ts reads its brand scale from
      // tokens.css?raw, so that one file is left to Vite, which returns its text as in the build.
      css: { include: [/portal-shared\/src\/theme\/tokens\.css/] },
      // JUnit XML next to the Maven reports, so CI's test-results report covers the frontend too;
      // 'default' keeps the console output unchanged.
      reporters: ['default', 'junit'],
      outputFile: { junit: '../../../target/vitest-reports/TEST-vitest.xml' },
      // Only active with --coverage (npm run test:coverage). lcov is what IntelliJ imports via
      // Run > Show Coverage Data; html is for the browser.
      coverage: {
        provider: 'v8',
        include: ['src/**/*.{ts,vue}'],
        exclude: ['src/__tests__/**', 'src/**/*.spec.ts', 'src/**/*.d.ts', 'src/main.ts'],
        reporter: ['text-summary', 'html', 'lcov'],
        reportsDirectory: './coverage',
      },
    },
  }),
)
