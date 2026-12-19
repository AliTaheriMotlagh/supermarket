import { defineConfig } from '@playwright/test';

// End-to-end tests against the real server and the built web app, on a fresh demo database.
// Uses the installed Google Chrome (PW_CHANNEL=chromium to use Playwright's own build instead), or
// PW_BROWSER=webkit: Safari's engine, the one the desktop app uses on macOS.
const PORT = 3199;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  // On CI a failing test runs once more (a pass then is reported as flaky, not hidden), and every
  // action has its own time limit, so a failure names the step that hung.
  retries: process.env.CI ? 1 : 0,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    browserName: process.env.PW_BROWSER === 'webkit' ? 'webkit' : 'chromium',
    channel: process.env.PW_BROWSER === 'webkit' ? undefined : (process.env.PW_CHANNEL ?? 'chrome'),
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
  },
  webServer: {
    command:
      // Written to run the same in a Windows, macOS or Linux shell.
      "node -e \"require('node:fs').rmSync('.e2e', { recursive: true, force: true })\" && npx vite build --logLevel error && node scripts/site-build.ts --app dist/web/help && node src/server/main.ts",
    url: `http://localhost:${PORT}/api/health`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR: '.e2e/db',
      HTTPS_PORT: '3544',
      BACKUP_DIR: '.e2e/backups',
      SEED_DEMO: 'true',
      ADMIN_PASSWORD: 'admin1234',
    },
  },
});
