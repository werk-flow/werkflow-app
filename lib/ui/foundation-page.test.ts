// check:changed scans {components/{ui,shared},tests/ui-contracts}/** app/globals.css lib/settings/sections.ts
// Rule test: the living Grundlagen page (tests/ui-contracts/foundation-page.tsx) shows every registry component.
import { describe, expect, test } from 'bun:test';
import {
  glyphOf,
  grundlagenGlyphs,
  registryProbeMarkup,
} from '../../tests/audit/support/drift/registry-render';
import { getSettingsNavigation } from '@/lib/settings/sections';
import { Glob } from 'bun';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dir, '../..');
const DRAWS_NOTHING = 'it draws nothing of its own:';

/** The registry components that the page leaves out, each with its reason. */
const NOT_ON_THE_PAGE: Readonly<Record<string, string>> = {
  'ui/context-menu': 'it opens only at a right click, with the look of DropdownMenu',
  'ui/form': 'it binds a field to its form; the page shows the same parts as Field',
  'ui/open-dialog-context': `${DRAWS_NOTHING} it tracks whether a dialog is open`,
  'ui/photo-viewer': 'it fills the whole screen with one photo',
  'ui/press-feedback-controller': `${DRAWS_NOTHING} it marks the pressed element`,
  'ui/searchable-multi-select': 'the page shows it through searchable-select',
  'ui/searchable-select-popup': 'it is the open list of SearchableSelect and needs a click',
  'ui/searchable-single-select': 'the page shows it through searchable-select',
  'ui/section-error-view': 'SectionError draws it, which the page shows',
  'shared/confirm-action-dialog': 'it adds the request to AlertDialog, which the page shows',
  'shared/dialog-loading-shell': 'it is an empty Dialog while its content downloads',
  'shared/document-original': 'the document viewer needs a signed image or PDF to show the original',
  'shared/embedded-auftraege-lists': 'it is a feature list built from the rows the page shows',
  'shared/embedded-auftraege-section': 'it is a feature section built from the parts the page shows',
  'shared/choice-buttons': 'the page shows it through form-body',
  'shared/field-record-loading':
    'it is the loading view of FieldRecordPage, which the page shows with its content',
  'shared/figures-caption': 'it is the line above the figures of a page; the office-start contract draws it',
  'shared/list-day-page': 'the page around „Dein Tag“; its header and its parts show on their own',
  'shared/list-panes':
    'it fills the height of a page with two scrolling panes; the office-start contract draws it',
  'shared/form-pair': 'the page shows it through form-body',
  'shared/intent-link': 'ListFigures draws it, which the page shows',
  'shared/kept-record': `${DRAWS_NOTHING} it keeps a page's last read and passes it to StaleRegion`,
  'shared/lazy-dialog': `${DRAWS_NOTHING} it downloads a dialog`,
  'shared/list-selection': 'ListPage uses it to swap the phone action with BulkBar in the selection example',
  'shared/live-route-refresh': `${DRAWS_NOTHING} it reads a route again`,
  'shared/logo-image': 'it is the fixed logo picture of the shell and the standalone screens',
  'shared/metadata-discard-question':
    'it is a question of MetadataSection inside AlertDialog, which the page shows',
  'shared/metadata-field-editor':
    'it is the edit row of MetadataSection, downloaded at the click that opens it',
  'shared/metadata-value-row': 'it is one row of MetadataSection, which the page shows',
  'shared/page-action': `${DRAWS_NOTHING} it connects a header button to its dialog`,
  'shared/page-body-keyboard-scroll': `${DRAWS_NOTHING} it makes a page body reachable by keyboard`,
  'shared/pdf-frame': 'it shows a PDF file that the browser draws',
  'shared/record-actions': 'the standard RecordPage example shows its edit, menu, quick and next actions',
  'shared/record-form-frame':
    'it is the path and title of RecordPage above a FormLayout, which the page shows',
  'shared/record-groups': 'the standard RecordPage example shows its sections folded into columns',
  'shared/record-loading-frame':
    'it is the empty RecordPage while the office code downloads; the job page contract compares it',
  'shared/record-navigation': `${DRAWS_NOTHING} it passes the next record's title and loading view to the page`,
  'shared/record-page-frame': 'the page shows it through RecordPage',
  'shared/record-tools-menu': 'the standard RecordPage example shows it at the top right',
  'shared/reload-notice': 'it is a sentence beside an outlined Button, which the page shows',
  'shared/route-redirect': `${DRAWS_NOTHING} it opens another route`,
  'shared/unsent-work-host': `${DRAWS_NOTHING} it is the place of the unsent-work question`,
  'shared/unsent-work-prompt': 'it is a feature question inside Dialog, which the page shows',
  'shared/usable-content': `${DRAWS_NOTHING} it marks content for a measurement`,
};

