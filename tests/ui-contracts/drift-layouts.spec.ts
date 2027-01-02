import { openComparison } from './open-comparison';
import { showAppFonts } from '../audit/support/app-fonts';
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
import { captureTarget } from '../audit/support/drift/capture-target';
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
    heading: HEADING[shown.page],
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
  const layout: Layout = LAYOUTS[shown.page];
  const scope: Scope = layout.scope ?? 'main';
  return inScope(page, scope, async () => {
    expect(await outermostPatterns(page)).toEqual([layout.pattern]);
    const arrangement = arrangementAt(layout, width);
    const found = await layoutFindings(page, { pattern: layout.pattern, arrangement, selected });
    return found.map(({ found: problem }) => problem);
  });
}

for (const [width, shown] of [
  [375, { page: 'list', selected: true }],
  [375, { page: 'chat' }],
  [375, { page: 'form' }],
  [1280, { page: 'dialog' }],
] as const)
  test(`the ${shown.page} page${'selected' in shown ? ' with rows selected' : ''} keeps its layout at ${width} px`, async ({
    page,
  }) => {
    await show(page, width, shown);
    expect(await problems(page, width, shown)).toEqual([]);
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

test('the desktop field action is present once and belongs to the header', async ({ page }) => {
  const shown = { page: 'field' } as const;
  await show(page, 1280, shown);
  const next = page.getByRole('main').locator('[data-pattern-region="next"]');
  await next.evaluate((node) => document.querySelector('[data-page-body]')?.prepend(node));
  expect(await problems(page, 1280, shown)).toContain('record-page: next stands in the top, not in header');
  await next.evaluate((node) => document.querySelector('[data-pattern-region="main"]')?.prepend(node));
  expect(await problems(page, 1280, shown)).toContain('record-page: next stands in main, not in header');
  await next.evaluate((node) => node.after(node.cloneNode(true)));
  expect(await problems(page, 1280, shown)).toContain('record-page: next shows 2 times');
});

test('the field layout refuses reversed columns at 1920 px', async ({ page }) => {
  const shown = { page: 'field' } as const;
  await show(page, 1920, shown);
  await page.addStyleTag({ content: '[data-pattern-region="side"] {order:-1}' });
  expect(await problems(page, 1920, shown)).toContain('record-page: side starts left of the end of main');
});

function recordProblems(page: Page, width: LayoutWidth) {
  const columns = recordColumns(width, {
    facts: ['kunde', 'ort'],
    main: ['details', 'termin'],
    afterMain: ['material'],
    afterFacts: ['dateien'],
    continuation: ['notiz'],
    history: ['verlauf'],
  });
  return page.evaluate((columns) => {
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
        previous = box;
      }
      right = previous?.right ?? right;
    }
    const retry = document.querySelector('#dateien [role="alert"] button');
    if (!retry?.checkVisibility({ visibilityProperty: true })) issues.push('missing retry');
    return issues;
  }, columns);
}

for (const width of [375, 1280, 1920] as const)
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
  await page.getByRole('button', { name: 'Verwerfen', exact: true }).press('Enter');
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
    ['Uhrzeit', facts.getByRole('group', { name: 'Uhrzeit' }).getByRole('textbox')],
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
    await page.getByRole('button', { name: 'Verwerfen', exact: true }).press('Enter');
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

