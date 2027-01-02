// Rule test: every inventoried screen shows the made-up company's data in a capture, or has its reason why no company can fill it.
// check:changed scans app/**/page.tsx tests/audit/support/company/screens.ts lib/testing/selection/{mobile,standalone}-route-inventory.ts
import { expect, test } from 'bun:test';
import { importLoadingSaxon } from '../../invoicing/fixtures/saxon-import';
import {
  DYNAMIC_PHONE_ROUTES,
  EMPLOYEE_PHONE_ROUTES,
  EMPLOYEE_WORK_PACKS,
  MANAGER_PHONE_ROUTES,
} from '../selection/mobile-route-inventory';
import { STANDALONE_SCREENS } from '../selection/standalone-route-inventory';

const { COMPANY_SCREENS, SCREENS_WITHOUT_DATA } = await importLoadingSaxon(
  () => import('../../../tests/audit/support/company/screens'),
);

const routesOf = (roles: readonly string[]): string[] =>
  COMPANY_SCREENS.filter(({ role }) => roles.includes(role)).map(({ route }) => route);
const reasons = Object.keys(SCREENS_WITHOUT_DATA);

test('every screen of the office and of support shows the company or names its reason', () => {
  const inventory = [
    ...MANAGER_PHONE_ROUTES,
    ...DYNAMIC_PHONE_ROUTES,
    ...STANDALONE_SCREENS.map(({ route }) => route),
  ];
  const covered = [...new Set(routesOf(['admin', 'buero', 'support'])), ...reasons];
  // A route with a screen and a reason is here twice.
  expect(covered.toSorted()).toEqual(inventory.toSorted());
});

test('every screen a field worker opens shows the company', () => {
  const covered = new Set(routesOf(['employee']));
  expect([...EMPLOYEE_PHONE_ROUTES, ...EMPLOYEE_WORK_PACKS].filter((route) => !covered.has(route))).toEqual(
    [],
  );
});

test('every screen names data that proves it is filled, under an id of its own', () => {
  expect(COMPANY_SCREENS.filter(({ shows = [], holds = [] }) => shows.length + holds.length === 0)).toEqual(
    [],
  );
  const ids = COMPANY_SCREENS.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('only the next payment, which Stripe alone knows, may fail on a screen', () => {
  expect(COMPANY_SCREENS.filter(({ failed }) => failed).map(({ id }) => id)).toEqual([
    'admin-einstellungen-abonnement',
  ]);
});
