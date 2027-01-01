import { expect, mock } from 'bun:test';
import { resolve } from 'node:path';

// Run in a child process so replaced framework modules cannot leak into other tests.
const root = resolve(import.meta.dir, '../../..');
let committed = false;
const writes: string[] = [];
const operationId = '00000000-0000-4000-8000-0000000000a5';
let readsAfterCommit = 0;
let manager = true;
let writeFailure = false;
class Query {
  private organization: string | undefined;
  constructor(private table: string) {
    expect(table).not.toBe('job_material_lines');
  }
  select(): this {
    return this;
  }
  eq(column: string, value: string): this {
    if (column === 'organization_id') this.organization = value;
    return this;
  }
  in(): this {
    return this;
  }
  async maybeSingle() {
    return this.execute();
  }
  async single() {
    return this.execute();
  }
  then(resolveResult: (value: ReturnType<Query['execute']>) => unknown) {
    return Promise.resolve(this.execute()).then(resolveResult);
  }
  execute(): { data: Record<string, unknown> | null; error: { message: string } | null } {
    expect(this.organization).toBe('owned-org');
    if (committed) {
      readsAfterCommit += 1;
      return { data: null, error: { message: 'Hydration offline' } };
    }
    return {
      data: {
        id:
          this.table === 'inventory_items'
            ? '00000000-0000-4000-8000-0000000000a2'
            : '00000000-0000-4000-8000-0000000000a1',
        item_id: '00000000-0000-4000-8000-0000000000a2',
        project_id: null,
        is_billable: true,
        item_type: 'material',
        unit: 'piece',
      },
      error: null,
    };
  }
}
mock.module('server-only', () => ({}));
mock.module('next/cache', () => ({ revalidatePath: () => {}, updateTag: () => {} }));
mock.module(resolve(root, 'lib/data/cached.ts'), () => ({
  CACHE_TAGS: { inventory: () => 'inventory', jobs: () => 'jobs', projects: () => 'projects' },
}));
mock.module(resolve(root, 'lib/jobs/auth.ts'), () => ({
  authenticateAndAuthorize: async () => ({
    success: true,
    context: { orgId: 'owned-org', userId: 'actor', isManagerOrAbove: manager },
  }),
}));
// Planning or editing makes one write in the caller's organization that returns the line id.
async function rpc(name: string, args: { p_organization_id: string }) {
  expect(args.p_organization_id).toBe('owned-org');
  if (name === 'plan_job_material') {
    expect(args).toMatchObject({ p_source_kind: 'material_dialog_row', p_source_id: operationId });
  }
  if (writeFailure) return { data: null, error: { message: 'Write rejected' } };
  committed = true;
  writes.push(name);
  return { data: '00000000-0000-4000-8000-0000000000a1', error: null };
}
mock.module(resolve(root, 'lib/supabase/admin.ts'), () => ({
  createSupabaseAdminClient: () => ({ from: (table: string) => new Query(table), rpc }),
}));
const { createJobMaterialLine, createProjectMaterialLine, updateJobMaterialLine } = await import(
  '../../inventory/actions'
);
const actions = [
  [
    'plan_job_material',
    () =>
      createJobMaterialLine({
        operationId,
        jobId: '00000000-0000-4000-8000-0000000000a3',
        itemId: '00000000-0000-4000-8000-0000000000a2',
        plannedQuantity: 2,
      }),
  ],
  [
    'plan_job_material',
    () =>
      createProjectMaterialLine({
        operationId,
        projectId: '00000000-0000-4000-8000-0000000000a4',
        itemId: '00000000-0000-4000-8000-0000000000a2',
        plannedQuantity: 2,
      }),
  ],
  [
    'update_job_material_line',
    () =>
      updateJobMaterialLine({
        lineId: '00000000-0000-4000-8000-0000000000a1',
        plannedQuantity: 2,
        expected: { plannedQuantity: 1 },
      }),
  ],
] as const;
for (const [rpcName, action] of actions) {
  committed = false;
  writes.length = 0;
  readsAfterCommit = 0;
  manager = true;
  writeFailure = false;
  expect(await action()).toEqual({ success: true, lineId: '00000000-0000-4000-8000-0000000000a1' });
  expect(writes).toEqual([rpcName]);
  expect(readsAfterCommit).toBe(0);
  committed = false;
  writes.length = 0;
  manager = false;
  expect(await action()).toEqual({ success: false, error: 'not_authorized' });
  expect(writes).toHaveLength(0);
  manager = true;
  writeFailure = true;
  expect((await action()).success).toBe(false);
  expect(writes).toHaveLength(0);
}
