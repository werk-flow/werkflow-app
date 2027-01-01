// Rule test: the dependency probe rejects missing published read sources.
import { expect, test } from 'bun:test';
import { liveTableProbe } from './live-view-tables-scan';
import { latestDatabaseFunctions } from './database-functions';

function plantedProbe(sources: Record<string, string>, sql = '') {
  return liveTableProbe({
    files: Object.keys(sources),
    host: (file) => sources[file] ?? null,
    published: ['organization_members', 'jobs', 'profiles', 'work_artifacts', 'work_leads'],
    functions: latestDatabaseFunctions([{ file: 'probe.sql', sql }]),
  });
}

test('a Nachtrag scope read requires its Nachweis invalidation source', () => {
  const sql = `create function public.get_scope() returns jsonb language sql as $$
    select jsonb_agg(line) from public.order_change_lines line;
  $$;`;
  const source = `function View() { useLiveView({ tables: ['jobs'], read: () => admin.rpc('get_scope') }); }`;
  const findings = plantedProbe({ 'components/view.tsx': source }, sql).scan('components/view.tsx');
  expect(findings.map((finding) => finding.missing)).toEqual([['work_artifacts']]);
  expect(
    plantedProbe(
      { 'components/view.tsx': source.replace("['jobs']", "['jobs', 'work_artifacts']") },
      sql,
    ).scan('components/view.tsx'),
  ).toEqual([]);
});

// Minimal offence from app#674 before 34b599359: the removal block reads a
// member's role, while DETAIL_REFRESH_TABLES lacks organization_members.
const removalOffence = {
  'app/mitarbeiter/page.tsx': `import { Detail } from '@/components/detail';
    import { readRemovalBlock } from '@/lib/removal';
    export default async function Page() { const block = await readRemovalBlock(); return <Detail block={block} />; }`,
  'lib/removal.ts': `export async function readRemovalBlock() { return admin.from('organization_members').select('user_id, role'); }`,
  'components/detail.tsx': `'use client';
    const DETAIL_REFRESH_TABLES = [
      'organization_settings', 'employee_records', 'employment_conditions',
      'work_schedules', 'teams', 'team_memberships',
      'organization_capabilities', 'employee_capabilities',
      'organization_responsibility_configurations',
      'organization_responsibility_assignments',
      'organization_responsibility_delegations',
      'personnel_access_lifecycles', 'personnel_onboarding_requirements',
    ];
    export function Detail() { useRealtimeRouterRefresh({ tables: DETAIL_REFRESH_TABLES }); return null; }`,
};

test('a removal warning misses a role change until organization_members joins its refresh list', () => {
  expect(plantedProbe(removalOffence).scanRoutes()).toEqual([
    {
      file: 'app/mitarbeiter/page.tsx',
      hook: 'route',
      site: 'app/mitarbeiter/page.tsx',
      line: 1,
      missing: ['organization_members'],
    },
  ]);
  expect(
    plantedProbe({
      ...removalOffence,
      'components/detail.tsx': removalOffence['components/detail.tsx'].replace(
        "'organization_settings'",
        "'organization_members', 'organization_settings'",
      ),
    }).scanRoutes(),
  ).toEqual([]);
});

const indirectRead = {
  'components/view.tsx': `import { load as read } from '@/lib/barrel';
    import { TABLES } from '@/lib/tables';
    export function View() { return useLiveView({ tables: [...TABLES], read }); }`,
  'lib/barrel.ts': `export { loadRows as load } from './reader';`,
  'lib/reader.ts': `export function loadRows() { return readInBackground('jobs', {}); }`,
  'lib/tables.ts': `export const TABLES = ['jobs'] as const;`,
  'lib/data/background-reads.ts': `import { getJobs } from '../jobs';
    export const BACKGROUND_READS = { jobs: defineRead(schema, () => getJobs()) } as const;`,
  'lib/jobs.ts': `export function getJobs() { return admin.from('jobs').select('*, assignee:profiles!inner(id), hidden:unpublished(id)'); }`,
};

test('renamed imports, re-exports, shorthand reads and the background registry reach embedded relations', () => {
  expect(plantedProbe(indirectRead).scan('components/view.tsx')).toEqual([
    {
      file: 'components/view.tsx',
      hook: 'useLiveView',
      site: 'components/view.tsx::View::read',
      line: 3,
      missing: ['profiles'],
    },
  ]);
  expect(
    plantedProbe({ ...indirectRead, 'lib/tables.ts': `export const TABLES = ['jobs', 'profiles'];` }).scan(
      'components/view.tsx',
    )[0]?.missing,
  ).toEqual(['profiles']);
  expect(
    plantedProbe({
      ...indirectRead,
      'lib/tables.ts': `export const TABLES = ['jobs', 'profile_signals'];`,
    }).scan('components/view.tsx'),
  ).toEqual([]);
});

