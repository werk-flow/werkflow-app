import { openComparison } from './open-comparison';
import { join } from 'node:path';
import { showAppFonts } from '../audit/support/app-fonts';
import { switchScheme } from '../../lib/testing/scheme';
import { appFonts } from './app-fonts';
import { expect, test, type Page } from '@playwright/test';
import { grundlagenFindings } from '../../lib/testing/drift/grundlagen';
import type { RecordExample } from './foundation-record';
import { fieldRecordLayout } from '../../lib/testing/drift/field-record-layout';
import { recordColumns } from '../../lib/testing/drift/record-layouts';
import { layoutFindings } from '../../lib/testing/drift/layout-measure';
import {
  arrangementAt,
  type Arrangement,
  type Layout,
  type LayoutWidth,
} from '../../lib/testing/drift/layouts';
import { SCOPE_ROOT, inScope, outermostPatterns, type Scope } from '../../lib/testing/drift/patterns';
import { captureTarget } from '../audit/support/drift/check';
import { KI_PANEL_LAYOUT } from '../../lib/testing/drift/ki-layouts';
import { grundlagenReference, placeGrundlagenProbes } from '../audit/support/drift/registry';
import type { LayoutFault, LayoutPage } from './drift-layout-fixture';
import {
  answerFieldEditor,
  fieldEditorLoads,
  holdFieldEditor,
  answerHeldWrite,
  expectHeldWrite,
  openContractFixture,
} from './open-fixture';

// Planted-defect proofs of the layout check (lib/testing/drift/layout-measure.ts, #848 "No drift", rule 5):
// each page arranged as its layout says passes, and each planted fault fails. The page carries the app's
// compiled stylesheet, so widths and breakpoints are the app's.

const BULK_BAR = {
  pattern: 'bulk-bar',
  floats: true,
  when: 'selected',
  rows: [['count', 'actions', 'clear']],
} as const;

/** The registry parts the chat page's design draws: a row per chat, and a marker in the answer. */
const CHAT_PARTS = { chats: ['list-row'], conversation: ['marker'] } as const;

const recordInside = { main: ['next'] } as const;
const recordParts = { next: ['kind-icon', 'button'] } as const;
const LAYOUTS = {
  field: fieldRecordLayout('ready'),
  record: {
    pattern: 'record-page',
    375: {
      rows: ['header', 'quick', 'main', 'facts'],
      inside: recordInside,
      components: { ...recordParts, quick: ['button'] },
    },
    1280: { rows: ['header', ['facts', 'main']], inside: recordInside, components: recordParts },
    1920: {
      rows: ['header', ['facts', 'main', 'side']],
      inside: recordInside,
      components: { ...recordParts, side: ['empty-state'] },
    },
  },
  list: {
    pattern: 'list-page',
    375: { rows: ['header', 'tools', 'tabs', 'results', 'primary'], nested: { results: BULK_BAR } },
    1280: {
      rows: ['header', ['tabs', 'tools', 'filters'], 'results'],
      inside: { header: ['primary'] },
      nested: { results: BULK_BAR },
    },
  },
  chat: {
    pattern: 'chat-page',
    375: {
      rows: ['conversation'],
      inside: { conversation: ['header', 'chats', 'composer'] },
      docked: ['composer'],
      components: CHAT_PARTS,
    },
    1280: {
      rows: [['chats', 'conversation']],
      inside: { conversation: ['header', 'composer'] },
      docked: ['composer'],
      components: CHAT_PARTS,
    },
  },
  form: {
    pattern: 'form',
    375: { rows: ['header', 'fields', 'actions'] },
    1280: { rows: ['header', 'fields', 'actions'] },
  },
  dialog: {
    pattern: 'dialog',
    scope: 'layer',
    375: {
      rows: ['header', 'body'],
      components: { body: ['dialog-body'] },
      nested: { body: { pattern: 'form', rows: ['fields', 'actions'], docked: ['actions'] } },
    },
    1280: {
      rows: ['header', 'body'],
      components: { body: ['dialog-body'] },
      nested: { body: { pattern: 'form', rows: ['fields', 'actions'], docked: ['actions'] } },
    },
  },
} as const satisfies Record<LayoutPage, Layout>;

const HEADING: Record<LayoutPage, string> = {
  field: 'Einsatz',
  record: 'Heizkörper im Dachgeschoss bleiben kalt',
  list: 'Aufträge',
  chat: 'KI-Assistent',
  form: 'Mitarbeiter',
  dialog: 'Aufträge',
};

type Shown = { example?: RecordExample; page: LayoutPage; fault?: LayoutFault; selected?: boolean };

async function show(page: Page, width: LayoutWidth, shown: Shown): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript((layout) => {
    window.uiContractDriftLayout = layout;
  }, shown);
  await openContractFixture(page, 'drift-layouts', {
    stylesheet: true,
    heading:
      shown.page === 'record' && (shown.example === 'loading' || shown.example === 'no-step')
        ? 'Details'
        : HEADING[shown.page],
    ...(shown.page === 'record' && { extraCss: appFonts() }),
  });
  if (shown.page === 'record') await showAppFonts(page);
}

/** The layout check's findings, as the drift check runs it: in the layout's scope, the root alone in it. */
async function problems(
  page: Page,
  width: LayoutWidth,
  shown: Shown,
  selected = shown.selected ?? false,
): Promise<string[]> {
  const layout: Layout =
    shown.page === 'field' && (shown.example === 'loading' || shown.example === 'no-step')
      ? fieldRecordLayout(shown.example)
      : LAYOUTS[shown.page];
  const scope: Scope = layout.scope ?? 'main';
  return inScope(page, scope, async () => {
    expect(await outermostPatterns(page)).toEqual([layout.pattern]);
    const arrangement = arrangementAt(layout, width);
    const found = await layoutFindings(page, { pattern: layout.pattern, arrangement, selected });
    return found.map(({ found: problem }) => problem);
  });
}

for (const width of [375, 1280] as const)
  for (const shown of [
    { page: 'list' },
    { page: 'list', selected: true },
    { page: 'chat' },
    { page: 'form' },
    { page: 'dialog' },
  ] as const)
    test(`the ${shown.page} page${'selected' in shown ? ' with rows selected' : ''} keeps its layout at ${width} px`, async ({
      page,
    }) => {
      await show(page, width, shown);
      expect(await problems(page, width, shown)).toEqual([]);
    });

for (const width of [375, 1280, 1920] as const)
  for (const example of ['ready', 'loading', 'no-step'] as const)
    test(`the field record keeps its ${example} layout at ${width} px`, async ({ page }) => {
      const shown = { page: 'field', example } as const;
      await show(page, width, shown);
      expect(await problems(page, width, shown)).toEqual([]);
      if (example === 'ready') return;
      const next = page.getByRole('main').locator('[data-pattern-region="next"]');
      if (example === 'no-step') await expect(next).toHaveCount(0);
      else await expect(next.locator('[data-slot="skeleton"]')).toBeVisible();
      const ready = await problems(page, width, { page: 'field' });
      expect(ready).toContain(
        example === 'no-step'
          ? 'record-page: next is named, but does not show'
          : 'record-page: button does not render in next',
      );
    });

test('a field action must leave the last row reachable above the clock', async ({ page }) => {
  const shown = { page: 'field' } as const;
  await show(page, 375, shown);
  const end = page.getByRole('button', { name: 'Arbeitszeit beenden' });
  await page
    .getByRole('main')
    .locator('[data-page-body]')
    .evaluate((body) => {
      body.scrollTop = body.scrollHeight;
    });
  await expect(end).toBeInViewport({ ratio: 1 });
  expect(await problems(page, 375, shown)).toEqual([]);
  await page.addStyleTag({ content: '[data-pattern-region="next"] {margin-top:-20px}' });
  expect(await problems(page, 375, shown)).toContain(
    'record-page: next starts above the end of the row before it in the top',
  );
});

test('the field layout detects a missing quick link and an undocked action on a phone', async ({ page }) => {
  const shown = { page: 'field' } as const;
  await show(page, 375, shown);
  await page.addStyleTag({
    content: '[data-pattern-region="quick"] {display:none} [data-pattern-region="next"] {margin-bottom:20px}',
  });
  const found = await problems(page, 375, shown);
  expect(found).toContain('record-page: quick is named, but does not show');
  expect(found).toContainEqual(expect.stringMatching(/^record-page: next ends at .*not at the root/));
});

test('the field action stays inside its dock above the clock', async ({ page }) => {
  const shown = { page: 'field' } as const;
  await show(page, 375, shown);
  await page.addStyleTag({
    content:
      '[data-pattern-region="next"] {height:52px} [data-pattern-region="next"] button:first-child {position:fixed;bottom:0}',
  });
  const missing = 'record-page: button does not render in next';
  expect(await problems(page, 375, shown)).toContain(missing);
  // A second, correctly docked control must not hide the displaced primary.
  await page.getByRole('button', { name: 'Arbeitszeit beenden' }).evaluate((other) => {
    document.querySelector('[data-pattern-region="next"]')?.append(other);
  });
  expect(await problems(page, 375, shown)).toContain(missing);
});

test('a fixed primary escapes a clipped dock beside a second button, but its display-none twin does not count', async ({
  page,
}) => {
  const shown = { page: 'field' } as const;
  await show(page, 375, shown);
  await page.getByRole('button', { name: 'Arbeitszeit beenden' }).evaluate((other) => {
    document.querySelector('[data-pattern-region="next"]')?.append(other);
  });
  await page.addStyleTag({
    content:
      '[data-pattern-region="next"] {height:52px;overflow:hidden} [data-pattern-region="next"] button:first-child {position:fixed;bottom:0}',
  });
  const primary = page.getByRole('button', { name: 'Einsatz abschließen' });
  await expect(primary).toBeInViewport();
  await primary.evaluate((button) => {
    const box = button.getBoundingClientRect();
    if (!button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)))
      throw new Error('The fixed primary must be reachable over the clock');
  });
  expect(await problems(page, 375, shown)).toContain('record-page: button does not render in next');
  await primary.evaluate((button) => (button.style.display = 'none'));
  expect(await problems(page, 375, shown)).toEqual([]);
});

for (const [region, other, slot] of [
  ['side', 'main', 'button'],
  ['main', 'side', 'tabs-list'],
] as const)
  test(`the field layout detects an empty ${region} work column even if the grid stretches it`, async ({
    page,
  }) => {
    const shown = { page: 'field' } as const;
    await show(page, 1920, shown);
    await page
      .getByRole('main')
      .locator(`[data-pattern-region="${region}"]`)
      .evaluate((source, to) => {
        document.querySelector(`[data-pattern-region="${to}"]`)?.append(...source.childNodes);
      }, other);
    expect(await problems(page, 1920, shown)).toContain(`record-page: ${slot} does not render in ${region}`);
  });

