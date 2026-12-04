// Rule test: all organization client state, including shell providers, remounts on a switch.
// check:changed scans app/(app)/layout.tsx components/organization/organization-client-scope.tsx
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { organizationScopeViolations } from './organization-client-scope';

const layout = readFileSync(resolve(import.meta.dir, '../../app/(app)/layout.tsx'), 'utf8');

test('the app layout scopes its whole client subtree to the server-resolved organization', () => {
  expect(organizationScopeViolations(layout)).toEqual([]);
});

// Reduced from the pre-fix app layout in app#382. The clock outlived its holder and a held
// transition could echo into the next organization's clock. Page-only scoping leaves it outside.
const unscopedClock = `
  <OrganizationProvider initialActiveOrgId={activeOrgId}>
    <RealtimeProvider>
      <ActiveJobsProvider>
        <ClockStateProvider>
          <AppShell initialOrganizationId={activeOrgId}>{children}</AppShell>
          <ClockFAB />
        </ClockStateProvider>
      </ActiveJobsProvider>
    </RealtimeProvider>
  </OrganizationProvider>`;

test('the historical shell offence and a page-only fix both fail with the shared-boundary remedy', () => {
  for (const text of [
    unscopedClock,
    unscopedClock.replace(
      '{children}',
      '<OrganizationClientScope organizationId={activeOrgId}>{children}</OrganizationClientScope>',
    ),
  ])
    expect(organizationScopeViolations(text)).toEqual([
      expect.stringContaining('Wrap the entire OrganizationProvider subtree'),
    ]);
});

test('a sibling outside the scope fails, and only the server organization may key the scope', () => {
  const scoped = (identity: string, sibling = '') =>
    `<OrganizationProvider><OrganizationClientScope organizationId={${identity}}>
      <ClockStateProvider>{children}</ClockStateProvider>
    </OrganizationClientScope>${sibling}</OrganizationProvider>`;
  expect(organizationScopeViolations(scoped('activeOrgId'))).toEqual([]);
  expect(organizationScopeViolations(scoped('activeOrgId', '{/* A layout note. */}'))).toEqual([]);
  expect(organizationScopeViolations(scoped('clientOrgId'))).toEqual([
    expect.stringContaining('server-resolved activeOrgId'),
  ]);
  expect(organizationScopeViolations(scoped('activeOrgId', '<ClockFAB />'))).toEqual([
    expect.stringContaining('entire OrganizationProvider subtree'),
  ]);
});
