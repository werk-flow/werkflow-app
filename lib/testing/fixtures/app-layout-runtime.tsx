import assert from 'node:assert/strict';
import { mock } from 'bun:test';
import { Component, isValidElement, type JSXElementConstructor, type ReactNode } from 'react';

const organizationId = '10000000-0000-4000-8000-000000000001';
/** A function component, not a class: a class component's prototype is a React `Component`. */
function isFunctionComponent<Props>(
  type: string | JSXElementConstructor<Props>,
): type is (props: Props) => ReactNode | Promise<ReactNode> {
  return typeof type === 'function' && !(type.prototype instanceof Component);
}
const leaves = new Map<string, (props: { children?: ReactNode }) => ReactNode>();
for (const [modulePath, exportName] of [
  ['@/components/organization/organization-context', 'OrganizationProvider'],
  ['@/components/organization/organization-realtime-bridge', 'OrganizationRealtimeBridge'],
  ['@/components/organization/organization-client-scope', 'OrganizationClientScope'],
  ['@/components/user/user-profile-provider', 'UserProfileProvider'],
  ['@/components/realtime/realtime-provider', 'RealtimeProvider'],
  ['@/components/ui/banner', 'BannerProvider'],
  ['@/components/ui/open-dialog-context', 'OpenDialogProvider'],
  ['@/components/sidebar/app-shell', 'AppShell'],
  ['@/components/shared/record-navigation', 'RecordNavigation'],
  ['@/components/clock-fab', 'ClockFAB'],
  ['@/components/active-jobs-provider', 'ActiveJobsProvider'],
  ['@/components/clock-state-provider', 'ClockStateProvider'],
  ['@/components/sidebar/app-shell-skeleton', 'AppShellSkeleton'],
] as const) {
  const leaf = ({ children }: { children?: ReactNode }): ReactNode => children;
  leaves.set(exportName, leaf);
  mock.module(modulePath, () => ({ [exportName]: leaf }));
}
mock.module('next/headers', () => ({ cookies: async () => ({ get: () => ({ value: organizationId }) }) }));
mock.module('next/navigation', () => ({
  redirect: () => {
    throw new Error('Unexpected redirect');
  },
}));
let automationOrganizationIds: string[] = [];
mock.module('@/lib/data/cached', () => ({
  getCachedUser: async () => ({ data: { user: { id: 'caller', email: 'synthetic@example.invalid' } } }),
  getCachedMemberships: async () => [{ orgId: organizationId, role: 'admin' }],
  getCachedUserProfile: async () => ({}),
  getAutomationOrganizationIds: async () => automationOrganizationIds,
}));
mock.module('@/lib/org/cookies', () => ({
  CURRENT_ORG_COOKIE: 'current_org_id',
  resolveActiveOrgId: async () => organizationId,
}));
mock.module('@/lib/ai/release-gate', () => ({ isAiReleasedFor: () => false }));
mock.module('@/lib/auth/redirects', () => ({ getAuthenticatedRedirectPath: async () => '/login' }));
let optionalReads = 0;
const heldRead = (): Promise<never> => {
  optionalReads++;
  return new Promise(() => undefined);
};
mock.module('@/lib/time-tracking/clock-state-actions', () => ({
  getCurrentClockState: heldRead,
  getActiveJobIdsForOrg: heldRead,
}));

const { default: AppLayout } = await import('@/app/(app)/layout');
const root = AppLayout({ children: 'Authorized page content' });
const providers: unknown = root.props.children;
if (!isValidElement<{ children: ReactNode }>(providers))
  throw new Error('The route layout must render its providers');
assert.equal(typeof providers.type, 'function');
const render = providers.type;
if (!isFunctionComponent(render)) throw new Error('The route providers must be a function component');
let rendered: ReactNode;
let failure: unknown;
const renderLayout = async (): Promise<void> => {
  rendered = undefined;
  void Promise.resolve(render(providers.props)).then(
    (result) => {
      rendered = result;
    },
    (error: unknown) => {
      failure = error;
    },
  );
  // All required fixture reads resolve immediately; optional reads stay held forever.
  for (let turn = 0; turn < 30; turn++) await Promise.resolve();
  assert.equal(failure, undefined);
  assert.equal(optionalReads, 0, 'Optional clock/job reads must not start in the route layout');
  assert.ok(rendered, 'Authorized route content must be returned while optional reads are unavailable');
};
await renderLayout();
const propsByName = new Map<string, Record<string, unknown>>();
function visit(node: unknown): void {
  if (Array.isArray(node)) {
    node.forEach(visit);
    return;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return;
  for (const [name, component] of leaves) if (node.type === component) propsByName.set(name, node.props);
  visit(node.props.children);
}
visit(rendered);
const clockProviderProps = propsByName.get('ClockStateProvider');
const activeJobsProviderProps = propsByName.get('ActiveJobsProvider');
assert.ok(
  clockProviderProps && activeJobsProviderProps,
  'Both optional providers must be rendered in the route layout',
);
assert.equal(clockProviderProps.initialState, undefined);
assert.equal(activeJobsProviderProps.initialActiveJobIds, undefined);
assert.equal(activeJobsProviderProps.initialOrganizationId, undefined);
// The page content sits in the clock dock's bottom reserve, scoped to the server's organization.
const pageScope = propsByName.get('OrganizationClientScope');
assert.ok(pageScope, 'the layout scopes the page content');
assert.equal(pageScope.organizationId, organizationId, 'the page scope is keyed by the active organization');
const reserve = propsByName.get('AppShell')?.children;
assert.ok(isValidElement<{ children: ReactNode }>(reserve), 'the shell holds the clock dock reserve');
const navigation = reserve.props.children;
assert.ok(isValidElement<{ children: ReactNode }>(navigation));
assert.equal(navigation.type, leaves.get('RecordNavigation'));
assert.equal(navigation.props.children, 'Authorized page content');
// An organization WerkFlow has released neither WerkFlow KI nor the automations to gets no sidebar entry of
// them, and the prop stays absent: its route payloads carry nothing of either (werk-flow/werkflow-planning#530).
const shellProps = propsByName.get('AppShell');
assert.ok(shellProps, 'the layout renders the app shell');
assert.equal('serverNavEntries' in shellProps, false, 'an unreleased organization gets no server entry');

/** The hrefs of the server's sidebar entries after a fresh render, or `absent` without the prop. */
async function serverEntryHrefs(): Promise<unknown> {
  await renderLayout();
  visit(rendered);
  const entries = propsByName.get('AppShell')?.serverNavEntries;
  return Array.isArray(entries) ? entries.map((entry: { href: string }) => entry.href) : 'absent';
}
automationOrganizationIds = [organizationId];
assert.deepEqual(
  await serverEntryHrefs(),
  ['/automationen'],
  'the office of a released organization gets the entry',
);