test('a live view of the checklist steps without its visit is found, also through a shared table list', () => {
  const view = (tables: string, visit = '') =>
    plantedProbe({
      'components/view.tsx': `import { TABLES } from '@/lib/tables';
        export function View() { return useLiveView({ tables: ${tables}, read${visit} }); }`,
      'lib/tables.ts': `export const TABLES = ['jobs', 'job_instruction_items'] as const;`,
    }).stepViewsWithoutVisit();
  expect(view('TABLES')).toEqual(['components/view.tsx::View::read']);
  expect(view('TABLES', ', visitId: useRouter().bfcacheId')).toEqual([]);
  expect(view("['jobs']")).toEqual([]);
});

test('SQL RPC helpers and cycles resolve to their published sources', () => {
  const sources = {
    'components/view.tsx': `export function View() { return useLiveView({ tables: [], read: () => admin.rpc('list_jobs') }); }`,
  };
  const probe = plantedProbe(
    sources,
    `
    create function public.list_jobs() returns jsonb language sql as $$ select app_private.job_rows() $$;
    create function app_private.job_rows() returns jsonb language sql as $$ select * from public.jobs join profiles using (id); select public.list_jobs(); $$;
  `,
  );
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['jobs', 'profiles']);
});

test('read callbacks stay separate even in one component and recursive readers terminate', () => {
  const probe = plantedProbe({
    'components/view.tsx': `import { load } from '@/lib/read';
      function View() {
        const jobs = useLiveView({ tables: ['jobs'], read: () => load() });
        const profiles = useLiveView({ tables: [], read: () => admin.from('profiles').select('*') });
      }`,
    'lib/read.ts': `export function load() { load(); return admin.from('jobs').select('*'); }`,
  });
  expect(probe.scan('components/view.tsx')).toEqual([
    {
      file: 'components/view.tsx',
      hook: 'useLiveView',
      site: 'components/view.tsx::View::profiles',
      line: 4,
      missing: ['profiles'],
    },
  ]);
});

test('a table-list helper preserves its argument and adds a conditional signal', () => {
  const probe = plantedProbe({
    'components/view.tsx': `function withSignal(tables, enabled) { return enabled ? [...tables, 'work_leads'] : [...tables]; }
      function View() { useLiveView({ tables: withSignal(['work_artifacts'], enabled), read: () => admin.from('work_artifacts').select('*') }); }`,
  });
  expect(probe.scan('components/view.tsx')).toEqual([]);
});

test('a filtered table array cannot silently claim whole-array coverage', () => {
  const probe = plantedProbe({
    'components/view.tsx': `function View() { useLiveView({ tables: ['jobs'].filter(Boolean), read: () => admin.from('jobs').select('*') }); }`,
  });
  expect(() => probe.scan('components/view.tsx')).toThrow('declare live tables as literal arrays');
});

test('an unknown background reader fails rather than silently dropping dependencies', () => {
  const probe = plantedProbe({
    'components/view.tsx': `function View() { useLiveView({ tables: [], read: () => readInBackground('missing', {}) }); }`,
  });
  expect(() => probe.scan('components/view.tsx')).toThrow('Missing background reader: missing');
});

test('route listeners share coverage, including the LiveRouteRefresh prop forwarder', () => {
  const sources = {
    'app/work/page.tsx': `import { One } from '@/components/one';
      import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
      export default async function Page() { await admin.from('jobs').select('*'); await admin.from('profiles').select('*'); return <><One /><LiveRouteRefresh tables={['profile_signals']} /></>; }`,
    'components/one.tsx': `'use client'; export function One() { useRealtimeRouterRefresh({ tables: ['jobs'] }); return null; }`,
    'components/shared/live-route-refresh.tsx': `'use client'; export function LiveRouteRefresh({ tables }) { useRealtimeRouterRefresh({ tables }); return null; }`,
  };
  expect(plantedProbe(sources).scanRoutes()).toEqual([]);
  expect(
    plantedProbe({
      ...sources,
      'components/one.tsx': sources['components/one.tsx'].replace("['jobs']", '[]'),
    }).scanRoutes()[0]?.missing,
  ).toEqual(['jobs']);
});