const files = (pattern: string): string[] => [...new Glob(pattern).scanSync({ cwd: ROOT })].sort();

/** The registry components that a module uses. A type-only or unused import shows nothing and does not count. */
function usedComponents(source: string): string[] {
  return new Bun.Transpiler({ loader: 'tsx', trimUnusedImports: true })
    .scanImports(source)
    .flatMap(({ path }) => /^@\/components\/((?:ui|shared)\/[^/]+)$/.exec(path)?.[1] ?? []);
}

function pageGaps(registry: readonly string[], shown: ReadonlySet<string>, exceptions: readonly string[]) {
  return {
    missing: registry.filter((name) => !shown.has(name) && !exceptions.includes(name)),
    staleExceptions: exceptions.filter((name) => shown.has(name) || !registry.includes(name)),
  };
}

describe('the living Grundlagen page', () => {
  test('shows every registry component or says why not', () => {
    const registry = files('components/{ui,shared}/*.tsx').map((file) =>
      file.replace(/^components\//, '').replace(/\.tsx$/, ''),
    );
    const shown = new Set(
      files('tests/ui-contracts/foundation-*.tsx').flatMap((file) =>
        usedComponents(readFileSync(resolve(ROOT, file), 'utf8')),
      ),
    );
    // Missing: show the component in a block of tests/ui-contracts/foundation-*.tsx, or name it above with a reason.
    expect(pageGaps(registry, shown, Object.keys(NOT_ON_THE_PAGE))).toEqual({
      missing: [],
      staleExceptions: [],
    });
  });

  test('the measured icons come from every page file', () => {
    const render = readFileSync(resolve(ROOT, 'tests/audit/support/drift/registry-render.tsx'), 'utf8');
    // Missing: read the file in grundlagenSources of tests/audit/support/drift/registry-render.tsx.
    expect(
      files('tests/ui-contracts/foundation*.tsx').filter((file) => !render.includes(`join(ROOT, '${file}')`)),
    ).toEqual([]);
  });

  test('the record signs are in the measured registry and its Lucide list', () => {
    const markup = registryProbeMarkup();
    const glyphs = grundlagenGlyphs();
    expect(markup).toMatch(/data-slot="kind-icon" class="[^"]*glyph-job[^"]*bg-background/);
    expect(markup).toMatch(/data-slot="kind-icon" class="[^"]*glyph-job[^"]*bg-muted/);
    for (const name of ['receipt-text', 'image', 'file-text', 'warehouse', 'truck']) {
      expect(markup).toContain(`lucide-${name}`);
      expect(glyphs).toContain(`lucide-${name}`);
    }
  });

  test('shows the icon of every settings area', () => {
    const glyphs = grundlagenGlyphs();
    const areas = getSettingsNavigation('admin').groups.flatMap(({ items }) => items);
    // Missing: add the area to SETTINGS_AREAS in tests/ui-contracts/foundation-markers.tsx.
    expect(areas.filter(({ icon }) => !glyphs.includes(glyphOf(icon))).map(({ label }) => label)).toEqual([]);
  });

  test('a new component, and an exception that no longer holds, fail', () => {
    const shown = new Set(
      usedComponents(`
        import { Button } from '@/components/ui/button';
        import { Badge, type BadgeProps } from '@/components/ui/badge';
        import type { CardProps } from '@/components/ui/card';
        import { Unused } from '@/components/ui/unused';
        export const page = <><Button /><Badge /></>;
      `),
    );
    expect([...shown]).toEqual(['ui/button', 'ui/badge']);
    expect(
      pageGaps(['ui/button', 'ui/badge', 'ui/card', 'ui/label'], shown, ['ui/badge', 'ui/label', 'ui/gone']),
    ).toEqual({ missing: ['ui/card'], staleExceptions: ['ui/badge', 'ui/gone'] });
  });
});
