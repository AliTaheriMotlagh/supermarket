// Sessions, the current user, users, roles and the audit log.

import { Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { System } from '#system/index.ts';
import { actor, body, type Env, idParam, params, perm, SESSION_COOKIE } from '../http.ts';

export function authRoutes({ auth }: System, { secureCookies = false } = {}) {
  return new Hono<Env>()
    .post('/auth/logout', async (c) => {
      const token = getCookie(c, SESSION_COOKIE);
      if (token) await auth.logout(token);
      deleteCookie(c, SESSION_COOKIE, { path: '/' });
      return c.json({ ok: true });
    })
    .get('/auth/me', async (c) => {
      // Opening the app counts as use: a remembered session is pushed ahead (at most once a day).
      const token = getCookie(c, SESSION_COOKIE);
      const maxAge = await auth.renew(token);
      if (token && maxAge)
        setCookie(c, SESSION_COOKIE, token, {
          httpOnly: true,
          sameSite: 'Lax',
          path: '/',
          secure: secureCookies,
          maxAge,
        });
      return c.json(await auth.me(actor(c)));
    })
    .get('/auth/preferences', async (c) => c.json(await auth.preferences(actor(c))))
    .put('/auth/preferences', async (c) => c.json(await auth.savePreferences(actor(c), await body(c))))
    .post('/auth/password', async (c) => {
      await auth.changePassword(actor(c), await body(c));
      return c.json({ ok: true });
    })
    .get('/users', perm('users.manage'), async (c) => c.json(await auth.listUsers()))
    .post('/users', perm('users.manage'), async (c) =>
      c.json(await auth.createUser(actor(c), await body(c)), 201),
    )
    .put('/users/:id', perm('users.manage'), async (c) => {
      await auth.updateUser(actor(c), idParam(c), await body(c));
      return c.json({ ok: true });
    })
    .get('/roles', perm('users.manage'), async (c) => c.json(await auth.listRoles()))
    .post('/roles', perm('users.manage'), async (c) =>
      c.json(await auth.createRole(actor(c), await body(c)), 201),
    )
    .put('/roles/:id', perm('users.manage'), async (c) => {
      await auth.updateRole(actor(c), idParam(c), await body(c));
      return c.json({ ok: true });
    })
    .get('/audit', perm('audit.read'), async (c) => {
      const q = params(c);
      return c.json(
        await auth.auditLog({
          q: q.q,
          entity: q.entity,
          page: Number(q.page ?? 1),
          pageSize: Math.min(Number(q.pageSize ?? 50), 500),
        }),
      );
    });
}