for (const width of [1280, 1920] as const) {
  test(`the field action at ${width} px is present once and belongs to the header`, async ({ page }) => {
    const shown = { page: 'field' } as const;
    await show(page, width, shown);
    const next = page.getByRole('main').locator('[data-pattern-region="next"]');
    await next.evaluate((node) => document.querySelector('[data-pattern-region="main"]')?.prepend(node));
    expect(await problems(page, width, shown)).toContain('record-page: next stands in main, not in header');
    await next.evaluate((node) => node.after(node.cloneNode(true)));
    expect(await problems(page, width, shown)).toContain('record-page: next shows 2 times');
  });

  test(`the field layout refuses reversed columns at ${width} px`, async ({ page }) => {
    const shown = { page: 'field' } as const;
    await show(page, width, shown);
    await page.addStyleTag({ content: '[data-pattern-region="facts"] {order:-1}' });
    expect(await problems(page, width, shown)).toContain('record-page: facts starts left of the end of main');
  });
}

for (const [fault, content, finding] of [
  [
    'a narrow tab list inside a full-width holder',
    '[data-slot="tabs-list"] {width:50%}',
    'the strip must span both work tracks',
  ],
  [
    'swapped work tracks',
    '[data-pattern-region="side"] {grid-area:2/1}',
    'steps and side must stand left to right in equal tracks',
  ],
  [
    'unequal work tracks',
    '[data-pattern-region="side"] {width:80%;justify-self:end}',
    'steps and side must stand left to right in equal tracks',
  ],
  [
    'staggered work',
    '[data-pattern-region="side"] {margin-top:20px}',
    'steps and side must start together below the strip',
  ],
  [
    'missing steps',
    '[data-field-tab="work"]:not([data-pattern-region]) {display:none}',
    'expected one populated steps track below main',
  ],
  [
    'empty steps',
    '[data-field-tab="work"]:not([data-pattern-region]) > * {display:none}',
    'expected one populated steps track below main',
  ],
  [
    'missing photos and proofs',
    '[data-pattern-region="side"] {display:none}',
    'side is named, but does not show',
  ],
  [
    'missing proofs',
    '[data-pattern-region="side"] > :last-child {display:none}',
    'side needs photos and proofs',
  ],
  [
    'proofs moved into steps',
    '[data-pattern-region="side"] > :last-child {transform:translateX(-100%)}',
    'work content must stay in its track',
  ],
  ['a missing action', '[data-pattern-region="next"] {display:none}', 'next is named, but does not show'],
] as const)
  test(`the wide field record rejects ${fault}`, async ({ page }) => {
    const shown = { page: 'field' } as const;
    await show(page, 1920, shown);
    await page.addStyleTag({ content });
    expect(await problems(page, 1920, shown)).toContain(`record-page: ${finding}`);
  });

for (const example of ['loading', 'no-step'] as const)
  test(`the wide ${example} strip must also span both work tracks`, async ({ page }) => {
    const shown = { page: 'field', example } as const;
    await show(page, 1920, shown);
    await page.addStyleTag({ content: '[data-pattern-region="main"] {width:50%}' });
    expect(await problems(page, 1920, shown)).toContain('record-page: the strip must span both work tracks');
  });

test('the wide field record rejects two actions in the same next region', async ({ page }) => {
  const shown = { page: 'field' } as const;
  await show(page, 1920, shown);
  await page
    .getByRole('button', { name: 'Einsatz abschließen' })
    .evaluate((button) => button.after(button.cloneNode(true)));
  expect(await problems(page, 1920, shown)).toContain('record-page: next shows 2 actions');
});

function recordProblems(page: Page, width: LayoutWidth, loading = false) {
  const columns = recordColumns(width, {
    facts: ['kunde', 'ort'],
    main: ['details', 'termin'],
    afterMain: ['material'],
    afterFacts: ['dateien'],
    continuation: ['notiz'],
    history: ['verlauf'],
  });
  return page.evaluate(
    ({ columns, loading, width }) => {
      const issues: string[] = [];
      const rect = (id: string) => {
        const element = document.getElementById(id);
        if (!element || !element.checkVisibility()) throw new Error('Missing record section ' + id);
        return element.getBoundingClientRect();
      };
      const next = document.querySelector('[data-pattern-region="next"]')?.getBoundingClientRect();
      const main = document.querySelector('[data-pattern-region="main"]')?.getBoundingClientRect();
      if (!next || next.top !== main?.top || next.bottom > rect('details').top)
        issues.push('next is not first');
      let right = 0;
      for (const column of columns) {
        let previous: DOMRect | undefined;
        for (const id of column) {
          const box = rect(id);
          if (previous && (box.left !== previous.left || box.top < previous.bottom))
            issues.push(id + ' is out of order');
          if (!previous && box.left < right) issues.push(id + ' crosses columns');
          if (
            loading &&
            !document.getElementById(id)?.querySelector('[data-slot="skeleton"]')?.checkVisibility()
          )
            issues.push(id + ' lacks a placeholder');
          previous = box;
        }
        right = previous?.right ?? right;
      }
      const retry = document.querySelector('#dateien [role="alert"] button');
      if (!loading && !retry?.checkVisibility({ visibilityProperty: true })) issues.push('missing retry');
      if (width === 1280 && rect('dateien').top - rect('ort').bottom !== 22)
        issues.push('files wait for work');
      if (width !== 1920 && rect('material').top - rect('termin').bottom !== (width === 375 ? 26 : 30))
        issues.push('material waits for facts');
      if (width === 1920 && rect('dateien').top - rect('material').bottom !== 30)
        issues.push('files wait for work');
      return issues;
    },
    { columns, loading, width },
  );
}

for (const width of [375, 1280, 1920] as const) {
  test(`record groups fold independently at ${width} px`, async ({ page }) => {
    await show(page, width, { page: 'record', example: 'refused' });
    expect(await problems(page, width, { page: 'record' })).toEqual([]);
    expect(await recordProblems(page, width)).toEqual([]);
    await page.evaluate(() => {
      const facts = document.getElementById('kunde');
      if (facts) facts.style.height = '800px';
    });
    expect(await recordProblems(page, width)).toEqual([]);
  });
  test(`the record loader keeps the first section in place at ${width} px`, async ({ page, context }) => {
    await show(page, width, { page: 'record', example: 'loading' });
    expect(await recordProblems(page, width, true)).toEqual([]);
    const ready = await context.newPage();
    await show(ready, width, { page: 'record' });
    const firstSectionTop = (view: Page) =>
      view.getByRole('region', { name: 'Details' }).evaluate(async (section) => {
        await document.fonts.ready;
        return section.getBoundingClientRect().top;
      });
    expect(await firstSectionTop(page)).toBe(await firstSectionTop(ready));
    await ready.close();
  });
}

for (const example of ['files-only', 'ready'] as const) {
  test(`the wide record divider spans the column (${example})`, async ({ page }) => {
    await show(page, 1920, { page: 'record', example });
    const uncovered = await page
      .getByRole('main')
      .locator('.record-columns')
      .evaluate((grid) => {
        const column = grid.getBoundingClientRect();
        let edge = column.top;
        for (const fold of grid.querySelectorAll('.record-fold')) {
          const { top, bottom } = fold.getBoundingClientRect();
          if (top !== edge || !parseFloat(getComputedStyle(fold).borderLeftWidth)) break;
          edge = bottom;
        }
        return column.bottom - edge;
      });
    expect(uncovered).toBe(0);
  });
}

test('misplaced next, displaced files and a hidden retry fail independently', async ({ page }) => {
  await show(page, 1280, { page: 'record', example: 'refused' });
  await page.addStyleTag({
    content:
      '[data-pattern-region="next"] {order:1} .record-fold:has(#dateien) > div {order:-1} #dateien button {display:none}',
  });
  expect(await recordProblems(page, 1280)).toEqual(
    expect.arrayContaining(['next is not first', 'dateien is out of order', 'missing retry']),
  );
});

test('folding keeps the editor mounted and the failed group retries on its own', async ({ page }) => {
  await show(page, 375, { page: 'record', example: 'refused' });
  const editor = page.getByRole('textbox', { name: 'Notiz' });
  await editor.fill('Am Montag');
  for (const width of [1280, 1920, 375]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('Am Montag');
  }
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByRole('region', { name: 'Dokumente' }).getByText('Wartungsbericht')).toBeVisible();
  await expect(editor).toHaveValue('Am Montag');
  await page.getByRole('button', { name: 'Rückruf erledigt' }).click();
  await expect(page.getByRole('main').getByText('Die Anfrage ist abgeschlossen.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rückruf erledigt' })).toHaveCount(0);
});