test('a live fetch follows its GET handler and does not count POST writes', () => {
  const probe = plantedProbe({
    'components/view.tsx':
      'function View() { useLiveView({ tables: [], read: () => fetch(`/api/window?${query}`) }); }',
    'app/api/window/route.ts': `export async function GET() { return admin.from('jobs').select('*'); }
      export async function POST() { return admin.from('profiles').update({}); }`,
  });
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['jobs']);
});

test('a live read follows a callback passed through a destructured hook parameter', () => {
  const probe = plantedProbe({
    'components/view.tsx': `type Read = () => Promise<unknown>;
      function useWindow({ readWindow }: { readWindow: Read }) { useLiveView({ tables: [], read: () => readWindow() }); }
      export function View() { const load = () => fetch('/api/window'); useWindow({ readWindow: load }); }`,
    'app/api/window/route.ts': `export async function GET() { return admin.from('jobs').select('*'); }`,
  });
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['jobs']);
});

test('a shared callback runner does not mix unrelated callers into a live read', () => {
  const probe = plantedProbe({
    'components/view.tsx': `import { run } from '@/lib/run';
      function View() { useLiveView({ tables: ['jobs'], read: () => run(() => admin.from('jobs').select('*')) }); }
      function Unrelated() { return run(() => admin.from('profiles').select('*')); }`,
    'lib/run.ts': `export function run(read: () => Promise<unknown>) { return read(); }`,
  });
  expect(probe.scan('components/view.tsx')).toEqual([]);
});

test('discovery includes a hook renamed by a barrel without the original name in its caller', () => {
  const probe = plantedProbe({
    'components/view.tsx': `import { useView } from '@/lib/barrel';
      function View() { useView({ tables: [], read: () => admin.from('jobs').select('*') }); }`,
    'lib/barrel.ts': `export { useLiveView as useView } from '@/hooks/live';`,
    'hooks/live.ts': `export function useLiveView(options) { return null; }`,
  });
  expect(probe.scanAll().flatMap((finding) => finding.missing)).toEqual(['jobs']);
});

test('an inline type-only import cannot supply a route subscription', () => {
  const probe = plantedProbe({
    'app/work/page.tsx': `import { One } from '@/components/one';
      import { type OtherProps } from '@/components/other';
      export default async function Page() { await admin.from('profiles').select('*'); return <One />; }`,
    'components/one.tsx': `'use client'; export function One() { useRealtimeRouterRefresh({ tables: ['jobs'] }); return null; }`,
    'components/other.tsx': `'use client'; export type OtherProps = {}; export function Other() { useRealtimeRouterRefresh({ tables: ['profile_signals'] }); return null; }`,
  });
  expect(probe.scanRoutes()[0]?.missing).toEqual(['profiles']);
});

test('a destructured callback returned by a hook retains its read dependencies', () => {
  const probe = plantedProbe({
    'components/view.tsx': `import { useRows } from '@/hooks/rows';
      function View() { const { load } = useRows(); useLiveView({ tables: [], read: () => load() }); }`,
    'hooks/rows.ts': `export function useRows() { const load = () => admin.from('jobs').select('*'); return { load }; }`,
  });
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['jobs']);
});

test('a lazy component selected through a re-export contributes its route listener', () => {
  const probe = plantedProbe({
    'app/work/page.tsx': `import { View } from '@/components/view'; export default async function Page() { await admin.from('jobs').select('*'); return <View />; }`,
    'components/view.tsx': `'use client'; const Lazy = dynamic(() => import('./parts').then((mod) => mod.Pane)); export function View() { return <Lazy />; }`,
    'components/parts.ts': `export { Pane } from './pane';`,
    'components/pane.tsx': `'use client'; export function Pane() { useRealtimeRouterRefresh({ tables: [] }); return null; }`,
  });
  expect(probe.scanRoutes()[0]?.missing).toEqual(['jobs']);
});

test('an unrendered sibling component cannot cover the mounted component', () => {
  const probe = plantedProbe({
    'app/work/page.tsx': `import { JobsPane } from '@/components/panes'; export default async function Page() { await admin.from('profiles').select('*'); return <JobsPane />; }`,
    'components/panes.tsx': `'use client';
      export function JobsPane() { useRealtimeRouterRefresh({ tables: ['jobs'] }); return null; }
      export function ProfilesPane() { useRealtimeRouterRefresh({ tables: ['profile_signals'] }); return null; }`,
  });
  expect(probe.scanRoutes()[0]?.missing).toEqual(['profiles']);
});

