/** Append-only audit trail: who did what, when. Write it inside the same transaction as the change. */
import type { Db } from '#db/client.ts';
import { auditLog } from '#db/schema.ts';
import type { Actor } from './actor.ts';

export async function audit(
  db: Db,
  actor: Pick<Actor, 'userId'> | null,
  action: string,
  entity: string,
  entityId?: string | number | null,
  data?: unknown,
): Promise<void> {
  await db.insert(auditLog).values({
    userId: actor?.userId ?? null,
    action,
    entity,
    entityId: entityId == null ? null : String(entityId),
    data: data ?? null,
  });
}
