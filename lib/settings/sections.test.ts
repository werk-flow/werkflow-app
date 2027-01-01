import { expect, test } from 'bun:test';

import { getSettingsRoute, getSettingsNavigation } from '@/lib/settings/sections';
import type { OrgRole } from '@/lib/roles';

function tabs(role: OrgRole) {
  const [account, organization] = getSettingsNavigation(role).groups;
  return {
    account: account?.items.map((section) => section.label),
    organization: organization?.items.map((section) => section.label),
  };
}

test('the settings redirect already owns the profile loading frame', () => {
  expect(getSettingsRoute('/einstellungen').ownsFrame).toBe(true);
});

// An employee's settings hold their own profile, account, Aufträge columns and
// responsibilities. The organization forms Admin changes stay out of the way,
// and the personal table view sits under „Persönlich“ for every role.
test('an employee sees only their own settings sections', () => {
  expect(tabs('employee')).toEqual({
    account: ['Profil', 'Konto & Sicherheit', 'Aufträge & Projekte'],
    organization: ['Mitarbeiter'],
  });
});

test('Admin and Büro see the organization settings, with the personal table view under „Persönlich“', () => {
  const organization = [
    'Start',
    'Organisation',
    'Dokumente & Briefpapier',
    'Rechnungen',
    'Buchhaltung',
    'Großhändler',
    'Kalender',
    'Zeiterfassung',
    'Mitarbeiter',
    'Kunden',
  ];
  const account = ['Profil', 'Konto & Sicherheit', 'Aufträge & Projekte'];
  expect(tabs('buero')).toEqual({ account, organization });
  // Only Admin exports the whole organization (werk-flow/werkflow-planning#287) and
  // sees WerkFlow's own subscription and invoices (werk-flow/werkflow-planning#252).
  expect(tabs('admin')).toEqual({
    account: [...account, 'Abonnement & Abrechnung'],
    organization: [...organization, 'Datenexport'],
  });
});