for (const width of [375, 1280, 1920] as const) {
  test(`record facts and rows keep their tracks while loading at ${width} px`, async ({ page, context }) => {
    const loading = await context.newPage();
    await Promise.all([
      show(page, width, { page: 'record' }),
      show(loading, width, { page: 'record', example: 'loading' }),
    ]);
    // The isolated fixture has no sidebar. Reserve its space on desktop.
    if (width !== 375) {
      for (const view of [page, loading])
        await view.getByRole('main').evaluate((main) => {
          main.style.marginInlineStart = '248px';
        });
    }
    const geometry = (view: Page) =>
      view
        .getByRole('main')
        .locator('dl, [data-slot="list-row"]')
        .evaluateAll((items) =>
          items.map((item) => [item.clientWidth, item.clientHeight, getComputedStyle(item).cursor]),
        );
    const filled = await geometry(page);
    expect(filled).toHaveLength(7);
    expect(await geometry(loading)).toEqual(filled);
    await expect(
      loading.getByRole('main').locator('dl button, [data-slot="list-row"] a, a[data-slot="list-row"]'),
    ).toHaveCount(0);
    if (width === 375) {
      // The pencil of a field worker's phone is 44 px high, and its place is held while loading.
      const heights = await Promise.all(
        [page, loading].map((view) =>
          view
            .getByRole('main')
            .locator('dl')
            .evaluate((list) => {
              document.body.firstElementChild?.setAttribute('data-field-worker', '');
              const { height } = list.getBoundingClientRect();
              document.body.firstElementChild?.removeAttribute('data-field-worker');
              return height;
            }),
        ),
      );
      expect(heights[0]).toBeGreaterThan(75);
      expect(heights[1]).toBe(heights[0]);
    }
    await loading.close();
    const material = page.getByRole('region', { name: 'Material' });
    const name = await material.getByText('Kupferrohr').boundingBox();
    const quantity = await material.getByText('12 m').boundingBox();
    expect(name && quantity && quantity.y >= name.y + name.height).toBe(width !== 1280);
    const facts = page.getByRole('region', { name: 'Kunde', exact: true }).locator('dl');
    await expect(facts.getByRole('definition')).toHaveText(['Anna Beispiel', 'Vormittags', '—']);
    expect(
      await facts.evaluate((list) => {
        const label = list.querySelector('dt')?.getBoundingClientRect();
        const value = list.querySelector('dd')?.getBoundingClientRect();
        const pencil = list.querySelector('button')?.getBoundingClientRect();
        return [
          label?.width,
          value && label && value.left - label.right,
          getComputedStyle(list).rowGap,
          pencil?.right === value?.right,
        ];
      }),
    ).toEqual([96, 12, '6px', true]);
    // Three lines at 1.5 with two gaps of 6 px. The pencil never makes its line taller.
    expect((await facts.boundingBox())?.height).toBe(width === 375 ? 75 : 70.5);
    const segments = page.getByRole('region', { name: 'Details' }).locator('[aria-hidden="true"] > span');
    expect(
      await segments.evaluateAll((items) =>
        items.map((item) => [item.getBoundingClientRect().width, item.getBoundingClientRect().height]),
      ),
    ).toEqual([
      [22, 8],
      [22, 8],
      [22, 8],
    ]);
    const visits = page.getByRole('region', { name: 'Termin' });
    const link = visits.getByRole('link');
    await expect(link).toHaveAttribute('href', '#notiz');
    expect(
      await link.evaluate((row) => {
        const date = row.firstElementChild?.getBoundingClientRect();
        const title = row.lastElementChild?.firstElementChild?.getBoundingClientRect();
        const pill = row.lastElementChild?.lastElementChild?.getBoundingClientRect();
        return [
          date?.width,
          date && title && title.left - date.right,
          pill && title && pill.top >= title.bottom,
        ];
      }),
    ).toEqual(width === 375 ? [96, 6, true] : [110, 16, false]);
    const [day, time] = await Promise.all(
      ['12.12.2026', '08:00 – 09:00'].map((text) =>
        visits.getByText(text, { exact: true }).evaluate((line) => {
          const { fontFamily, fontSize, fontWeight, color } = getComputedStyle(line);
          return { style: { fontFamily, fontSize, fontWeight, color }, height: line.clientHeight };
        }),
      ),
    );
    // Date and time read as one plain value, each on one line.
    expect(time?.style).toEqual(day?.style);
    expect(day?.style.fontWeight).toBe('400');
    expect([day?.height, time?.height]).toEqual([20, 16]);
    const files = page.getByRole('region', { name: 'Dokumente' });
    await expect(files.getByRole('link', { name: /Wartungsbericht/ })).toHaveAttribute('href', '#notiz');
    expect(
      (
        await files
          .getByRole('link', { name: /Wartungsbericht/ })
          .locator('> svg')
          .boundingBox()
      )?.width,
    ).toBe(width === 375 ? 20 : 18);
    await expect(files.getByRole('link', { name: 'Zum Verlauf' })).toHaveAttribute('href', '#verlauf');
    await expect(page.getByRole('region', { name: 'Verlauf' }).getByRole('link')).toHaveCount(0);
  });
}

test('a compact field keeps a refused draft and switches by keyboard only after discard', async ({
  page,
}) => {
  await show(page, 1280, { page: 'record' });
  const facts = page.getByRole('region', { name: 'Kunde', exact: true }).locator('dl');
  const first = facts.getByRole('button', { name: 'Name bearbeiten' });
  const second = facts.getByRole('button', { name: 'Erreichbar bearbeiten' });
  await first.press('Enter');
  const editor = facts.getByRole('textbox');
  await expect(editor).toBeFocused();
  expect(
    await editor.evaluate((input) => input.clientWidth >= (input.closest('dl')?.clientWidth ?? Infinity) - 2),
  ).toBe(true);
  await editor.fill('Anna');
  await editor.press('Enter');
  await expectHeldWrite(page, 'metadata');
  await expect(second).toBeDisabled();
  await expect(facts.getByRole('button', { name: 'Speichern' })).toHaveAttribute('aria-busy', 'true');
  await answerHeldWrite(page, 'failed');
  await expect(facts.getByRole('alert')).toBeVisible();
  await expect(editor).toHaveValue('Anna');
  await editor.fill('Anna B.');
  await expect(facts.getByRole('alert')).toHaveCount(0);
  await second.press('Enter');
  await page.getByRole('button', { name: 'Verwerfen und wechseln' }).press('Enter');
  await expect(editor).toHaveValue('Vormittags');
  await expect(editor).toBeFocused();
  await editor.fill('Morgens');
  await editor.press('Enter');
  await expectHeldWrite(page, 'metadata', 'metadata');
  await answerHeldWrite(page, null);
  await expect(facts.getByText('Morgens')).toBeVisible();
  await expect(facts.getByText('Anna Beispiel')).toBeVisible();
});

test('a compact switch focuses every kind of control, and Escape returns to the pencil', async ({ page }) => {
  await show(page, 1280, { page: 'record', example: 'field-types' });
  const facts = page.getByRole('region', { name: 'Kunde', exact: true }).locator('dl');
  const pencil = (field: string) => facts.getByRole('button', { name: `${field} bearbeiten` });
  for (const [field, control] of [
    ['Datum', facts.getByRole('group', { name: 'Datum' }).getByRole('group')],
    ['Uhrzeit', facts.getByRole('group', { name: 'Uhrzeit' }).getByRole('group')],
    ['Art', facts.getByRole('combobox')],
  ] as const) {
    await pencil(field).press('Enter');
    await expect(control).toBeFocused();
    await pencil('Name').press('Enter');
    await facts.getByRole('textbox').fill('Anna');
    await pencil(field).press('Enter');
    await page.keyboard.press('Escape');
    await expect(pencil(field)).toBeFocused();
    await pencil(field).press('Enter');
    await page.getByRole('button', { name: 'Verwerfen und wechseln' }).press('Enter');
    await expect(control).toBeFocused();
  }
});

test('a field control downloads on intent, and the press opens its row before it arrives', async ({
  page,
}) => {
  await show(page, 1280, { page: 'record', example: 'field-types' });
  await holdFieldEditor(page);
  const facts = page.getByRole('region', { name: 'Kunde', exact: true }).locator('dl');
  const pencil = (field: string) => facts.getByRole('button', { name: `${field} bearbeiten` });
  const row = facts.getByRole('group', { name: 'Art', exact: true });

  await pencil('Name').click();
  await expect(facts.getByRole('textbox')).toBeFocused();
  expect(await fieldEditorLoads(page)).toBe(0);
  await pencil('Art').hover();
  expect(await fieldEditorLoads(page)).toBe(1);

  const firstFrame = await pencil('Art').evaluate(async (button: HTMLElement) => {
    button.click();
    await new Promise(requestAnimationFrame);
    const opened = document.querySelector('[role="group"][aria-label="Art"]');
    return {
      busy: opened?.querySelector('[aria-busy="true"]') !== null,
      buttons: [...(opened?.querySelectorAll('button') ?? [])].map((entry) => entry.textContent),
    };
  });
  expect(firstFrame).toEqual({ busy: true, buttons: ['Speichern', 'Abbrechen'] });
  const heldHeight = (await row.boundingBox())?.height;

  await answerFieldEditor(page, false);
  await expect(row.getByRole('alert')).toHaveText(/konnte nicht geladen werden/);
  const retry = row.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toBeFocused();
  await retry.press('Enter');
  await expect(row.getByRole('alert')).toHaveCount(0);
  expect(await fieldEditorLoads(page)).toBe(2);

  await answerFieldEditor(page, true);
  await expect(row.getByRole('combobox')).toBeFocused();
  expect((await row.boundingBox())?.height).toBe(heldHeight);
});

test('a field control that arrives late leaves the focus where the user went', async ({ page }) => {
  await show(page, 1280, { page: 'record', example: 'field-types' });
  await holdFieldEditor(page);
  const row = page.getByRole('group', { name: 'Uhrzeit', exact: true });
  await page.getByRole('button', { name: 'Uhrzeit bearbeiten' }).press('Enter');
  const cancel = row.getByRole('button', { name: 'Abbrechen' });
  await cancel.focus();
  await answerFieldEditor(page, true);
  await expect(row.getByRole('group')).toBeVisible();
  await expect(cancel).toBeFocused();
});

test('a field control that arrives after a double-click still takes the focus', async ({ page }) => {
  await show(page, 1280, { page: 'record', example: 'field-types' });
  await holdFieldEditor(page);
  const row = page.getByRole('group', { name: 'Art', exact: true });
  await page.getByRole('button', { name: 'Art bearbeiten' }).dblclick();
  // The second press lands on the opened row, so the section around it holds the focus.
  const around = await row.evaluate(
    (opened) => document.activeElement !== document.body && document.activeElement?.contains(opened),
  );
  expect(around).toBe(true);
  await answerFieldEditor(page, true);
  await expect(row.getByRole('combobox')).toBeFocused();
});

for (const width of [375, 1280] as const)
  test(`every field control arrives at the height its place held at ${width} px`, async ({ page }) => {
    for (const field of ['Datum', 'Uhrzeit', 'Art']) {
      await show(page, width, { page: 'record', example: 'field-types' });
      await holdFieldEditor(page);
      await page.getByRole('button', { name: `${field} bearbeiten` }).press('Enter');
      const place = page.getByRole('region', { name: 'Kunde', exact: true }).locator('[data-field-editor]');
      await expect(place).toHaveAttribute('aria-busy', 'true');
      const held = (await place.boundingBox())?.height;
      await answerFieldEditor(page, true);
      await expect(place).not.toHaveAttribute('aria-busy');
      expect((await place.boundingBox())?.height, field).toBe(held);
    }
  });

for (const width of [375, 1280] as const)
  test(`in a card, a late duration and a late searchable select fill the place held for them at ${width} px`, async ({
    page,
  }) => {
    for (const [field, role] of [
      ['Dauer', 'textbox'],
      ['Kolonne', 'combobox'],
    ] as const) {
      await show(page, width, { page: 'record', example: 'card-fields' });
      await holdFieldEditor(page);
      const row = page.getByRole('group', { name: field, exact: true });
      await row.getByRole('button', { name: `${field} bearbeiten` }).press('Enter');
      await expect(row.getByRole('button', { name: 'Speichern' })).toBeVisible();
      await expect(row.getByRole(role), field).toHaveCount(0);
      const held = (await row.boundingBox())?.height;
      await answerFieldEditor(page, true);
      await expect(row.getByRole(role), field).toBeVisible();
      expect((await row.boundingBox())?.height, field).toBe(held);
    }
  });

