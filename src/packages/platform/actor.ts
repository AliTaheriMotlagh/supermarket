/** Who is acting. Every service call that changes data takes an Actor (for permissions and audit). */
import { PERMISSIONS, type Permission } from '#contracts/permissions.ts';
import { forbidden } from './errors.ts';

export type Actor = {
  userId: number;
  username: string;
  fullName: string;
  role: string;
  permissions: ReadonlySet<Permission>;
  /** The party record of a visitor user. */
  partyId: number | null;
};

export function can(actor: Actor, permission: Permission): boolean {
  return actor.permissions.has(permission);
}

export function requirePermission(actor: Actor, permission: Permission): void {
  if (!can(actor, permission)) throw forbidden(`مجوز «${PERMISSIONS[permission]}» را ندارید`);
}
