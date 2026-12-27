import { z } from '@werkflow/contracts/zod';
import type { Database, DatabaseParts } from '@/store/device-store';
import type { Binding } from '@/session/session';

export const NO_ACCESS = 'forbidden';

const refusals = z.array(
  z.object({ userId: z.string(), organizationId: z.string().nullable(), since: z.string() }),
);

/** Serialized on the database queue. A full database must not undo the server's refusal on rejoining.
 * Keep just the denied scope and date in the secure store until the database can take them. */
export function createReportAccess(parts: DatabaseParts) {
  let loaded = false;
  const pending: z.infer<typeof refusals> = [];
  return {
    async revoke({ userId, organizationId }: Binding) {
      pending.push({ userId, organizationId, since: new Date().toISOString() });
      await load();
      await parts.writeRefusals(JSON.stringify(pending));
    },
    async apply(database: Database) {
      await load();
      if (!pending.length) return;
      for (const { userId, organizationId, since } of pending)
        await database.run(
          `UPDATE reports SET state = 'stopped', reason = ?, since = ?
           WHERE user_id = ? AND (?4 = '' OR organization_id = ?4) AND reason IS NOT ?1`,
          [NO_ACCESS, since, userId, organizationId ?? ''],
        );
      await parts.writeRefusals(null);
      pending.length = 0;
    },
  };
  async function load() {
    if (loaded) return;
    const saved = await parts.readRefusals();
    if (saved) pending.unshift(...refusals.parse(JSON.parse(saved)));
    loaded = true;
  }
}
