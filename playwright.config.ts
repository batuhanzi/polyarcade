import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Some containers ship Chromium here; elsewhere run `npx playwright install chromium` once
const localChromium = '/opt/pw-browsers/chromium';

// Set E2E_PORT to run the tests from two checkouts at once
const port = Number(process.env.E2E_PORT ?? 4319);

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 1280, height: 720 },
    launchOptions: existsSync(localChromium) ? { executablePath: localChromium } : {},
  },
  webServer: {
    command: `npx vite build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}`,
    reuseExistingServer: false,
  },
});
