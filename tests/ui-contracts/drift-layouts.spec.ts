import { join } from 'node:path';
import { showAppFonts } from '../audit/support/app-fonts';
import { switchScheme } from '../../lib/testing/scheme';
import { appFonts } from './app-fonts';
import { expect, test, type Page } from '@playwright/test';
import { grundlagenFindings } from '../../lib/testing/drift/grundlagen';
import { layoutFindings } from '../../lib/testing/drift/layout-measure';
import { arrangementAt, type Layout, type LayoutWidth } from '../../lib/testing/drift/layouts';
import { SCOPE_ROOT, inScope, outermostPatterns, type Scope } from '../../lib/testing/drift/patterns';
import { captureTarget } from '../audit/support/drift/check';
import { KI_PANEL_LAYOUT } from '../../lib/testing/drift/ki-layouts';
import { grundlagenReference, placeGrundlagenProbes } from '../audit/support/drift/registry';
import type { LayoutFault, LayoutPage } from './drift-layout-fixture';
import { openContractFixture } from './open-fixture';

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

const LAYOUTS = {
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
  list: 'Aufträge',
  chat: 'KI-Assistent',
  form: 'Mitarbeiter',
  dialog: 'Aufträge',
};

type Shown = { page: LayoutPage; fault?: LayoutFault; selected?: boolean };

async function show(page: Page, width: LayoutWidth, shown: Shown): Promise<void> {
  await page.setViewportSize({ width, height: 800 });
  await page.addInitScript((layout) => {
    window.uiContractDriftLayout = layout;
  }, shown);
  await openContractFixture(page, 'drift-layouts', { stylesheet: true, heading: HEADING[shown.page] });
}

/** The layout check's findings, as the drift check runs it: in the layout's scope, the root alone in it. */
async function problems(
  page: Page,
  width: LayoutWidth,
  shown: Shown,
  selected = shown.selected ?? false,
): Promise<string[]> {
  const layout: Layout = LAYOUTS[shown.page];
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
