import { materialRecentSchema, materialSearchSchema } from '@werkflow/contracts/material';
import { z } from '@werkflow/contracts/zod';
import type { Owner } from '@/store/day-store';
import type { DeviceStore } from '@/store/device-store';

const { shape } = materialRecentSchema.shape.items.element.options[0];

/**
 * An article as this app reads it. Each object drops what it does not know: the server may add a field in
 * `/v1/` (decision 0010), and the supplier's details, which only the office gets, never reach the phone's store.
 */
const articleSchema = z.object({
  ...shape,
  stockByLocation: z.array(z.object(shape.stockByLocation.element.shape)),
});
export type Article = z.output<typeof articleSchema>;

export const recentAnswerSchema = z.object({ items: z.array(articleSchema) });
export const searchAnswerSchema = z.object({
  items: z.array(articleSchema),
  nextCursor: materialSearchSchema.shape.nextCursor,
});

/** The articles the person used lately, and when the phone got them. */
export type Recent = { readonly articles: readonly Article[]; readonly savedAt: number };

const recentRow = z.object({ articles: z.string(), saved_at: z.number() }).nullable();

/**
 * The person's recently used articles, for a take without signal (decision 0010, "Amendment 2026-12-10:
 * recent material and online catalog search"). They are a cache: the wipe that takes the packs takes them too.
 */
export function createRecentStore(device: DeviceStore) {
  return {
    /** Keeps the list in place of the last one. Call it only while its person's session lives, as with a pack. */
    save: ({ userId, organizationId }: Owner, { articles, savedAt }: Recent): Promise<void> =>
      device.use((database) =>
        database.run(
          'INSERT OR REPLACE INTO material_recent (user_id, organization_id, saved_at, articles) VALUES (?, ?, ?, ?)',
          [userId, organizationId, savedAt, JSON.stringify(articles)],
        ),
      ),
    /** The list of `owner`, or null. Anybody else's is deleted unread, and one in another version's shape is none. */
    read: ({ userId, organizationId }: Owner): Promise<Recent | null> =>
      device.use(async (database) => {
        await database.run('DELETE FROM material_recent WHERE user_id <> ? OR organization_id <> ?', [
          userId,
          organizationId,
        ]);
        const row = recentRow.parse(await database.first('SELECT articles, saved_at FROM material_recent'));
        const articles = row && z.array(articleSchema).safeParse(JSON.parse(row.articles)).data;
        return articles ? { articles, savedAt: row.saved_at } : null;
      }),
  };
}

export type RecentStore = ReturnType<typeof createRecentStore>;