for (const [field, role] of [
  ['Eintritt', 'group'],
  ['Dauer', 'textbox'],
  ['Kolonne', 'combobox'],
] as const) {
  test(`in a card, a late „${field}“ takes the focus only while the user has not moved it`, async ({
    page,
  }) => {
    for (const moved of [false, true]) {
      await show(page, 1280, { page: 'record', example: 'card-fields' });
      await holdFieldEditor(page);
      const row = page.getByRole('group', { name: field, exact: true });
      await row.getByRole('button', { name: `${field} bearbeiten` }).press('Enter');
      const cancel = row.getByRole('button', { name: 'Abbrechen' });
      if (moved) await cancel.focus();
      await answerFieldEditor(page, true);
      await expect(row.getByRole(role)).toBeVisible();
      await expect(moved ? cancel : row.getByRole(role)).toBeFocused();
    }
  });
}

for (const [first, last] of [
  ['Kolonne', 'Art'],
  ['Art', 'Kolonne'],
] as const)
  test(`of two sections that wait, „${last}“ takes the focus when it opened after „${first}“`, async ({
    page,
  }) => {
    await show(page, 1280, { page: 'record', example: 'card-fields' });
    await holdFieldEditor(page);
    for (const field of [first, last])
      await page.getByRole('button', { name: `${field} bearbeiten` }).press('Enter');
    await answerFieldEditor(page, true);
    const row = page.getByRole('group', { name: last, exact: true });
    await expect(row.getByRole('combobox')).toBeFocused();
  });

test('in a card, a failed download focuses its retry', async ({ page }) => {
  await show(page, 1280, { page: 'record', example: 'card-fields' });
  await holdFieldEditor(page);
  const row = page.getByRole('group', { name: 'Eintritt', exact: true });
  await row.getByRole('button', { name: 'Eintritt bearbeiten' }).press('Enter');
  await answerFieldEditor(page, false);
  await expect(row.getByRole('button', { name: 'Erneut versuchen' })).toBeFocused();
});

test('a page that brings the field editor shows its controls at once and downloads nothing', async ({
  page,
}) => {
  await show(page, 1280, { page: 'record', example: 'card-own-editor' });
  await holdFieldEditor(page);
  for (const [field, role] of [
    ['Dauer', 'textbox'],
    ['Kolonne', 'combobox'],
  ] as const) {
    const row = page.getByRole('group', { name: field, exact: true });
    await row.getByRole('button', { name: `${field} bearbeiten` }).click();
    await expect(row.getByRole(role), field).toBeFocused();
  }
  expect(await fieldEditorLoads(page)).toBe(0);
  // The open list has room beside the row's buttons.
  await page.getByRole('combobox').click();
  await page.getByRole('option', { name: 'Kolonne 1', exact: true }).click();
  await expect(page.getByRole('combobox')).toContainText('Kolonne 1');
});

test('a long supplier wraps beside its quantity on a phone', async ({ page }) => {
  await show(page, 375, { page: 'record', example: 'no-step' });
  const material = page.getByRole('region', { name: 'Material' });
  const quantity = await material.getByText('2 Stück').boundingBox();
  const supplier = await material.getByText('Bestellt bei Heizungsfachhandel').boundingBox();
  expect(quantity && supplier && supplier.x - quantity.x - quantity.width).toBeGreaterThanOrEqual(0);
});

test('read-only facts wrap a long value inside the narrow column without edit controls', async ({ page }) => {
  await show(page, 1920, { page: 'record', example: 'no-step' });
  const facts = page.getByRole('region', { name: 'Kunde', exact: true }).locator('dl');
  await expect(facts.getByRole('button')).toHaveCount(0);
  const long = facts.getByRole('definition').filter({ hasText: 'Heizungsraumzuleitungserneuerungsarbeiten' });
  expect(
    await long.evaluate(
      (value) =>
        value.scrollWidth <= value.clientWidth &&
        value.clientHeight > parseFloat(getComputedStyle(value).lineHeight),
    ),
  ).toBe(true);
});

test.describe('standard record states', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const width of [375, 1280, 1920] as const) {
    for (const example of ['ready', 'no-step', 'waiting', 'busy', 'refused', 'loading'] as const) {
      test(`record ${example} at ${width} px`, async ({ page }, testInfo) => {
        await show(page, width, { page: 'record', example });
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const primary = page.getByRole('button', { name: 'Rückruf erledigt' });
        if (example === 'busy') await expect(primary).toHaveAttribute('aria-busy', 'true');
        if (example === 'refused')
          await expect(
            page.getByRole('main').getByText(/Der Rückruf konnte nicht gespeichert werden/),
          ).toBeVisible();
        if (example === 'no-step' || example === 'waiting' || example === 'loading')
          await expect(primary).toHaveCount(0);
        const capture = async (state: string) => {
          for (const scheme of ['light', 'dark'] as const) {
            await switchScheme(page, scheme);
            const path = join(
              process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? testInfo.outputDir,
              'grundlagen',
              `record-${state}-${width}-${scheme}.png`,
            );
            await page.screenshot({ path, animations: 'disabled' });
          }
        };
        await capture(example);
        if (example !== 'ready') return;
        const documents = page.getByRole('region', { name: 'Dokumente' });
        await expect(documents.getByRole('heading')).toHaveCSS('font-size', width === 1280 ? '12px' : '16px');
        await expect(documents.getByText('1', { exact: true })).toBeVisible();
        const customer = page.getByRole('heading', { name: 'Kunde' });
        await expect(customer).toHaveCSS('font-size', '12px');
        await expect(customer).toHaveCSS('font-weight', '500');
        const trigger = page.getByRole('button', { name: 'Weitere Aktionen' });
        await trigger.click();
        const items = page.getByRole('menuitem');
        await expect(items).toHaveText([
          ...(width === 375 ? ['Bearbeiten'] : []),
          'Zum Verlauf',
          'Archivieren',
        ]);
        await expect(page.getByRole('menuitem', { name: 'Archivieren' })).toHaveAttribute(
          'data-variant',
          'destructive',
        );
        await capture('menu');
        await page.keyboard.press('Escape');
        await expect(trigger).toBeFocused();
      });
    }
  }
});

/** Each fault, the width it shows at, and the problem the check reports. */
const FAULTS: readonly {
  fault: LayoutFault;
  page: LayoutPage;
  width: LayoutWidth;
  selected?: true;
  problem: string | RegExp;
}[] = [
  {
    fault: 'swapped',
    page: 'list',
    width: 375,
    problem: 'list-page: tabs starts above the end of the row before it in the top',
  },
  { fault: 'missing', page: 'list', width: 1280, problem: 'list-page: tools is named, but does not show' },
  {
    fault: 'extra',
    page: 'list',
    width: 1280,
    problem: 'list-page: figures shows, but the layout does not name it',
  },
  {
    fault: 'wrong-parent',
    page: 'list',
    width: 1280,
    problem: 'list-page: primary stands in the top, not in header',
  },
  {
    fault: 'unnamed-nested',
    page: 'list',
    width: 1280,
    problem: 'form shows nested in results, where the layout names no form',
  },
  {
    fault: 'spilled-list',
    page: 'list',
    width: 375,
    problem: 'list-page: primary starts above the end of the row before it in the top',
  },
  {
    fault: 'covered-last-row',
    page: 'list',
    width: 375,
    selected: true,
    problem: /^the floating bulk-bar covers \d+ elements of results, scrolled to its end$/,
  },
  {
    fault: 'bar-outside-inset',
    page: 'list',
    width: 375,
    selected: true,
    problem: 'the floating bulk-bar leaves the width of results',
  },
  {
    fault: 'undocked-composer',
    page: 'chat',
    width: 375,
    problem: /^chat-page: composer ends at \d+ px, not at the root's bottom, \d+ px$/,
  },
  {
    fault: 'short-root',
    page: 'chat',
    width: 1280,
    problem: /^chat-page: the root ends at \d+ px, not at the bottom of main's content, \d+ px$/,
  },
  {
    fault: 'clipped-actions',
    page: 'form',
    width: 375,
    problem: 'form: actions is named, but does not show',
  },
  {
    fault: 'aside-chats',
    page: 'chat',
    width: 375,
    problem: 'chat-page: chats stands in the top, not in conversation',
  },
  {
    fault: 'stacked-columns',
    page: 'chat',
    width: 1280,
    problem: 'chat-page: conversation does not share a row with chats',
  },
  {
    fault: 'swapped-in-scroll',
    page: 'form',
    width: 375,
    problem: 'form: actions starts above the end of the row before it in the top',
  },
  {
    fault: 'hidden-scroller',
    page: 'form',
    width: 375,
    problem: 'form: fields is named, but does not show',
  },
  { fault: 'second-form', page: 'dialog', width: 1280, problem: 'form shows 2 times in body' },
  { fault: 'form-in-section', page: 'dialog', width: 1280, problem: 'form shows 2 times in body' },
  {
    fault: 'staggered-columns',
    page: 'list',
    width: 1280,
    problem: 'list-page: filters does not share a row with tabs',
  },
  {
    fault: 'actions-above-scroll',
    page: 'form',
    width: 375,
    problem: 'form: actions starts above the end of the row before it in the top',
  },
  {
    fault: 'text-for-part',
    page: 'chat',
    width: 1280,
    problem: 'chat-page: list-row does not render in chats',
  },
  {
    fault: 'text-for-part',
    page: 'chat',
    width: 375,
    problem: 'chat-page: list-row does not render in chats',
  },
  {
    fault: 'hidden-part',
    page: 'chat',
    width: 375,
    problem: 'chat-page: marker does not render in conversation',
  },
  {
    fault: 'part-in-other-region',
    page: 'chat',
    width: 1280,
    problem: 'chat-page: marker does not render in conversation',
  },
  {
    // On the phone the chats sit inside the conversation: a part there is still not the conversation's.
    fault: 'part-in-other-region',
    page: 'chat',
    width: 375,
    problem: 'chat-page: marker does not render in conversation',
  },
  {
    // The chats' holder stands inside the conversation on the phone, and holds the chats, not the conversation.
    fault: 'region-holder-as-part',
    page: 'chat',
    width: 375,
    problem: 'chat-page: marker does not render in conversation',
  },
  {
    fault: 'holder-without-part',
    page: 'dialog',
    width: 1280,
    problem: 'dialog: dialog-body does not render in body',
  },
  {
    fault: 'undocked-dialog-actions',
    page: 'dialog',
    width: 375,
    problem: /^form: actions ends at \d+ px, not at the root's bottom, \d+ px$/,
  },
];

