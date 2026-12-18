/**
 * Users, roles, sessions and the audit log.
 * Sessions are random tokens kept only in the user's cookie; the database stores their SHA-256.
 * `resolve(token)` is on the hot path of every request and is cached for 30 seconds.
 */

import { and, asc, count, desc, eq, gt, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import type { AuditEntry, AuditQuery, Me, Role, User } from '#contracts/auth.ts';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  ChangePasswordInput,
  LoginInput,
  RoleInput,
  UserInput,
} from '#contracts/auth.ts';
import type { Page } from '#contracts/common.ts';
import { DEFAULT_ROLES, type Permission } from '#contracts/permissions.ts';
import {
  DashboardLayout,
  type Preferences,
  PreferencesInput,
  ReportPreferences,
  WorkPreferences,
} from '#contracts/preferences.ts';
import { containing, type Db } from '#db/client.ts';
import { auditLog, roles, sessions, users } from '#db/schema.ts';
import { TEHRAN } from '#iran/jalali.ts';
import { normalizeFa, toEnDigits } from '#iran/text.ts';
import type { Actor } from '#platform/actor.ts';
import { audit } from '#platform/audit.ts';
import { LruCache } from '#platform/cache.ts';
import { AppError, notFound, rule, unauthenticated } from '#platform/errors.ts';
import { hashPassword, newToken, tokenId, verifyPassword } from './lib/passwords.ts';

/** A session that is not remembered ends with the browser, or after a long working day at most. */
const SESSION_HOURS = 16;
/** "Stay signed in": 30 days, renewed while the device is in use. */
const REMEMBER_DAYS = 30;
const DAY_MS = 86_400_000;
const MAX_FAILURES = 5;
const LOCK_MS = 60_000;

