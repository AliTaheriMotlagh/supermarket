// A form checks itself with the server's own contract before sending: the same rules, the same
// Persian messages (the contracts install them), the same field keys as a server error (`items.0.amount`).

import type { ZodType } from 'zod';

/** Field errors for `value` under `schema`, keyed by path (the root is ''); null when it is valid. */
export function fieldErrors(schema: ZodType, value: unknown): Record<string, string> | null {
  const r = schema.safeParse(value);
  if (r.success) return null;
  const out: Record<string, string> = {};
  for (const i of r.error.issues) out[i.path.join('.')] ??= i.message;
  return out;
}
