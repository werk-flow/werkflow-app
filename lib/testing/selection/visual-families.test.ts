// Rule test: every page of the inventories has a visual family, and every family has its desktop and phone references in both themes.
// check:changed scans tests/audit/visual/references.spec.ts-snapshots/*
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test } from 'bun:test';
import {
  APP_FAMILIES,
  APP_FAMILY_RUN_ORDER,
  SHELL_REFERENCES,
  STANDALONE_FAMILIES,
  familyReferenceNames,
  shellReferenceName,
  shellStateOf,
} from '../../../tests/audit/support/visual-families';
import {
  DYNAMIC_PHONE_ROUTES,
  EMPLOYEE_PHONE_ROUTES,
  EMPLOYEE_WORK_PACKS,
  MANAGER_PHONE_ROUTES,
} from './mobile-route-inventory';
import { STANDALONE_SCREENS } from './standalone-route-inventory';

// "An accepted screen keeps its look: every page family has a visual
// reference" (werkflow-design, Checklist). The reference list once named 27
// families by hand with six dark images, and nothing tied it to the route
// inventory, so the settings subpages, the onboarding and sign-in screens and
// most dark pages had none (UI audit of 2026-10-15). A family stands for the
// routes that render its page; each family keeps a desktop reference in light
// and dark mode and a phone reference in both modes, image and text.

const SNAPSHOTS = resolve(import.meta.dir, '../../../tests/audit/visual/references.spec.ts-snapshots');
const PLATFORM_SUFFIX = '-linux';

/** Every inventoried page as `<session> <route>`. */
function inventoriedPages(): string[] {
  return [
    ...[...MANAGER_PHONE_ROUTES, ...DYNAMIC_PHONE_ROUTES].map((route) => `admin ${route}`),
    ...[...EMPLOYEE_PHONE_ROUTES, ...EMPLOYEE_WORK_PACKS].map((route) => `employee ${route}`),
    ...STANDALONE_SCREENS.map((screen) => `${screen.session} ${screen.route}`),
  ];
}

/** Every page a family stands for, as `<session> <route>`. */
function familyPages(): string[] {
  return [
    ...APP_FAMILIES.flatMap((family) => family.covers.map((route) => `${family.role} ${route}`)),
    ...STANDALONE_FAMILIES.map((family) => {
      const screen = STANDALONE_SCREENS.find((entry) => entry.route === family.screen);
      return `${screen?.session ?? 'unknown'} ${family.screen}`;
    }),
  ];
}

/** The reference names a set of family ids requires, with the image and the text file. */
function requiredFiles(ids: readonly string[]): string[] {
  return ids.flatMap((id) =>
    familyReferenceNames(id).flatMap((name) => [
      `${name}${PLATFORM_SUFFIX}.png`,
      `${name}${PLATFORM_SUFFIX}.txt`,
    ]),
  );
}

/** The files of the app shell's own references. */
function shellFiles(): string[] {
  return SHELL_REFERENCES.flatMap(({ role, device, state }) =>
    (['light', 'dark'] as const).flatMap((scheme) =>
      ['png', 'txt'].map(
        (type) => `${shellReferenceName(role, device, state, scheme)}${PLATFORM_SUFFIX}.${type}`,
      ),
    ),
  );
}

test('the shell references cover every role, device and state', () => {
  // Stated here, not derived: a role, device or state dropped from the table must fail.
  expect(SHELL_REFERENCES.map(({ role, device, state }) => `${role} ${device} ${state}`).toSorted()).toEqual([
    'admin desktop aufgaben',
    'admin desktop einstellungen',
    'admin desktop meldungen',
    'admin desktop ruhe',
    'admin phone aufgaben',
    'admin phone ruhe',
    'buero desktop aufgaben',
    'buero phone aufgaben',
    'employee desktop aufgaben',
    'employee desktop einstellungen',
    'employee desktop meldungen',
    'employee desktop ruhe',
    'employee phone aufgaben',
    'employee phone ruhe',
  ]);
});

