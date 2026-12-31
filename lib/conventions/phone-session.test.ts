// Rule test: the phone's sign-out, navigation and native sheet boundaries.
// check:changed scans docs/technical/security.md
// check:changed scans apps/mobile/src/app/{+not-found,_layout}.tsx
// check:changed scans apps/mobile/src/components/ui/sheet.tsx
import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

test('unknown links redirect to Heute within the session-gated stack', () => {
  const layout = readFileSync('apps/mobile/src/app/_layout.tsx', 'utf8');
  expect(layout).toContain('<Gate />');
  expect(layout).toContain('<Stack.Screen name="+not-found"');
  const route = readFileSync('apps/mobile/src/app/+not-found.tsx', 'utf8');
  expect(route).toContain('<Redirect href="/"');
});

test('the sheet reserves Android’s bottom inset outside the scrolling content', () => {
  const sheet = readFileSync('apps/mobile/src/components/ui/sheet.tsx', 'utf8');
  expect(sheet).toMatch(/<ScrollView[^>]*style=\{[^>]*marginBottom: bottom/);
});

test('the iPhone grabber has a fixed header before the scroll view', () => {
  const sheet = readFileSync('apps/mobile/src/components/ui/sheet.tsx', 'utf8');
  // react-native-screens subtracts the first native sibling's height from a form sheet's scroll view.
  expect(sheet).toMatch(/<View collapsable=\{false\} style=\{styles.grabber\} \/>[^<]*<ScrollView/);
  expect(sheet).toMatch(/grabber: \{ height: [1-9]\d*/);
});
