// Rule test: WerkFlow KI's loading screens hold the line their pages show where WerkFlow has not
// released WerkFlow KI to the active organization, and their own placeholders where it has. The test
// world releases it to no organization, so the rendered comparison never sees the placeholders.
// The Organisation settings load the switch and the link to what WerkFlow KI knows exactly where
// the page shows them. The
// release reaches the browser as the layout's sidebar entry (components/sidebar/ai-nav-entry.tsx).
// The file spawns itself: the replaced organization stays in the child.
import assert from 'node:assert/strict';
import { expect, mock, test } from 'bun:test';
import type { OrgRole } from '@/lib/roles';

const FIXTURE_FLAG = 'KI_LOADING_SCREENS_FIXTURE';
const NOTICE = 'ist für deinen Betrieb noch nicht freigeschaltet.';

async function runFixture(): Promise<void> {
  // The organization context names its server actions; nothing here calls them.
  mock.module('server-only', () => ({}));
  const organization = await import('@/components/organization/organization-context');
  let role: OrgRole = 'buero';
  mock.module('@/components/organization/organization-context', () => ({
    ...organization,
    useOrganization: () => ({ activeOrg: { orgId: 'org-1', role } }),
  }));
  // The settings navigation marks the current route.
  const navigation = await import('next/navigation');
  mock.module('next/navigation', () => ({
    ...navigation,
    usePathname: () => '/einstellungen/organisation',
  }));
  const { renderToStaticMarkup } = await import('react-dom/server');
  const { aiNavEntry } = await import('@/components/sidebar/ai-nav-entry');
  const { ServerNavEntryContext } = await import('@/components/sidebar/server-nav-entry');
  const { UserProfileProvider } = await import('@/components/user/user-profile-provider');
  const { KiPageSkeleton } = await import('@/components/loading-states/ki-page-skeleton');
  const { KiMemoryPageSkeleton } = await import('@/components/loading-states/ki-memory-page-skeleton');
  const { KiOrganizationMemorySkeleton } = await import('@/components/loading-states/ki-memory-skeleton');

  const screens = { KiPageSkeleton, KiMemoryPageSkeleton, KiOrganizationMemorySkeleton };
  /** The loading screen in an app whose layout released WerkFlow KI to these organizations, as the (app) layout
   * holds it: inside the person's profile, which the KI start's greeting names. */
  function loadingScreen(Screen: () => React.ReactNode, released: readonly string[]): string {
    return renderToStaticMarkup(
      <UserProfileProvider>
        <ServerNavEntryContext.Provider value={[aiNavEntry(released)]}>
          <Screen />
        </ServerNavEntryContext.Provider>
      </UserProfileProvider>,
    );
  }

  const start = loadingScreen(KiPageSkeleton, ['org-1']);
  const chat = loadingScreen(() => <KiPageSkeleton start={false} />, ['org-1']);
  assert.ok(
    start.includes('Angebote legt sie nur als Entwurf an'),
    'the office sees the offer draft exception',
  );
  assert.ok(start.includes('Letzte Chats') && !chat.includes('Letzte Chats'));
  assert.ok(chat.includes('<ol') && !start.includes('<ol'));
  assert.ok(loadingScreen(() => <KiPageSkeleton start={false} />, []).includes(NOTICE));
  for (const [href, label] of [
    ['/ki/gedaechtnis', 'Was WerkFlow KI sich merkt'],
    ['/ki', 'Neuer Chat'],
  ])
    assert.match(
      start,
      new RegExp(`<a [^>]*href="${href}"[^>]*>(?:(?!</a>).)*${label}`),
      `${label} leads on`,
    );
  // The start keeps room for the cards the role usually gets, so they land without a jump.
  const starterPlaceholders = (screen: string) => screen.split('data-row-id="chat-starter"').length - 1;
  assert.equal(starterPlaceholders(start), 4, 'the office start keeps room for four cards');
  assert.equal(starterPlaceholders(chat), 0, 'an open chat has no cards');
  role = 'employee';
  assert.equal(
    starterPlaceholders(loadingScreen(KiPageSkeleton, ['org-1'])),
    1,
    "the employee's start keeps room for their one card",
  );
  role = 'buero';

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

  const { OrganizationSettingsSkeleton } = await import(
    '@/components/loading-states/organization-settings-skeleton'
  );
  const SWITCH = 'WerkFlow KI in dieser Organisation nutzen';
  const { AI_NOT_RELEASED, ORGANIZATION_MEMORY_LINK } = await import(
    '@/components/settings/settings-card-texts'
  );
  for (const canEdit of [true, false]) {
    const who = canEdit ? 'Admin' : 'Büro';
    role = canEdit ? 'admin' : 'buero';
    const settings = (released: readonly string[]) =>
      loadingScreen(() => <OrganizationSettingsSkeleton />, released);
    const released = settings(['org-1']);
    assert.ok(released.includes(ORGANIZATION_MEMORY_LINK), `${who}, released: the link's place`);
    assert.equal(released.includes(SWITCH), canEdit, `${who}, released: the switch only for the Admin`);
    assert.ok(!released.includes(AI_NOT_RELEASED), `${who}, released: no line of an unreleased organization`);
    const notReleased = settings(['org-2']);
    assert.ok(!notReleased.includes(ORGANIZATION_MEMORY_LINK), `${who}, not released: no link`);
    assert.ok(!notReleased.includes(SWITCH), `${who}, not released: no switch`);
    assert.equal(
      notReleased.includes(AI_NOT_RELEASED),
      canEdit,
      `${who}, not released: the line only for the Admin`,
    );
  }
}

if (process.env[FIXTURE_FLAG] === '1') {
  await runFixture();
} else {
  test("WerkFlow KI's loading screens and the Organisation settings' KI parts follow the active organization's release", async () => {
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
