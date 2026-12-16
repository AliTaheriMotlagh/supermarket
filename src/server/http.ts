/** HTTP plumbing shared by all routes: session auth, permission checks, input helpers. */

import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import { createMiddleware } from 'hono/factory';
import type { AuthModule } from '#auth/index.ts';
import type { Permission } from '#contracts/permissions.ts';
import { type Actor, requirePermission } from '#platform/actor.ts';
import { AppError, notFound, unauthenticated } from '#platform/errors.ts';
import type { System } from '#system/index.ts';

export type Env = { Variables: { actor: Actor; system: System } };
export type Ctx = Context<Env>;

export const SESSION_COOKIE = 'sid';

/** Resolves the session (cookie, or `Authorization: Bearer` for API clients) into an actor. */
export const authenticate = (auth: AuthModule) =>
  createMiddleware<Env>(async (c, next) => {
    const bearer = c.req.header('authorization')?.match(/^Bearer (.+)$/)?.[1];
    const actor = await auth.resolve(bearer ?? getCookie(c, SESSION_COOKIE));
    if (!actor) throw unauthenticated();
    c.set('actor', actor);
    await next();
  });

/** Route guard: the actor must hold every listed permission. */
export const perm = (...permissions: Permission[]) =>
  createMiddleware<Env>(async (c, next) => {
    for (const p of permissions) requirePermission(c.get('actor'), p);
    await next();
  });

export const actor = (c: Ctx) => c.get('actor');

/** A positive integer path parameter. */
export function idParam(c: Ctx, name = 'id'): number {
  const n = Number(c.req.param(name));
  if (!Number.isSafeInteger(n) || n <= 0) throw notFound('رکورد');
  return n;
}

/**
 * The JSON body, handed to a module method that validates it with its own zod schema
 * (so the route stays a thin adapter and the module remains the single source of rules).
 */
// biome-ignore lint/suspicious/noExplicitAny: validated by the receiving module's zod schema
export async function body(c: Ctx): Promise<any> {
  try {
    return await c.req.json();
  } catch {
    throw new AppError('VALIDATION', 'بدنه درخواست JSON معتبر نیست');
  }
}

/** Query string, validated by the receiving module's zod schema. */
// biome-ignore lint/suspicious/noExplicitAny: validated by the receiving module's zod schema
export const params = (c: Ctx): any => c.req.query();