for (const { fault, page: shownPage, width, selected, problem } of FAULTS)
  test(`the layout check refuses ${fault} at ${width} px`, async ({ page }) => {
    const shown: Shown = selected ? { page: shownPage, fault, selected } : { page: shownPage, fault };
    await show(page, width, shown);
    const found = await problems(page, width, shown);
    expect(
      found.some((entry) => (typeof problem === 'string' ? entry === problem : problem.test(entry))),
      found.join('\n'),
    ).toBe(true);
  });

/** The registry's list page with its preview, without figures and filters: the tabs open the split. */
const SPLIT_LIST: Arrangement<string> = {
  rows: ['header', ['tabs', 'tools'], 'results'],
  inside: { header: ['primary'] },
  detailBeside: ['tabs', 'results'],
};
const PREVIEW = '[data-pattern-region="detail"]';

/** What the check finds on the list page with its preview, once `css` moved the preview. */
async function splitListProblems(page: Page, css = ''): Promise<string[]> {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openContractFixture(page, 'list-page', {
    stylesheet: true,
    extraCss: `[data-pattern-region="figures"], [data-pattern-region="filters"] { display: none; } ${css}`,
    heading: 'Aufgaben',
  });
  const found = await inScope(page, 'main', () =>
    layoutFindings(page, { pattern: 'list-page', arrangement: SPLIT_LIST, selected: false }),
  );
  return found.map(({ found: problem }) => problem);
}

test('a preview keeps its place beside the tabs and the results at 1920 px', async ({ page }) => {
  expect(await splitListProblems(page)).toEqual([]);
});

for (const { fault, css, problem } of [
  {
    fault: 'an invisible preview',
    css: 'visibility: hidden;',
    problem: /^list-page: detail is named, but does not show$/,
  },
  {
    fault: 'a preview over the results',
    css: 'margin-left: -4rem;',
    problem: /^list-page: detail starts left of the end of results$/,
  },
  {
    fault: 'a preview left of the rows',
    css: 'order: -1;',
    problem: /^list-page: detail starts left of the end of tabs$/,
  },
  {
    fault: 'a preview that starts below the tabs’ top',
    css: 'margin-top: 1rem;',
    problem: /^list-page: detail starts at \d+ px, not at the top of the rows beside it, \d+ px$/,
  },
  {
    fault: 'a preview that ends above the results',
    css: 'height: 1rem; overflow: hidden;',
    problem: /^list-page: detail ends at \d+ px, above results, \d+ px$/,
  },
])
  test(`the layout check refuses ${fault}`, async ({ page }) => {
    expect(await splitListProblems(page, `${PREVIEW} { ${css} }`)).toContainEqual(
      expect.stringMatching(problem),
    );
  });

/** A page of forms that save on their own: one form pattern, its groups in the fields, no actions of the page. */
const GROUPS_ROWS = { rows: ['header', 'fields'], components: { fields: ['form-group'] } } as const;
const GROUPS = { pattern: 'form', 375: GROUPS_ROWS, 1280: GROUPS_ROWS } as const satisfies Layout;

async function openGroups(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zeiterfassung');
}

/** Where the matching parts of the groups stand in the form, in reading order, wherever the page is scrolled to. */
const places = (page: Page, selector: string) =>
  page
    .getByRole('main')
    .locator('[data-pattern="form"] > [data-page-body] [data-pattern-region="fields"]')
    .evaluate((fields, parts) => {
      const from = fields.getBoundingClientRect();
      return [...fields.querySelectorAll(parts)].map((node) => {
        const { x, y, width, height } = node.getBoundingClientRect();
        return [x - from.x, y - from.y, width, height].map(Math.round);
      });
    }, selector);

const bottom = (place: readonly number[] | undefined): number => (place?.[1] ?? 0) + (place?.[3] ?? 0);

for (const width of [375, 1280, 1920] as const) {
  test(`at ${width} px the page of groups keeps its layout, one filled button and its places in every state`, async ({
    page,
  }) => {
    await openGroups(page, width);
    const arrangement = arrangementAt(GROUPS, width);
    const layoutProblemsNow = () =>
      inScope(page, 'main', async () => {
        expect(await outermostPatterns(page)).toEqual(['form']);
        return (await layoutFindings(page, { pattern: 'form', arrangement, selected: false })).map(
          ({ found }) => found,
        );
      });
    expect(await layoutProblemsNow()).toEqual([]);
    const main = page.getByRole('main');
    await expect(main.locator('form form')).toHaveCount(0);
    await expect(main.locator('[data-slot="form-group"]')).toHaveCount(4);
    expect(await main.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);

    const rule = page.getByRole('form', { name: 'Pausenregel' });
    const region = page.getByRole('form', { name: 'Feiertagskalender' });
    const filled = rule.getByRole('button', { name: 'Zeiterfassung speichern' });
    const outlined = region.getByRole('button', { name: 'Feiertagskalender speichern' });
    const colour = await filled.evaluate((node) => getComputedStyle(node).backgroundColor);
    expect(
      await main
        .getByRole('button')
        .evaluateAll(
          (nodes, fill) => nodes.filter((node) => getComputedStyle(node).backgroundColor === fill).length,
          colour,
        ),
    ).toBe(1);
    await expect(filled).toHaveCSS('height', width === 375 ? '52px' : '36px');
    await expect(outlined).toHaveCSS('height', width === 375 ? '44px' : '36px');
    if (width === 375) await expect(outlined).toHaveCSS('width', '343px');
    if (width === 1920) await expect(region).toHaveCSS('width', '880px');
    const cancel = page.getByRole('button', { name: 'Abbrechen' });
    const add = page.getByRole('button', { name: 'Eintragen' });
    const [cancelBox, addBox] = [await cancel.boundingBox(), await add.boundingBox()];
    if (!cancelBox || !addBox) throw new Error('The step needs both buttons.');
    // On the phone the submit comes first, as in a dialog's footer.
    if (width === 375) expect(addBox.y + addBox.height).toBeLessThan(cancelBox.y);
    else expect(cancelBox.x + cancelBox.width).toBeLessThan(addBox.x);

    const headings = await places(page, 'h2, h2 + p');
    expect((headings[1]?.[1] ?? 0) - bottom(headings[0])).toBe(4);
    const labels = await places(page, 'label');
    const controls = await places(page, 'input');
    const buttons = await places(page, '[data-slot="form-group-actions"] > button');
    // The line stands between two groups, never between a form's fields and its button.
    const gaps = await main.locator('[data-slot="separator"]').evaluateAll((lines) =>
      lines.map((line) => {
        const { top, bottom: end } = line.getBoundingClientRect();
        const above = line.previousElementSibling?.getBoundingClientRect().bottom ?? NaN;
        const below = line.nextElementSibling?.getBoundingClientRect().top ?? NaN;
        return [top - above, below - end].map(Math.round);
      }),
    );
    expect(gaps).toEqual([
      [30, 30],
      [30, 30],
      [30, 30],
    ]);
    await expect(rule.locator('[data-slot="separator"]')).toHaveCount(0);
    expect((buttons[0]?.[1] ?? 0) - Math.max(...controls.slice(0, 2).map(bottom))).toBe(16);
    await page.getByRole('button', { name: 'Zu den Zeitkonto-Regeln' }).click();
    await expect(main.locator('[aria-busy="true"]')).toHaveCount(3);
    expect(await layoutProblemsNow()).toEqual([]);
    await expect(main.locator('form')).toHaveCount(0);
    await expect(main.getByRole('button')).toHaveCount(0);
    await expect(main.getByRole('heading', { level: 2 })).toHaveText([
      'Pausenregel',
      'Feiertagskalender',
      'Betriebsruhe',
    ]);
    expect(await places(page, 'h2, h2 + p')).toEqual(headings.slice(0, 5));
    expect(await places(page, 'label')).toEqual(labels);
    // A placeholder without words stands for a field; a button's holds the button's words.
    expect(await places(page, '[data-pattern-region="content"] [data-slot="skeleton"]:empty')).toEqual(
      controls,
    );
    expect(await places(page, '[data-slot="form-group-actions"] > [data-slot="skeleton"]')).toEqual(buttons);

    await answerHeldWrite(page, null);
    await expect(main.locator('form')).toHaveCount(1);
    await expect(filled).toHaveCount(0);
    await expect(outlined).toHaveCount(0);
    await expect(main.getByRole('textbox', { name: 'Bundesland' })).toBeDisabled();
    expect((await places(page, 'label')).slice(0, 2)).toEqual(labels.slice(0, 2));
    expect(await layoutProblemsNow()).toEqual([]);
  });
}

test('Enter saves only its own form once, and what is typed meanwhile stays', async ({ page }) => {
  await openGroups(page, 1280);
  const main = page.getByRole('main');
  const rule = page.getByRole('form', { name: 'Pausenregel' });
  const region = page.getByRole('form', { name: 'Feiertagskalender' });
  const minutes = rule.getByRole('textbox', { name: 'Automatische Schwelle (Minuten)' });
  const land = region.getByRole('textbox', { name: 'Bundesland' });
  const save = region.getByRole('button', { name: 'Feiertagskalender speichern' });
  await minutes.fill('360');
  await land.fill('Hessen');
  await land.press('Enter');
  await expectHeldWrite(page, 'saveRegion');
  await expect(save).toHaveAttribute('aria-busy', 'true');
  await expect(rule.getByRole('button', { name: 'Zeiterfassung speichern' })).toBeEnabled();
  await land.fill('Bayern');
  await land.press('Enter');
  await region.evaluate((form) => {
    if (!(form instanceof HTMLFormElement)) throw new Error('Expected the region form.');
    form.requestSubmit();
  });
  await expectHeldWrite(page, 'saveRegion');
  await answerHeldWrite(page, 'lost');
  await expect(main.getByRole('alert')).toHaveCount(1);
  await expect(region.getByRole('alert')).toHaveText(
    'Der Feiertagskalender konnte nicht gespeichert werden.',
  );
  await expect(land).toHaveValue('Bayern');
  await expect(minutes).toHaveValue('360');
  await save.click();
  await answerHeldWrite(page, null);
  await expect(region.getByRole('alert')).toHaveCount(0);
  await expect(land).toHaveValue('Bayern');
  expect(await page.evaluate(() => window.uiContractWrites.calls)).toEqual([
    { kind: 'saveRegion', input: 'Hessen' },
    { kind: 'saveRegion', input: 'Bayern' },
  ]);
});