test('in a card, a late „Kolonne“ takes the focus only while the user has not moved it', async ({ page }) => {
  for (const moved of [false, true]) {
    await show(page, 1280, { page: 'record', example: 'card-fields' });
    await holdFieldEditor(page);
    const row = page.getByRole('group', { name: 'Kolonne', exact: true });
    await row.getByRole('button', { name: 'Kolonne bearbeiten' }).press('Enter');
    const cancel = row.getByRole('button', { name: 'Abbrechen' });
    if (moved) await cancel.focus();
    await answerFieldEditor(page, true);
    await expect(row.getByRole('combobox')).toBeVisible();
    await expect(moved ? cancel : row.getByRole('combobox')).toBeFocused();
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
    fault: 'extra',
    page: 'list',
    width: 1280,
    problem: 'list-page: figures shows, but the layout does not name it',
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
    fault: 'hidden-part',
    page: 'chat',
    width: 375,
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

async function openGroups(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await openContractFixture(page, 'form-read', { stylesheet: true, heading: 'Rückruf vorbereiten' });
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Zeiterfassung');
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

test('one failed refresh behind two groups shows one notice, holds both, keeps the draft and leaves the rest usable', async ({
  page,
}) => {
  await openGroups(page, 1280);
  const main = page.getByRole('main');
  const minutes = page.getByRole('textbox', { name: 'Automatische Schwelle (Minuten)' });
  await minutes.fill('360');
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
  const position = await body.evaluate((node) => node.scrollTop);
  await save.click();
  await expect(name).toBeFocused();
  expect(await body.evaluate((node) => node.scrollTop)).toBe(position);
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

  const inboxTitle = 'Urlaub 14.–16.12.';

  test('crossing another task on the way to the preview does not change where it leads', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-08T08:00:00Z') });
    await openSplit(page, 1280, 'ready');
    await page.clock.pauseAt(new Date('2026-09-08T08:01:00Z'));
    const rows = page.getByRole('main').locator('[data-slot="list-row"]');
    const open = page.getByRole('complementary').getByRole('link', { name: 'Öffnen' });
    const request = rows.filter({ hasText: 'Neue Anfrage' });
    await rows.filter({ hasText: 'Übergabe prüfen' }).focus();
    await expect(open).toHaveAttribute('href', '/auftraege');
    await request.hover();
    await page.clock.runFor(99);
    await open.hover();
    await page.clock.runFor(100);
    await expect(open).toHaveAttribute('href', '/auftraege');
    // A hover that stays does choose.
    await request.hover();
    await page.clock.runFor(100);
    await expect(open).toHaveAttribute('href', '/anfragen');
  });

  test('a hover on a row that a filter took away chooses nothing once the row is back', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-09-08T08:00:00Z') });
    await openSplit(page, 1280, 'ready');
    await page.clock.pauseAt(new Date('2026-09-08T08:01:00Z'));
    const rows = page.getByRole('main').locator('[data-slot="list-row"]');
    const detail = page.getByRole('complementary');
    const areas = page.getByRole('tablist', { name: 'Bereich' });
    await areas.getByRole('tab', { name: 'Alle' }).focus();
    await rows.filter({ hasText: 'Übergabe prüfen' }).hover();
    await page.clock.runFor(30);
    // The row leaves under the resting mouse, which fires no mouseleave, and is back before the hover would choose.
    await page.keyboard.press('ArrowRight');
    await page.clock.runFor(20);
    await expect(areas.getByRole('tab', { name: 'Team', selected: true })).toBeFocused();
    await expect(rows).toHaveCount(1);
    await page.keyboard.press('ArrowLeft');
    await page.clock.runFor(20);
    await expect(rows).toHaveCount(3);
    await page.clock.runFor(80);
    await expect(rows.filter({ hasText: 'Urlaubsantrag' })).toHaveAttribute('aria-current', 'true');
    await expect(detail.getByRole('heading', { name: inboxTitle })).toBeVisible();
  });

  test('a list that changes keeps the previewed row at 1280', async ({ page }) => {
    await openSplit(page, 1280, 'ready');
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

  for (const width of [375, 1280]) {
    test(`at ${width} px the filter stands in the search row and Tab follows what is seen`, async ({
      page,
    }) => {
      await openArea(page, width, 'area');
      const area = page.getByRole('navigation', { name: 'Rechnungsbereiche' });
      await expect(area.getByRole('link')).toHaveText(['Ausgang', 'Eingang', 'Offene Posten']);
      await expect(area.getByRole('link', { name: 'Eingang' })).toHaveAttribute('aria-current', 'page');
      const phone = width === 375;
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
    });
  }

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
});

test('a table that outgrows its column later scrolls by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openContractFixture(page, 'list-page', { stylesheet: true, heading: 'Aufgaben' });
  const body = page.getByRole('main').locator('[data-page-body]');
  const region = body.locator('[data-scroll-region="table"]');
  await expect(region).toHaveCSS('overflow-x', 'visible');
  await page.addStyleTag({ content: 'table { min-width: 100vw; }' });
  await expect(region).toHaveCSS('overflow-x', 'auto');
  expect(await body.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await region.press('ArrowRight');
  await expect.poll(() => region.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
});

test('comparison keeps the original in place in form mode at 1280 px', async ({ page }) => {
  await openComparison(page, 1280, 'form');
  const arrangement: Arrangement<string> = {
    rows: ['header', ['facts', 'main'], 'original', 'side', 'history'],
    inside: { main: ['next'] },
    nested: { facts: { pattern: 'form', rows: ['fields', 'actions'] } },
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
  const scroll = page.getByRole('region', { name: 'Angaben' });
  await scroll.evaluate((node) => (node.scrollTop = 100));
  const overlap = await page.addStyleTag({
    content: 'form > [data-pattern-region="actions"] { transform: translateY(-96px); }',
  });
  expect((await findings()).map((finding) => finding.found)).toContainEqual(
    expect.stringContaining('actions starts above'),
  );
  expect(await scroll.evaluate((node) => node.scrollTop)).toBe(100);
  await overlap.evaluate((node) => node.parentNode?.removeChild(node));
  await page.addStyleTag({
    content: '[data-pattern-region="original"] { transform: translateY(-10rem); }',
  });
  expect((await findings()).map((finding) => finding.found)).toContainEqual(
    expect.stringContaining('original starts above'),
  );
});
