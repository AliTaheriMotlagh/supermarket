import { defineConfig } from '@playwright/test';

// End-to-end tests against the real server and the built web app, on a fresh demo database.
// Uses the installed Google Chrome (PW_CHANNEL=chromium to use Playwright's own build instead).
const PORT = 3199;

export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    channel: process.env.PW_CHANNEL ?? 'chrome',
    locale: 'fa-IR',
    timezoneId: 'Asia/Tehran',
    trace: 'retain-on-failure',
  },
  webServer: {
    command:
      'rm -rf .e2e && npx vite build --logLevel error && node scripts/site-build.ts --app dist/web/help && node src/server/main.ts',
    url: `http://localhost:${PORT}/api/health`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      PORT: String(PORT),
      HOST: '127.0.0.1',
      DATA_DIR: '.e2e/db',
      BACKUP_DIR: '.e2e/backups',
      SEED_DEMO: 'true',
      ADMIN_PASSWORD: 'admin1234',
    },
  },
});