test('a group that failed to refresh blocks only itself and keeps its draft for the retry', async ({
  page,
}) => {
  await openGroups(page, 1280);
  await page.getByRole('textbox', { name: 'Bundesland' }).fill('Hessen');
  await page.getByRole('button', { name: 'Zu den Zeitkonto-Regeln' }).click();
  await answerHeldWrite(page, 'lost');
  const group = page.getByRole('main').locator('#feiertagskalender');
  await expect(group.locator('[inert] input')).toHaveValue('Hessen');
  await group.locator('form').dispatchEvent('submit');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ kind }) => kind))).toEqual(['read']);
  const closure = page.getByRole('main').locator('#betriebsruhe');
  await expect(closure.getByRole('heading', { name: 'Betriebsruhe' })).toBeVisible();
  await expect(closure.locator('form')).toHaveCount(0);
  await expect(closure.getByRole('button', { name: 'Erneut versuchen' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Automatische Schwelle (Minuten)' }).press('Enter');
  await expectHeldWrite(page, 'read', 'saveRule');
  await answerHeldWrite(page, null);
  await group.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(group.locator('[inert]')).toHaveCount(0);
  await expect(group.getByRole('textbox', { name: 'Bundesland' })).toHaveValue('Hessen');
});

test('a refresh that fails later keeps what stands in the fields of its group', async ({ page }) => {
  await openGroups(page, 1280);
  const group = page.getByRole('main').locator('#betriebsruhe');
  // The field keeps its own text, so a form built anew would lose it.
  const label = group.getByLabel('Bezeichnung (optional)');
  await label.fill('Betriebsruhe');
  await label.press('Enter');
  await expectHeldWrite(page, 'addDay');
  await answerHeldWrite(page, 'unread');
  await expect(group.locator('[inert] input')).toHaveCount(2);
  await expect(label).toHaveValue('Betriebsruhe');
  await group.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(group.locator('[inert]')).toHaveCount(0);
  await expect(label).toHaveValue('Betriebsruhe');
});

test('one failed refresh behind two groups shows one notice, holds both with their drafts and leaves the rest', async ({
  page,
}) => {
  await openGroups(page, 1280);
  const main = page.getByRole('main');
  const minutes = page.getByRole('textbox', { name: 'Automatische Schwelle (Minuten)' });
  await minutes.fill('360');
  await page.getByRole('textbox', { name: 'Bundesland' }).fill('Hessen');
  await minutes.press('Enter');
  await answerHeldWrite(page, 'unread');
  const retry = main.getByRole('button', { name: 'Erneut versuchen' });
  await expect(retry).toHaveCount(1);
  const held = main.locator('#pausenregel [inert], #feiertagskalender [inert]');
  await expect(held).toHaveCount(2);
  await expect(main.locator('[inert]')).toHaveCount(2);
  await main.locator('#feiertagskalender form').dispatchEvent('submit');
  expect(await page.evaluate(() => window.uiContractWrites.calls.map(({ kind }) => kind))).toEqual([
    'saveRule',
  ]);
  await page.getByLabel('Bezeichnung (optional)').press('Enter');
  await expectHeldWrite(page, 'saveRule', 'addDay');
  await answerHeldWrite(page, null);
  await retry.click();
  await expect(held).toHaveCount(0);
  await expect(minutes).toHaveValue('360');
  await expect(page.getByRole('textbox', { name: 'Bundesland' })).toHaveValue('Hessen');
});

test('an empty submit shows the whole first invalid field, its error included, above the docked save', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 480 });
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  await page.getByRole('button', { name: 'Eintrag anlegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag anlegen' });
  const body = dialog.locator('[data-slot="dialog-body"]');
  const name = dialog.getByRole('textbox', { name: 'Bezeichnung' });
  // The control ends just above the save, so focusing it alone scrolls nothing.
  await name.evaluate((control) => {
    const scroller = control.closest('[data-slot="dialog-body"]');
    if (!scroller) throw new Error('Expected the dialog body.');
    scroller.scrollTop +=
      control.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom + 2;
  });
  await expect(name).toBeInViewport({ ratio: 1 });
  const save = dialog.getByRole('button', { name: 'Speichern' });
  await save.click();
  await expect(name).toBeFocused();
  await expect(name).toHaveAccessibleDescription(/Gib eine Bezeichnung ein\./);
  await expect(dialog.getByRole('alert')).toBeInViewport({ ratio: 1 });
  await expect(name).toBeInViewport({ ratio: 1 });
  // The error keeps clear of the save's line instead of standing on it.
  const [end, edge] = [await dialog.getByRole('alert').boundingBox(), await body.boundingBox()];
  if (!end || !edge) throw new Error('The error and the dialog body must be drawn.');
  expect(edge.y + edge.height - (end.y + end.height)).toBeGreaterThanOrEqual(12);
  const position = await body.evaluate((node) => node.scrollTop);
  await save.click();
  await expect(name).toBeFocused();
  expect(await body.evaluate((node) => node.scrollTop)).toBe(position);
});

test('the help and the characters left under a form field stand on 18 px lines', async ({ page }) => {
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  await page.getByRole('button', { name: 'Eintrag anlegen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Eintrag anlegen' });
  await dialog.getByRole('textbox', { name: 'Bezeichnung' }).fill('Heizung und Lüftung');
  for (const line of ['Was ist zu tun?', 'Noch 1 Zeichen']) {
    await expect(dialog.getByText(line, { exact: true })).toHaveCSS('font-size', '12px');
    await expect(dialog.getByText(line, { exact: true })).toHaveCSS('line-height', '18px');
  }
});

test('a part shown only while rows are selected does not show without a selection', async ({ page }) => {
  await show(page, 1280, { page: 'list', selected: true });
  expect(await problems(page, 1280, { page: 'list' }, false)).toContain(
    'bulk-bar shows nested in results, where the layout names no bulk-bar',
  );
});

test('a part shown only while rows are selected shows with a selection', async ({ page }) => {
  await show(page, 1280, { page: 'list' });
  expect(await problems(page, 1280, { page: 'list' }, true)).toContain('bulk-bar does not show in results');
});

test('in a layer, Grundlagen is measured in the topmost dialog', async ({ page }) => {
  await show(page, 1280, { page: 'dialog', fault: 'stray-dialog-colour' });
  await placeGrundlagenProbes(page);
  const glyphs = grundlagenReference().glyphs;
  const inLayer = await inScope(page, 'layer', () => grundlagenFindings(page, glyphs, SCOPE_ROOT));
  expect(inLayer.map(({ rule }) => rule)).toContain('colour');
});

test('another role opening a registered layer keeps its layout, a page opener does not borrow one', () => {
  const panel = captureTarget('admin-ki-auftrag', { id: 'buero-ki-auftrag', view: 'dialog' });
  expect(panel.scope).toBe('layer');
  expect(panel.layout).toBe(KI_PANEL_LAYOUT);
  expect(panel.pattern).toBe(KI_PANEL_LAYOUT.pattern);
  const dialog = captureTarget('admin-ki', { id: 'dialog-from-chat', view: 'dialog' });
  expect(dialog.scope).toBe('layer');
  expect(dialog.pattern).toBe('dialog');
  expect(dialog.layout).toBeUndefined();
});

for (const width of [375, 1280] as const) {
  test(`dialog actions meet the nested content edge exactly at ${width} px`, async ({ page }) => {
    const shown = { page: 'dialog' } as const;
    await show(page, width, shown);
    const dialog = page.getByRole('dialog');
    await dialog.evaluate(
      (node, padding) => {
        node.style.padding = padding;
        node.style.border = '1px solid';
      },
      width === 375 ? '16px' : '24px',
    );
    await dialog.locator('form').evaluate((node) => {
      node.style.paddingBottom = '5px';
      node.style.borderBottom = '2px solid';
    });
    const actions = dialog.locator('[data-pattern-region="actions"]');
    expect(await problems(page, width, shown)).toEqual([]);
    const edge = await actions.evaluate((node) => Math.round(node.getBoundingClientRect().bottom));
    for (const shift of [-1, 1]) {
      await actions.evaluate((node, offset) => {
        node.style.transform = `translateY(${offset}px)`;
      }, shift);
      expect(await problems(page, width, shown)).toContain(
        `form: actions ends at ${edge + shift} px, not at the root's bottom, ${edge} px`,
      );
    }
  });
}

