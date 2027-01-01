// A switch into another membership shows the next page's frame while it loads. Arbeitsvorlagen belong to
// the office, so a field worker and a person without a membership get neither its title nor its navigation.
// The file spawns itself: the replaced organization stays in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import type { OrgRole } from '@/lib/roles';

const FIXTURE_FLAG = 'WORK_TEMPLATES_LOADING_SCREENS_FIXTURE';
const CONTROL = /<(?:a|button)[ >]/;
const HEADING = /<h1[ >](?:(?!<\/h1>)[\s\S])*Arbeitsvorlagen/;
const OFFICE_ONLY = /<(?:a|button|h1)[ >]|Arbeitsvorlagen/;

async function runFixture(): Promise<void> {
  let activeOrg: { orgId: string; role: OrgRole } | null = null;
  // The organization context names its server actions; nothing here calls them.
  mock.module('server-only', () => ({}));
  const organization = await import('@/components/organization/organization-context');
  mock.module('@/components/organization/organization-context', () => ({
    ...organization,
    useOrganization: () => ({ activeOrg }),
  }));
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { WorkTemplatesPageSkeleton } = await import(
    '@/components/loading-states/work-templates-page-skeleton'
  );
  const { WorkTemplatesSwitchPlaceholder } = await import(
    '@/components/loading-states/work-templates-switch-placeholder'
  );
  for (const Screen of [WorkTemplatesPageSkeleton, WorkTemplatesSwitchPlaceholder]) {
    for (const role of ['admin', 'buero'] as const) {
      activeOrg = { orgId: 'org-1', role };
      const office = renderToStaticMarkup(<Screen />);
      assert.match(office, HEADING, `${Screen.name}: ${role} waits for the page`);
      // During a switch the links would still act for the organization the person leaves.
      if (Screen === WorkTemplatesSwitchPlaceholder)
        assert.doesNotMatch(office, CONTROL, `${Screen.name}: ${role} gets no control`);
      else assert.match(office, CONTROL, `${Screen.name}: ${role} keeps the navigation`);
    }
    activeOrg = { orgId: 'org-1', role: 'employee' };
    assert.doesNotMatch(renderToStaticMarkup(<Screen />), OFFICE_ONLY, `${Screen.name}: a field worker`);
    activeOrg = null;
    assert.doesNotMatch(renderToStaticMarkup(<Screen />), OFFICE_ONLY, `${Screen.name}: no membership`);
  }
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test('the loading screens of Arbeitsvorlagen show their title to the office alone, and a switch offers no control', async () => {
    const child = Bun.spawn([process.execPath, import.meta.path], {
      cwd: `${import.meta.dir}/../..`,
      env: { ...process.env, [FIXTURE_FLAG]: '1' },
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const [code, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    expect(code, `${stdout}\n${stderr}`).toBe(0);
  });
}