test('moving named owners leaves their baseline identities unchanged', () => {
  const jobs = `function Jobs() { const view = useLiveView({ tables: [], read: () => admin.from('jobs').select('*') }); }`;
  const profiles = `function Profiles() { const view = useLiveView({ tables: [], read: () => admin.from('profiles').select('*') }); }`;
  const sites = (source: string) =>
    plantedProbe({ 'components/view.tsx': source })
      .scanAll()
      .map((finding) => `${finding.missing.join(',')}:${finding.site}`)
      .sort();
  expect(sites(`${jobs}\n${profiles}`)).toEqual(sites(`${profiles}\n${jobs}`));
});

test('a known table-map key gets no credit from another entry', () => {
  const probe = plantedProbe({
    'components/view.tsx': `const TABLES = { approvals: ['jobs'], history: ['profile_signals'] };
      function View() { useLiveView({ tables: TABLES['approvals'], read: () => admin.from('profiles').select('*') }); }`,
  });
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['profiles']);
});

test.each([
  '() => useRealtimeRouterRefresh({ tables: ["profile_signals"] })',
  'useCallback(() => useRealtimeRouterRefresh({ tables: ["profile_signals"] }), [])',
])('an unused local arrow cannot supply a route subscription: %s', (listener) => {
  const probe = plantedProbe({
    'app/work/page.tsx': `import { View } from '@/components/view'; export default async function Page() { await admin.from('profiles').select('*'); return <View />; }`,
    'components/view.tsx': `'use client'; export function View() {
      const unused = ${listener};
      useRealtimeRouterRefresh({ tables: ['jobs'] }); return null;
    }`,
  });
  expect(probe.scanRoutes()[0]?.missing).toEqual(['profiles']);
});

test('destructured local names distinguish multiple live reads under one owner', () => {
  const probe = plantedProbe({
    'components/view.tsx': `function View() {
      const { data: jobs } = useLiveView({ tables: ['jobs'], read: () => admin.from('jobs').select('*') });
      const { data: profiles } = useLiveView({ tables: ['profile_signals'], read: () => admin.from('profiles').select('*') });
    }`,
  });
  expect(probe.scan('components/view.tsx')).toEqual([]);
});

test('an immutable select binding keeps its embedded relation dependencies', () => {
  const probe = plantedProbe({
    'components/view.tsx': `const COLS = '*, profiles(id)'; function View() {
      useLiveView({ tables: ['jobs'], read: () => admin.from('jobs').select(COLS) });
    }`,
  });
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['profiles']);
});

test('an unresolved table-map mode includes shorthand entry values', () => {
  const probe = plantedProbe({
    'components/view.tsx': `const jobs = ['jobs']; const profiles = ['profile_signals']; const TABLES = { jobs, profiles };
      function View(mode) { useLiveView({ tables: TABLES[mode], read: () => admin.from('jobs').select('*') }); }`,
  });
  expect(probe.scan('components/view.tsx')).toEqual([]);
});

test('a callback forwarded through two hooks retains its specific source', () => {
  const probe = plantedProbe({
    'components/view.tsx': `function useInner(read: () => Promise<unknown>) { useLiveView({ tables: [], read }); }
      function useOuter(read: () => Promise<unknown>) { useInner(read); }
      function View() { useOuter(() => admin.from('jobs').select('*')); }`,
  });
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['jobs']);
});

test('called local arrows and default arrow pages retain their listeners', () => {
  const probe = plantedProbe({
    'app/work/page.tsx': `import { View } from '@/components/view'; export default async () => { await admin.from('profiles').select('*'); return <View />; };`,
    'components/view.tsx': `'use client'; export function View() {
      const listen = () => useRealtimeRouterRefresh({ tables: ['profile_signals'] }); listen(); return null;
    }`,
  });
  expect(probe.scanRoutes()).toEqual([]);
});

test('named arrow hooks forward callbacks through their specific callers', () => {
  const probe = plantedProbe({
    'components/view.tsx': `const useInner = (read: () => Promise<unknown>) => { useLiveView({ tables: [], read }); };
      const useOuter = (read: () => Promise<unknown>) => useInner(read);
      function View() { useOuter(() => admin.from('jobs').select('*')); }`,
  });
  expect(probe.scan('components/view.tsx')[0]?.missing).toEqual(['jobs']);
});