export function createAuth({ db }: { db: Db }) {
  const sessionCache = new LruCache<string, Actor | null>(5_000, 30_000);
  const failures = new Map<string, { count: number; until: number }>();

  async function actorOf(userId: number): Promise<Actor | null> {
    const [u] = await db
      .select({
        id: users.id,
        username: users.username,
        fullName: users.fullName,
        isActive: users.isActive,
        partyId: users.partyId,
        role: roles.code,
        permissions: roles.permissions,
      })
      .from(users)
      .innerJoin(roles, eq(roles.id, users.roleId))
      .where(eq(users.id, userId));
    if (!u?.isActive) return null;
    return {
      userId: u.id,
      username: u.username,
      fullName: u.fullName,
      role: u.role,
      permissions: new Set(u.permissions as Permission[]),
      partyId: u.partyId,
    };
  }

  async function roleIdByCode(code: string): Promise<number> {
    const [r] = await db.select({ id: roles.id }).from(roles).where(eq(roles.code, code));
    if (!r) throw notFound(`نقش ${code}`);
    return r.id;
  }

  return {
    /** Checks credentials and opens a session. Five failures lock the username for a minute. */
    async login(input: unknown, meta: { ip?: string | null; userAgent?: string | null } = {}) {
      const { username, password, remember } = LoginInput.parse(input);
      const key = username.toLowerCase();
      const failure = failures.get(key);
      if (failure && failure.until > Date.now())
        throw new AppError('FORBIDDEN', 'به دلیل تلاش‌های ناموفق، یک دقیقه دیگر دوباره تلاش کنید');
      // Each try is counted before the (slow) password check: tries sent at the same moment cannot
      // all pass the lock above. The fifth locks the name; a right password clears the count.
      const n = (failure?.count ?? 0) + 1;
      failures.set(
        key,
        n >= MAX_FAILURES ? { count: 0, until: Date.now() + LOCK_MS } : { count: n, until: 0 },
      );
      const [u] = await db.select().from(users).where(sql`lower(${users.username}) = ${key}`);
      if (!u?.isActive || !(await verifyPassword(password, u.passwordHash)))
        throw unauthenticated('نام کاربری یا رمز عبور اشتباه است');
      failures.delete(key);
      const token = newToken();
      await db.transaction(async (tx) => {
        await tx.insert(sessions).values({
          id: tokenId(token),
          userId: u.id,
          expiresAt: new Date(Date.now() + (remember ? REMEMBER_DAYS * DAY_MS : SESSION_HOURS * 3_600_000)),
          ip: meta.ip ?? null,
          userAgent: meta.userAgent?.slice(0, 200) ?? null,
        });
        await tx.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, u.id));
        await audit(tx, { userId: u.id }, 'login', 'user', u.id);
      });
      // Not remembered: a browser-session cookie (no max-age), gone when the browser or app closes.
      return { token, maxAgeSec: remember ? REMEMBER_DAYS * 86_400 : undefined };
    },

    /**
     * Keeps a remembered session alive while it is used: once a day it is pushed 30 days ahead again.
     * Returns the cookie's new max-age, or null when nothing changed (not remembered, or renewed today).
     */
    async renew(token: string | undefined | null): Promise<number | null> {
      if (!token) return null;
      const now = Date.now();
      const renewed = await db
        .update(sessions)
        .set({ expiresAt: new Date(now + REMEMBER_DAYS * DAY_MS) })
        .where(
          and(
            eq(sessions.id, tokenId(token)),
            gt(sessions.expiresAt, new Date(now + SESSION_HOURS * 3_600_000)),
            lt(sessions.expiresAt, new Date(now + (REMEMBER_DAYS - 1) * DAY_MS)),
          ),
        )
        .returning({ id: sessions.id });
      return renewed.length ? REMEMBER_DAYS * 86_400 : null;
    },

    async logout(token: string): Promise<void> {
      const id = tokenId(token);
      await db.delete(sessions).where(eq(sessions.id, id));
      sessionCache.delete(id);
    },

    /** The actor behind a session token, or null when missing, expired or the user is disabled. */
    resolve(token: string | undefined | null): Promise<Actor | null> {
      if (!token) return Promise.resolve(null);
      const id = tokenId(token);
      return sessionCache.getOrLoad(id, async () => {
        const [s] = await db.select().from(sessions).where(eq(sessions.id, id));
        if (!s || s.expiresAt < new Date()) return null;
        return actorOf(s.userId);
      });
    },

    actorOf,

    async me(actor: Actor): Promise<Me> {
      const [r] = await db.select({ name: roles.name }).from(roles).where(eq(roles.code, actor.role));
      return {
        id: actor.userId,
        username: actor.username,
        fullName: actor.fullName,
        role: { code: actor.role, name: r?.name ?? actor.role },
        permissions: [...actor.permissions],
        partyId: actor.partyId,
      };
    },

    /** What the user arranged for themselves; anything stored that no longer fits is left out. */
    async preferences(actor: Actor): Promise<Preferences> {
      const [u] = await db.select({ p: users.preferences }).from(users).where(eq(users.id, actor.userId));
      const dashboard = DashboardLayout.safeParse(u?.p?.dashboard);
      const work = WorkPreferences.safeParse(u?.p?.work ?? {});
      const reports = ReportPreferences.safeParse(u?.p?.reports ?? {});
      return {
        ...(dashboard.success ? { dashboard: dashboard.data } : {}),
        work: work.success ? work.data : WorkPreferences.parse({}),
        reports: reports.success ? reports.data : ReportPreferences.parse({}),
      };
    },

    /** Saves the parts given; `dashboard: null` forgets the dashboard (back to the default). */
    async savePreferences(actor: Actor, input: unknown): Promise<Preferences> {
      const patch = PreferencesInput.parse(input);
      const current = await this.preferences(actor);
      const next: Preferences = { ...current };
      if (patch.dashboard === null) delete next.dashboard;
      else if (patch.dashboard) next.dashboard = patch.dashboard;
      if (patch.work) next.work = WorkPreferences.parse({ ...next.work, ...patch.work });
      if (patch.reports) next.reports = ReportPreferences.parse({ ...next.reports, ...patch.reports });
      await db.update(users).set({ preferences: next }).where(eq(users.id, actor.userId));
      return next;
    },

    async changePassword(actor: Actor, input: unknown): Promise<void> {
      const { current, next } = ChangePasswordInput.parse(input);
      const [u] = await db.select().from(users).where(eq(users.id, actor.userId));
      if (!u || !(await verifyPassword(current, u.passwordHash))) throw rule('رمز فعلی اشتباه است');
      await db
        .update(users)
        .set({ passwordHash: await hashPassword(next) })
        .where(eq(users.id, actor.userId));
      await audit(db, actor, 'change_password', 'user', actor.userId);
    },

    async listUsers(): Promise<User[]> {
      return db
        .select({
          id: users.id,
          username: users.username,
          fullName: users.fullName,
          roleId: users.roleId,
          roleName: roles.name,
          partyId: users.partyId,
          isActive: users.isActive,
          lastLoginAt: sql<string | null>`${users.lastLoginAt}`,
        })
        .from(users)
        .innerJoin(roles, eq(roles.id, users.roleId))
        .orderBy(users.id);
    },

    async createUser(actor: Actor | null, input: unknown): Promise<{ id: number }> {
      const u = UserInput.parse(input);
      if (!u.password) throw rule('رمز عبور کاربر جدید الزامی است');
      const [row] = await db
        .insert(users)
        .values({
          username: u.username,
          fullName: u.fullName,
          roleId: u.roleId,
          partyId: u.partyId ?? null,
          isActive: u.isActive,
          passwordHash: await hashPassword(u.password),
        })
        .returning({ id: users.id });
      await audit(db, actor, 'create', 'user', row!.id, { username: u.username, roleId: u.roleId });
      return row!;
    },

    async updateUser(actor: Actor, id: number, input: unknown): Promise<void> {
      const u = UserInput.parse(input);
      const set = {
        username: u.username,
        fullName: u.fullName,
        roleId: u.roleId,
        partyId: u.partyId ?? null,
        isActive: u.isActive,
        ...(u.password ? { passwordHash: await hashPassword(u.password) } : {}),
      };
      const updated = await db.update(users).set(set).where(eq(users.id, id)).returning({ id: users.id });
      if (!updated.length) throw notFound('کاربر');
      if (!u.isActive || u.password) await db.delete(sessions).where(eq(sessions.userId, id));
      sessionCache.clear();
      await audit(db, actor, 'update', 'user', id, {
        username: u.username,
        roleId: u.roleId,
        isActive: u.isActive,
      });
    },

    async listRoles(): Promise<Role[]> {
      const all = await db.select().from(roles).orderBy(roles.id);
      return all.map((r) => ({ ...r, permissions: r.permissions as Permission[] }));
    },

    async createRole(actor: Actor, input: unknown): Promise<{ id: number }> {
      const r = RoleInput.parse(input);
      const [row] = await db.insert(roles).values(r).returning({ id: roles.id });
      await audit(db, actor, 'create', 'role', row!.id, r);
      return row!;
    },

    async updateRole(actor: Actor, id: number, input: unknown): Promise<void> {
      const r = RoleInput.parse(input);
      const [existing] = await db.select().from(roles).where(eq(roles.id, id));
      if (!existing) throw notFound('نقش');
      if (existing.code === 'admin') throw rule('نقش مدیر سیستم قابل ویرایش نیست');
      await db.update(roles).set({ name: r.name, permissions: r.permissions }).where(eq(roles.id, id));
      sessionCache.clear();
      await audit(db, actor, 'update', 'role', id, r);
    },

    /** Creates the built-in roles that do not exist yet. */
    async ensureDefaultRoles(): Promise<void> {
      for (const r of DEFAULT_ROLES)
        await db
          .insert(roles)
          .values({ ...r, isSystem: true })
          .onConflictDoNothing({ target: roles.code });
    },

    roleIdByCode,

    /** The people who appear in the log, for its filter. */
    async auditUsers(): Promise<{ id: number; name: string }[]> {
      return db
        .selectDistinct({ id: users.id, name: users.fullName })
        .from(auditLog)
        .innerJoin(users, eq(users.id, auditLog.userId))
        .orderBy(asc(users.fullName));
    },

    async auditLog(query: AuditQuery): Promise<Page<AuditEntry>> {
      // Each word must match: a Persian word finds the actions and records it names, besides users
      // and the recorded data, so «ایجاد شخص» lists the people added.
      const words = (query.q ?? '').trim().split(/\s+/).filter(Boolean);
      const actionLabels = Object.entries(AUDIT_ACTIONS).map(([k, v]) => [k, v.label] as const);
      const named = (labels: (readonly [string, string])[], word: string) =>
        labels.filter(([, l]) => normalizeFa(l).includes(normalizeFa(word))).map(([k]) => k);
      const matches = (word: string) => {
        const actions = named(actionLabels, word);
        const entities = named(Object.entries(AUDIT_ENTITIES), word);
        return or(
          ilike(auditLog.action, containing(word)),
          ilike(auditLog.entity, containing(word)),
          ilike(users.fullName, containing(word)),
          ilike(sql`${auditLog.data}::text`, containing(toEnDigits(word))),
          actions.length ? inArray(auditLog.action, actions) : undefined,
          entities.length ? inArray(auditLog.entity, entities) : undefined,
        );
      };
      const where = and(
        query.entity ? eq(auditLog.entity, query.entity) : undefined,
        query.entityId ? eq(auditLog.entityId, query.entityId) : undefined,
        query.action ? eq(auditLog.action, query.action) : undefined,
        query.userId ? eq(auditLog.userId, query.userId) : undefined,
        query.from ? sql`(${auditLog.at} at time zone ${TEHRAN})::date >= ${query.from}::date` : undefined,
        query.to ? sql`(${auditLog.at} at time zone ${TEHRAN})::date <= ${query.to}::date` : undefined,
        ...words.map(matches),
      );
      const [total] = await db
        .select({ n: count() })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.userId))
        .where(where);
      const list = await db
        .select({
          id: auditLog.id,
          at: sql<string>`${auditLog.at}`,
          userId: auditLog.userId,
          userName: users.fullName,
          action: auditLog.action,
          entity: auditLog.entity,
          entityId: auditLog.entityId,
          data: auditLog.data,
        })
        .from(auditLog)
        .leftJoin(users, eq(users.id, auditLog.userId))
        .where(where)
        .orderBy(desc(auditLog.id))
        .limit(query.pageSize)
        .offset((query.page - 1) * query.pageSize);
      return { rows: list, total: total?.n ?? 0, page: query.page, pageSize: query.pageSize };
    },

    /**
     * Console recovery (`npm run cli -- reset-password <user> <password>`): sets a new password,
     * re-enables the user, lifts a login lock and ends their sessions.
     */
    async resetPassword(username: string, password: string): Promise<void> {
      const next = ChangePasswordInput.shape.next.parse(password);
      const key = username.trim().toLowerCase();
      const [u] = await db
        .update(users)
        .set({ passwordHash: await hashPassword(next), isActive: true })
        .where(sql`lower(${users.username}) = ${key}`)
        .returning({ id: users.id });
      if (!u) throw notFound(`کاربر «${username}»`);
      await db.delete(sessions).where(eq(sessions.userId, u.id));
      failures.delete(key);
      sessionCache.clear();
      await audit(db, null, 'reset_password', 'user', u.id);
    },

    async purgeExpiredSessions(): Promise<void> {
      await db.delete(sessions).where(lt(sessions.expiresAt, new Date()));
    },
  };
}

export type AuthModule = ReturnType<typeof createAuth>;
export { hashPassword };