test.describe('list with a current result', () => {
  test.use({ deviceScaleFactor: 2 });

  async function openSplit(page: Page, width: number, mode: NonNullable<Window['uiContractListState']>) {
    await page.setViewportSize({ width, height: 800 });
    const seed = await page.addInitScript((state) => {
      window.uiContractListState = state;
    }, mode);
    await openContractFixture(page, 'list-page', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Aufgaben',
    });
    await seed.dispose();
    await showAppFonts(page);
  }

  function geometry(page: Page) {
    return page
      .getByRole('main')
      .locator('[data-page-body]')
      .evaluate((body) => {
        const root = body.getBoundingClientRect();
        return Array.from(
          body.querySelectorAll(
            '[data-pattern-region="strip"], [data-slot="list-row"], aside > div, aside [data-pattern="section"]',
          ),
        )
          .filter((el) => el.checkVisibility())
          .map((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return [x - root.x, y - root.y, width, height];
          });
      });
  }

  for (const width of [375, 1280, 1920]) {
    async function capture(page: Page, dir: string, state: string) {
      for (const theme of ['light', 'dark'] as const) {
        await switchScheme(page, theme);
        await page.screenshot({
          path: join(dir, 'grundlagen', `vorschau-${state}-${width}-${theme}.png`),
          animations: 'disabled',
        });
      }
    }
    test(`at ${width} px the strip, rows, preview and notes keep their loading footprint`, async ({
      page,
    }, info) => {
      const dir = process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? info.outputDir;
      await openSplit(page, width, 'loading');
      const body = page.getByRole('main').locator('[data-page-body]');
      const header = page.getByRole('main').locator('[data-pattern-region="header"]');
      const tabs = page.getByRole('tablist', { name: 'Aufgaben' });
      const rows = body.locator('[data-slot="list-row"]');
      const detail = page.getByRole('complementary');
      const notes = detail.getByRole('region', { name: 'Benachrichtigungen' });
      await expect(body.locator('[data-slot="list-row"][data-skeleton]')).toHaveCount(3);
      const gaps = await rows.evaluateAll((items) =>
        items.flatMap((item) => {
          const [, kind, title, description] = Array.from(
            item.querySelectorAll('[data-slot="skeleton"]'),
            (bar) => bar.getBoundingClientRect(),
          );
          if (!kind || !title || !description) throw new Error('Every loading row needs three text lines');
          return [title.top - kind.bottom, description.top - title.bottom];
        }),
      );
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(6);
      const loading = await geometry(page);
      await capture(page, dir, 'loading');
      await page.evaluate(() => window.showListResults?.());
      await showAppFonts(page);
      await expect(rows).toHaveCount(3);
      await expect(tabs.getByRole('tab')).toHaveCount(width === 375 ? 2 : 3);
      await expect(tabs.getByRole('tab', { name: /Mitteilungen|Benachrichtigungen/ })).toHaveAccessibleName(
        width === 375 ? 'Mitteilungen 1' : 'Benachrichtigungen 1',
      );
      if (width === 375) {
        const tops = await rows.evaluateAll((items) => items.map((row) => row.getBoundingClientRect().top));
        expect(tops.map((top) => top - (tops[0] ?? 0))).toEqual([0, 86, 172]);
        await expect(detail).toHaveCount(0);
        await expect(body.locator('[aria-current]')).toHaveCount(0);
        await expect(page.getByRole('button', { name: 'Bereich: Alle' })).toBeVisible();
        await expect(header.getByText('3 offen', { exact: true })).toBeVisible();
      } else {
        await expect(rows.filter({ hasText: 'Urlaubsantrag' })).toHaveAttribute('aria-current', 'true');
        await expect(header.getByText('3 offen · 1 neue Benachrichtigung')).toBeVisible();
        await expect(page.getByRole('tablist', { name: 'Bereich' })).toHaveCSS('height', '36px');
        await expect(notes).toBeVisible();
        const strip = await tabs.boundingBox();
        const pane = await detail.boundingBox();
        const notice = await notes.boundingBox();
        const title = await detail.getByRole('heading', { name: inboxTitle }).boundingBox();
        if (!strip || !pane || !notice || !title) throw new Error('The preview needs all four boxes');
        expect(pane.x - strip.x).toBe(width === 1280 ? 380 : 420);
        expect(pane.x + pane.width).toBeCloseTo(strip.x + strip.width);
        if (width === 1280) {
          expect(notice.x).toBe(title.x);
          expect(notice.y).toBeGreaterThan(title.y + title.height);
        } else {
          expect(notice.x).toBeGreaterThan(title.x + title.width);
          expect(notice.y).toBe(pane.y);
        }
      }
      expect(await geometry(page)).toEqual(loading);
      await capture(page, dir, 'ready');
    });
    for (const mode of ['long', 'empty', 'failed'] as const) {
      test(`at ${width} px the list handles ${mode} results`, async ({ page }, info) => {
        await openSplit(page, width, mode);
        const body = page.getByRole('main').locator('[data-page-body]');
        const rows = body.locator('[data-slot="list-row"]');
        const detail = page.getByRole('complementary');
        if (mode === 'long') {
          expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
          await expect(rows.filter({ hasText: 'Urlaubsantrag' })).toHaveAccessibleName(
            /Urlaub 14.*Urlaub 14/,
          );
          if (width !== 375)
            await expect(detail.getByRole('heading', { name: /Urlaub/ })).toHaveText(inboxTitle.repeat(10));
        } else if (mode === 'empty') {
          await expect(body.getByText(/Alles erledigt/)).toBeVisible();
          await expect(rows).toHaveCount(0);
          if (width !== 375) {
            const notes = detail.getByRole('region', { name: 'Benachrichtigungen' });
            await expect(notes).toBeVisible();
            const pane = await detail.boundingBox();
            const notice = await notes.boundingBox();
            if (!pane || !notice) throw new Error('The notes need a visible reading column');
            expect(notice.x - pane.x).toBe(width === 1280 ? 33 : 41);
            if (width === 1920) expect(notice.width).toBe(640);
          }
        } else {
          await expect(page.getByRole('alert')).toBeVisible();
        }
        await capture(page, process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? info.outputDir, mode);
        if (mode === 'failed') {
          await page.getByRole('button', { name: 'Erneut versuchen' }).click();
          await expect(rows).toHaveCount(3);
        }
      });
    }
  }

  const inboxTitle = 'Urlaub 14.–16.12.';

  test('focus and hover select one result without changing its destination, filtering removes a stale preview', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-09-08T08:00:00Z') });
    await openSplit(page, 1280, 'ready');
    await page.clock.pauseAt(new Date('2026-09-08T08:01:00Z'));
    const rows = page.getByRole('main').locator('[data-slot="list-row"]');
    const detail = page.getByRole('complementary');
    const vacation = rows.filter({ hasText: 'Urlaubsantrag' });
    const handover = rows.filter({ hasText: 'Übergabe prüfen' });
    await handover.hover();
    await page.mouse.down();
    await page.mouse.move(10, 10);
    await page.mouse.up();
    await page.clock.runFor(100);
    await expect(vacation).toHaveAttribute('aria-current', 'true');
    await vacation.focus();
    await page.keyboard.press('Tab');
    await expect(handover).toBeFocused();
    await expect(handover).toHaveAttribute('aria-current', 'true');
    await expect(handover).toHaveAttribute('href', '/auftraege');
    await expect(detail.getByRole('heading', { name: 'Heizungsanlage prüfen' })).toBeVisible();
    const request = rows.filter({ hasText: 'Neue Anfrage' });
    await request.hover();
    await page.clock.runFor(99);
    await expect(detail.getByRole('heading', { name: 'Heizungsanlage prüfen' })).toBeVisible();
    await detail.getByRole('link').hover();
    await page.clock.runFor(100);
    await expect(handover).toHaveAttribute('aria-current', 'true');
    await request.hover();
    await page.clock.runFor(100);
    await expect(request).toHaveAttribute('aria-current', 'true');
    await expect(page.getByRole('main').locator('[aria-current=true]')).toHaveCount(1);
    await expect(detail.getByRole('link')).toHaveAttribute('href', '/anfragen');
    await expect(handover).toBeFocused();
    const areas = page.getByRole('tablist', { name: 'Bereich' });
    await areas.getByRole('tab', { name: 'Alle' }).focus();
    // Remove and restore the hovered row before its pending preview could fire.
    await handover.hover();
    await page.clock.runFor(30);
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(20);
    await expect(areas.getByRole('tab', { name: 'Team', selected: true })).toBeFocused();
    await expect(rows).toHaveCount(1);
    await expect(detail.getByRole('heading', { name: inboxTitle })).toBeVisible();
    await page.keyboard.press('ArrowLeft');
    await page.clock.runFor(100);
    await expect(rows).toHaveCount(3);
    await expect(vacation).toHaveAttribute('aria-current', 'true');
    await areas.getByRole('tab', { name: 'Betrieb' }).click();
    await expect(rows).toHaveCount(0);
    await expect(detail.getByRole('link')).toHaveCount(0);
    await page.getByRole('button', { name: 'Filter zurücksetzen' }).click();
    await expect(vacation).toHaveAttribute('aria-current', 'true');
  });

  for (const width of [1280, 1920])
    test(`a list that changes keeps the previewed row at ${width}`, async ({ page }) => {
      await openSplit(page, width, 'ready');
      const rows = page.getByRole('main').locator('[data-slot="list-row"]');
      const detail = page.getByRole('complementary');
      const show = (kinds: string[]) => page.evaluate((next) => window.showListTasks?.(next), kinds);
      const expectPreview = async (kind: string, title: string) => {
        await expect(detail.getByRole('heading', { name: title })).toBeVisible();
        await expect(page.getByRole('main').locator('[aria-current=true]')).toHaveCount(1);
        await expect(rows.filter({ hasText: kind })).toHaveAttribute('aria-current', 'true');
      };
      await expectPreview('Urlaubsantrag', inboxTitle);
      await show(['Notfall', 'Urlaubsantrag', 'Übergabe prüfen', 'Neue Anfrage']);
      await expect(rows).toHaveCount(4);
      await expectPreview('Urlaubsantrag', inboxTitle);
      // The row that takes the place of a finished one follows, never the first row or an empty pane.
      await rows.filter({ hasText: 'Übergabe prüfen' }).focus();
      await expectPreview('Übergabe prüfen', 'Heizungsanlage prüfen');
      await show(['Notfall', 'Urlaubsantrag', 'Neue Anfrage']);
      await expectPreview('Neue Anfrage', 'Rückruf vereinbaren');
      // The last row has no successor, so the row before it follows.
      await show(['Notfall', 'Urlaubsantrag']);
      await expectPreview('Urlaubsantrag', inboxTitle);
      // Hover chooses too, and a new filter starts at its first row although the chosen one is still listed.
      await show(['Notfall', 'Urlaubsantrag', 'Neue Anfrage']);
      await rows.filter({ hasText: 'Neue Anfrage' }).hover();
      await expectPreview('Neue Anfrage', 'Rückruf vereinbaren');
      await page.getByRole('tablist', { name: 'Bereich' }).getByRole('tab', { name: 'Verkauf' }).click();
      await expect(rows).toHaveCount(2);
      await expectPreview('Notfall', 'Therme ausgefallen');
    });

  test('narrowing the list omits the third tab and arrow keys wrap between visible labels', async ({
    page,
  }) => {
    await openSplit(page, 1280, 'ready');
    const tabs = page.getByRole('tablist', { name: 'Aufgaben' });
    await tabs.getByRole('tab', { name: 'Meine Anträge 0' }).click();
    await page.setViewportSize({ width: 375, height: 800 });
    const first = tabs.getByRole('tab', { name: 'Zu erledigen 3', selected: true });
    await expect(first).toBeVisible();
    await first.press('ArrowLeft');
    await expect(tabs.getByRole('tab', { name: 'Mitteilungen 1', selected: true })).toBeFocused();
    await expect(page.getByRole('region', { name: 'Benachrichtigungen' })).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(first).toBeFocused();
  });
});

test('at 375 px every control of a list, its filter button included, has a size of the registry', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await openContractFixture(page, 'list-page', { stylesheet: true, heading: 'Aufgaben' });
  await expect(page.getByRole('button', { name: 'Filter', exact: true })).toBeVisible();
  await placeGrundlagenProbes(page);
  const findings = await inScope(page, 'main', () =>
    grundlagenFindings(page, grundlagenReference().glyphs, SCOPE_ROOT),
  );
  expect(findings.filter(({ rule }) => rule === 'size')).toEqual([]);
});

