import { existsSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Some containers ship Chromium here; elsewhere run `npx playwright install chromium` once
const localChromium = '/opt/pw-browsers/chromium';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  use: {
    baseURL: 'http://localhost:4319',
    viewport: { width: 1280, height: 720 },
    launchOptions: existsSync(localChromium) ? { executablePath: localChromium } : {},
  },
  webServer: {
    command: 'npx vite build && npx vite preview --port 4319 --strictPort',
    url: 'http://localhost:4319',
    reuseExistingServer: false,
  },
});
