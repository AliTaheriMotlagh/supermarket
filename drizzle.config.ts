import { defineConfig } from 'drizzle-kit';

// `npm run db:generate` diffs src/packages/db/schema.ts against the last snapshot and writes
// a new SQL migration. Triggers, functions and trigram indexes live in hand-written migrations
// (see docs/database.md).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/packages/db/schema.ts',
  out: './src/packages/db/migrations',
  casing: 'snake_case',
});
