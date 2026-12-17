import { defineConfig } from 'drizzle-kit';

// `npm run market:db:generate` writes the marketplace's migrations (its own database, apart from
// the stores'; see docs/adr/0012).
export default defineConfig({
  dialect: 'postgresql',
  schema: './src/market/db/schema.ts',
  out: './src/market/db/migrations',
  casing: 'snake_case',
});