test('the current entry has the same accepted colours for every role', () => {
  // Its box may differ: the desktop's rows are lower where a role has more of them.
  for (const device of ['desktop', 'phone'] as const)
    for (const scheme of ['light', 'dark'] as const) {
      const looks = (['admin', 'buero', 'employee'] as const).map((role) => {
        const name = `${shellReferenceName(role, device, 'aufgaben', scheme)}${PLATFORM_SUFFIX}.txt`;
        return (
          readFileSync(resolve(SNAPSHOTS, name), 'utf8')
            .match(/^Current entry: .+?(?=, box)/gm)
            ?.join() ?? role
        );
      });
      expect(looks[0], `${device} ${scheme}`).toMatch(/^Current entry: [^,]+/);
      expect(new Set(looks).size, `${device} ${scheme}`).toBe(1);
    }
});

test('every app family finds the reference of the shell around it', () => {
  const shells = SHELL_REFERENCES.map(({ role, device, state }) => `${role} ${device} ${state}`);
  for (const { id, role, covers } of APP_FAMILIES)
    for (const route of covers) {
      for (const device of ['desktop', 'phone'] as const)
        expect(shells, `${id} on the ${device}`).toContain(
          `${role} ${device} ${shellStateOf(route, device)}`,
        );
    }
});

test('every page of the inventories belongs to exactly one visual family', () => {
  const covered = familyPages();
  expect(covered.filter((page, index) => covered.indexOf(page) !== index)).toEqual([]);
  expect(covered.toSorted()).toEqual(inventoriedPages().toSorted());
});

test('family ids are unique', () => {
  const ids = [...APP_FAMILIES, ...STANDALONE_FAMILIES].map((family) => family.id);
  expect(new Set(ids).size).toBe(ids.length);
});

test('the invoice release reference requires loaded queue content and accepts an empty queue', () => {
  const queue = APP_FAMILIES.find((family) => family.id === 'rechnungen-freigabe');
  expect(queue?.readyText).toBeDefined();
  expect('Keine Rechnung wartet auf Freigabe').toMatch(queue?.readyText ?? /^$/);
  expect('Unauffällig').toMatch(queue?.readyText ?? /^$/);
  expect('Die Freigabe konnte nicht geladen werden').not.toMatch(queue?.readyText ?? /^$/);
  expect('Zu viele Rechnungen warten').not.toMatch(queue?.readyText ?? /^$/);
});

test('every family has its desktop and phone references in light and dark, the app shell has its own, and no reference is orphaned', () => {
  const ids = [...APP_FAMILIES, ...STANDALONE_FAMILIES].map((family) => family.id);
  const present = new Set(readdirSync(SNAPSHOTS));
  const required = [...requiredFiles(ids), ...shellFiles()];
  expect(required.filter((file) => !present.has(file))).toEqual([]);
  expect([...present].filter((file) => !required.includes(file)).toSorted()).toEqual([]);
});

test('probe: a missing dark reference and a page without a family are reported', () => {
  expect(requiredFiles(['probe'])).toContain('probe-desktop-dark-linux.png');
  expect(requiredFiles(['probe'])).toContain('probe-phone-light-linux.txt');
  expect(requiredFiles(['probe'])).toContain('probe-phone-dark-linux.png');
  expect(inventoriedPages()).toContain('admin /einstellungen/kunden');
  expect(inventoriedPages()).toContain('newcomer /onboarding/start');
});

test('the calendar families run after every family that shows a visual job, and the run order keeps every family', () => {
  // The calendar preparation plans the visual jobs; a list or detail rendered after it would show those visits.
  const order = APP_FAMILY_RUN_ORDER.map((family) => family.id);
  expect(order.toSorted()).toEqual(APP_FAMILIES.map((family) => family.id).toSorted());
  const firstCalendar = APP_FAMILY_RUN_ORDER.findIndex((family) => family.calendarWeek);
  expect(APP_FAMILY_RUN_ORDER.slice(firstCalendar).map((family) => family.id)).toEqual([
    'kalender',
    'handwerker-kalender',
  ]);
});

test('the retained invoice is uploaded after the inbox and the account deletion choices are captured', () => {
  const order = APP_FAMILY_RUN_ORDER.map((family) => family.id);
  for (const id of ['rechnungen-eingang', 'einstellungen-konto-sicherheit']) {
    expect(order).toContain(id);
    expect(order.indexOf('eingangsrechnung')).toBeGreaterThan(order.indexOf(id));
  }
});
