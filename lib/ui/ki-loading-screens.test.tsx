// Rule test: WerkFlow KI's loading screens hold the line their pages show where WerkFlow has not
// released WerkFlow KI to the active organization, and their own placeholders where it has. The test
// world releases it to no organization, so the rendered comparison never sees the placeholders. The
// release reaches the browser as the layout's sidebar entry (components/sidebar/ai-nav-entry.tsx).
// The file spawns itself: the replaced organization stays in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';

const FIXTURE_FLAG = 'KI_LOADING_SCREENS_FIXTURE';
const NOTICE = 'ist für deinen Betrieb noch nicht freigeschaltet.';

async function runFixture(): Promise<void> {
  // The organization context names its server actions; nothing here calls them.
  mock.module('server-only', () => ({}));
  const organization = await import('@/components/organization/organization-context');
  mock.module('@/components/organization/organization-context', () => ({
    ...organization,
    useOrganization: () => ({ activeOrg: { orgId: 'org-1', role: 'buero' } }),
  }));
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { aiNavEntry } = await import('@/components/sidebar/ai-nav-entry');
  const { ServerNavEntryContext } = await import('@/components/sidebar/server-nav-entry');
  const { KiPageSkeleton } = await import('@/components/loading-states/ki-page-skeleton');
  const { KiMemoryPageSkeleton } = await import('@/components/loading-states/ki-memory-page-skeleton');
  const { KiOrganizationMemorySkeleton } = await import('@/components/loading-states/ki-memory-skeleton');

  const screens = { KiPageSkeleton, KiMemoryPageSkeleton, KiOrganizationMemorySkeleton };
  /** The loading screen in an app whose layout released WerkFlow KI to these organizations. */
  function loadingScreen(Screen: () => React.ReactNode, released: readonly string[]): string {
    const entry = released.length > 0 ? aiNavEntry(released) : undefined;
    return renderToStaticMarkup(
      <ServerNavEntryContext.Provider value={entry}>
        <Screen />
      </ServerNavEntryContext.Provider>,
    );
  }

  const start = loadingScreen(KiPageSkeleton, ['org-1']);
  const chat = loadingScreen(() => <KiPageSkeleton start={false} />, ['org-1']);
  assert.ok(start.includes('Letzte Chats') && !chat.includes('Letzte Chats'));
  assert.ok(chat.includes('<ol') && !start.includes('<ol'));
  assert.ok(loadingScreen(() => <KiPageSkeleton start={false} />, []).includes(NOTICE));

  const memory = loadingScreen(KiMemoryPageSkeleton, ['org-1']);
  const notice = loadingScreen(KiMemoryPageSkeleton, []);
  for (const screen of [memory, notice]) {
    assert.equal(screen.split('data-pattern="form"').length, 2, 'one personal form frame while loading');
    assert.ok(screen.includes('data-pattern-region="header"') && screen.includes('href="/ki"'));
    assert.ok(screen.includes('data-pattern-region="fields"'));
  }
  assert.ok(memory.includes('data-pattern-region="actions"') && memory.includes('Speichern'));
  assert.ok(!memory.includes('Abbrechen'), 'the Back link is the only exit');
  assert.ok(!notice.includes('data-pattern-region="actions"'), 'the release notice has no save action');
  assert.ok(!notice.includes('data-pattern="section"'), 'no editor or versions before release');

  for (const [name, Screen] of Object.entries(screens)) {
    const released = loadingScreen(Screen, ['org-1']);
    assert.ok(!released.includes(NOTICE), `${name}: a released organization loads the placeholders`);
    assert.ok(
      released.includes('data-slot="skeleton"'),
      `${name}: a released organization loads the placeholders`,
    );
    for (const others of [[], ['org-2']])
      assert.ok(
        loadingScreen(Screen, others).includes(NOTICE),
        `${name}: without the release for the active organization, the page's notice`,
      );
  }
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test("WerkFlow KI's loading screens follow the active organization's release", async () => {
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
