import { defineConfig } from '@playwright/test';
import base from '../../playwright.config.ts';

// Screenshots of the demo store for the download site's guide: `npm run site:shots`.
// Same server set-up as the e2e tests, on its own port and data folder.
const PORT = 3198;

export default defineConfig({
  ...base,
  testDir: '.',
  use: {
    ...base.use,
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 1280, height: 800 },
    colorScheme: 'light',
  },
  webServer: {
    ...base.webServer,
    command: 'rm -rf .e2e-shots && npx vite build --logLevel error && node src/server/main.ts',
    cwd: '../..',
    url: `http://localhost:${PORT}/api/health`,
    env: {
      ...(base.webServer as { env: Record<string, string> }).env,
      PORT: String(PORT),
      DATA_DIR: '.e2e-shots/db',
      BACKUP_DIR: '.e2e-shots/backups',
    },
  },
});