test.describe('a list of an area, without tabs', () => {
  test.use({ deviceScaleFactor: 2 });

  async function openArea(page: Page, width: number, state: NonNullable<Window['uiContractListState']>) {
    await page.setViewportSize({ width, height: 800 });
    const seed = await page.addInitScript((value) => {
      window.uiContractListState = value;
    }, state);
    await openContractFixture(page, 'list-page', {
      stylesheet: true,
      extraCss: appFonts(),
      heading: 'Rechnungen',
    });
    await seed.dispose();
    await showAppFonts(page);
  }

  /** The visible regions of the page, each with its box. */
  const regions = (page: Page) =>
    page.getByRole('main').evaluate((main) => {
      const boxes: Partial<Record<string, Pick<DOMRect, 'x' | 'y' | 'width' | 'height'>>> = {};
      for (const region of main.querySelectorAll<HTMLElement>('[data-pattern-region]')) {
        const { x, y, width, height } = region.getBoundingClientRect();
        if (region.checkVisibility()) boxes[region.dataset.patternRegion ?? ''] = { x, y, width, height };
      }
      return boxes;
    });

  for (const width of [375, 768, 1280, 1920]) {
    test(`at ${width} px the filter stands in the search row and Tab follows what is seen`, async ({
      page,
    }, info) => {
      await openArea(page, width, 'area');
      const area = page.getByRole('navigation', { name: 'Rechnungsbereiche' });
      await expect(area.getByRole('link')).toHaveText(['Ausgang', 'Eingang', 'Offene Posten']);
      await expect(area.getByRole('link', { name: 'Eingang' })).toHaveAttribute('aria-current', 'page');
      const phone = width === 375;
      const primary = page.getByRole('button', { name: 'Rechnung hochladen' });
      await expect(primary.locator('svg.lucide-upload')).toBeVisible();
      const { tools, filters } = await regions(page);
      if (!tools) throw new Error('The search has no region.');
      if (phone) expect(filters).toBeUndefined();
      else
        expect(filters).toEqual(
          expect.objectContaining({ x: tools.x + tools.width + 8, y: tools.y, height: tools.height }),
        );

      const search = page.getByRole('textbox', { name: 'Rechnungen durchsuchen' });
      const refresh = page.getByRole('button', { name: 'Rechnungen aktualisieren' });
      const filter = page.getByRole('button', { name: phone ? /^Filter/ : /^Status/ });
      const seen = phone ? [search, filter] : [search, refresh, filter];
      await area.getByRole('link', { name: 'Offene Posten' }).focus();
      let right = 0;
      for (const control of seen) {
        await page.keyboard.press('Tab');
        await expect(control).toBeFocused();
        const box = await control.boundingBox();
        expect(box?.x).toBeGreaterThanOrEqual(right);
        right = (box?.x ?? 0) + (box?.width ?? 0);
      }
      await page.keyboard.press('Enter');
      const layer = page.getByRole('dialog');
      await expect(layer).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(filter).toBeFocused();
      await filter.evaluate((element) => element.blur());

      const dir = process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? info.outputDir;
      for (const theme of ['light', 'dark'] as const) {
        await switchScheme(page, theme);
        await page.screenshot({
          path: join(dir, 'grundlagen', `liste-bereich-${width}-${theme}.png`),
          animations: 'disabled',
        });
      }
    });
  }

  for (const width of [375, 1280])
    test(`at ${width} px the search row keeps its place while the list loads`, async ({ page }) => {
      await openArea(page, width, 'area-loading');
      const loading = await regions(page);
      await openArea(page, width, 'area');
      const ready = await regions(page);
      expect([loading.tools, loading.filters]).toEqual([ready.tools, ready.filters]);
      expect(Boolean(ready.filters)).toBe(width > 375);
    });

  test('at 375 px the button counts the filter the list opens with, and only a chosen one has a chip', async ({
    page,
  }) => {
    await openArea(page, 375, 'area');
    const filter = page.getByRole('button', { name: /^Filter/ });
    const chip = page.getByRole('button', { name: /entfernen$/ });
    const choose = async (name: string) => {
      await filter.click();
      await page.getByRole('radio', { name }).click();
      await page.getByRole('button', { name: 'Ergebnisse anzeigen' }).click();
    };
    await expect(filter).toHaveText('Filter1');
    await expect(chip).toHaveCount(0);
    await choose('Alle');
    await expect(filter).toHaveText('Filter');
    await expect(chip).toHaveCount(0);
    await choose('Strittig');
    await expect(filter).toHaveText('Filter1');
    await chip.click();
    await expect(chip).toHaveCount(0);
    await expect(filter).toHaveText('Filter1');
  });

  for (const [width, above] of [
    [375, 4],
    [700, 12],
  ] as const)
    test(`at ${width} px a list without a filter button keeps its filters in a row of their own`, async ({
      page,
    }) => {
      await openArea(page, width, 'area-without-sheet');
      const { tools, filters, results } = await regions(page);
      if (!tools || !filters || !results) throw new Error('A region is missing.');
      expect(filters.x).toBe(tools.x);
      expect(filters.y - tools.y - tools.height).toBe(above);
      expect(results.y - filters.y - filters.height).toBe(14);
      await page.getByRole('button', { name: /^Status/ }).click();
      await page.getByRole('radio', { name: 'Strittig' }).click();
      const chip = await page.getByRole('button', { name: /entfernen$/ }).boundingBox();
      expect((chip?.y ?? 0) - filters.y - filters.height).toBe(14);
    });

  test('a list with tabs keeps its filters in the row below its search', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await openContractFixture(page, 'list-page', { stylesheet: true, heading: 'Aufgaben' });
    const { tools, tabs, filters } = await regions(page);
    if (!tools || !tabs || !filters) throw new Error('A region is missing.');
    expect(tools.x).toBeGreaterThan(tabs.x);
    expect(filters.x).toBe(tabs.x);
    expect(filters.y - tools.y - tools.height).toBe(12);
  });
});

test.describe('list results with long names', () => {
  test.use({ deviceScaleFactor: 2 });
  for (const width of [375, 1024, 1280, 1536, 1920]) {
    test(`at ${width} px the results scroll inside their available column`, async ({ page }, info) => {
      await page.setViewportSize({ width, height: 800 });
      await openContractFixture(page, 'list-page', {
        stylesheet: true,
        // The narrowest desktop column cannot hold this table.
        extraCss: appFonts() + 'table { min-width: 48rem; }',
        heading: 'Aufgaben',
      });
      await showAppFonts(page);
      const body = page.getByRole('main').locator('[data-page-body]');
      expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
      await expect(page.getByRole('complementary')).toHaveCount(width >= 1536 ? 1 : 0);
      if (width === 1920) {
        const pane = page.getByRole('complementary');
        const title = pane.getByRole('heading', { level: 2, name: /^Liefertermin/ });
        const geometry = await title.evaluate((element) => {
          const box = element.getBoundingClientRect();
          const pane = element.closest('aside')?.getBoundingClientRect();
          if (!pane) throw new Error('Missing list preview');
          const style = getComputedStyle(element);
          const range = document.createRange();
          range.selectNodeContents(element);
          return {
            x: box.x - pane.x,
            y: box.y - pane.y,
            width: box.width,
            height: box.height,
            font: style.fontSize,
            weight: style.fontWeight,
            wrap: style.overflowWrap,
            lines: range.getClientRects().length,
          };
        });
        expect(geometry).toEqual({
          x: 37,
          y: 50,
          width: 343,
          height: 56,
          font: '20px',
          weight: '600',
          wrap: 'anywhere',
          lines: 2,
        });
      }
      for (const theme of ['light', 'dark'] as const) {
        await switchScheme(page, theme);
        const dir = process.env.WERKFLOW_UI_CONTRACT_RUN_DIRECTORY ?? info.outputDir;
        await page.screenshot({
          path: join(dir, 'grundlagen', `liste-${width}-${theme}.png`),
          animations: 'disabled',
        });
      }
      if (width === 375) {
        const filter = page.getByRole('button', { name: 'Filter', exact: true });
        await filter.press('Enter');
        await expect(page.getByRole('dialog')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(filter).toBeFocused();
        return;
      }
      const region = body.locator('[data-scroll-region="table"]');
      await expect(region).toHaveCSS('overflow-x', width === 1024 ? 'auto' : 'visible');
      expect(await region.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(width === 1024);
      const header = region.getByRole('rowgroup').filter({ has: page.getByRole('columnheader') });
      await body.evaluate((el) => (el.scrollTop = 500));
      const top = await body.evaluate((el) => el.getBoundingClientRect().top);
      const y = await header.evaluate((el) => el.getBoundingClientRect().top);
      if (width === 1024) expect(y).toBeLessThan(top);
      else expect(y).toBeCloseTo(top);
      if (width === 1280) {
        await page.addStyleTag({ content: 'table { min-width: 100vw; }' });
        await expect(region).toHaveCSS('overflow-x', 'auto');
        expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
        await region.press('ArrowRight');
        await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
      }
    });
  }
});
for (const width of [375, 1280, 1920] as const) {
  for (const mode of ['read', 'form'] as const) {
    test(`comparison keeps the original in place in ${mode} mode at ${width} px`, async ({ page }) => {
      await openComparison(page, width, mode);
      const onPhone = mode === 'read' ? ['facts', 'original'] : ['original', 'facts'];
      const arrangement: Arrangement<string> = {
        rows:
          width === 375
            ? ['header', 'main', ...onPhone, 'side', 'history']
            : width === 1280
              ? ['header', ['facts', 'main'], 'original', 'side', 'history']
              : ['header', ['facts', 'main', 'side'], 'original', 'history'],
        inside: { main: ['next'] },
        ...(mode === 'form' && { nested: { facts: { pattern: 'form', rows: ['fields', 'actions'] } } }),
      };
      const findings = () =>
        inScope(page, 'main', async () =>
          layoutFindings(page, { pattern: 'record-page', arrangement, selected: false }),
        );
      expect(await findings()).toEqual([]);
      const body = page.getByRole('main').locator('[data-page-body]');
      await body.evaluate((node) => (node.scrollTop = 400));
      expect(await findings()).toEqual([]);
      expect(await body.evaluate((node) => node.scrollTop)).toBe(400);
      if (mode === 'form') {
        const scroll = width === 375 ? body : page.getByRole('region', { name: 'Angaben' });
        await scroll.evaluate((node) => (node.scrollTop = 100));
        const overlap = await page.addStyleTag({
          content: 'form > [data-pattern-region="actions"] { transform: translateY(-96px); }',
        });
        expect((await findings()).map((finding) => finding.found)).toContainEqual(
          expect.stringContaining('actions starts above'),
        );
        expect(await scroll.evaluate((node) => node.scrollTop)).toBe(100);
        await overlap.evaluate((node) => node.parentNode?.removeChild(node));
      }
      await page.addStyleTag({
        content: '[data-pattern-region="original"] { transform: translateY(-10rem); }',
      });
      expect((await findings()).map((finding) => finding.found)).toContainEqual(
        expect.stringContaining('original starts above'),
      );
    });
  }
}
