import { expect, type Locator, type Page } from '@playwright/test';
import type { DialogAuditTarget, DialogOpenerId } from '../../../lib/testing/selection/dialog-inventory';
import type { SurfaceTest } from '../../../lib/testing/selection/surface-groups';
import { dismissDialog, pressKey, settled } from '../../golden/support/steps/interaction';
import { inPageTab, metadataDiscardConfirmation } from '../../golden/support/steps/shared';
import { NARROW_ONLY_HIDDEN_FROM, narrowOnlyTab } from './narrow-only-tab';
import { phoneTaskView, expectPhoneTaskView } from './geometry-tab';
import { expectNoAxeViolations } from './axe';
import type { DialogOpener } from './dialog-opener';
import {
  expectDialogFits,
  expectNoSidewaysOverflow,
  expectPhoneMeasures,
  expectTouchTargets,
  nextFrames,
} from './layout-measure';
import { expectOpeningFocus, expectTabCycle } from './keyboard-path';
import { openLayerAt } from './open-layer';
import { DESKTOP, measureOnKeyboardOpen } from './open-layer-plan';
import type { SurfaceContext } from './surface-fixtures';
import { openSurface, surfaceDestination } from './surface-routes';
import { switchScheme } from '../../../lib/testing/scheme';

// The rendered audit of the inventories (werkflow-design, "Checklist"): every
// page of the route inventory in both themes, every in-page tab at every
// width, every dialog at 1280, 768 and 375 px with its keyboard path. The
// checks are soft, so one run names every defect of a page instead of the
// first; the test still fails on any of them.

const PHONE = { width: 375, height: 812 } as const;

/** The canon's widths: the phone, the upright tablet, two laptops and the wide desktop. */
const TAB_VIEWPORTS = [
  PHONE,
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  DESKTOP,
  { width: 1680, height: 1050 },
] as const;

const DIALOG_VIEWPORTS = [DESKTOP, { width: 768, height: 1024 }, PHONE] as const;

type Scheme = 'light' | 'dark';

async function inScheme(page: Page, scheme: Scheme, run: () => Promise<void>): Promise<void> {
  await switchScheme(page, scheme);
  try {
    await nextFrames(page);
    await run();
  } finally {
    await switchScheme(page, 'light');
  }
}

/** Axe in light and dark at the current width. */
async function axeBothThemes(page: Page, label: string, options: { include?: string; fieldWorker: boolean }) {
  for (const scheme of ['light', 'dark'] as const)
    await inScheme(page, scheme, async () => {
      await expectNoAxeViolations(page, `${label}, ${scheme}`, options).catch((error: unknown) => {
        expect.soft(error, `${label}, ${scheme}`).toBeUndefined();
      });
    });
}

async function softly(label: string, check: () => Promise<void>): Promise<void> {
  await check().catch((error: unknown) => {
    expect.soft(String(error).split('\n').slice(0, 12).join('\n'), label).toBe('');
  });
}

/** The page's default view: axe in both themes at 375 and 1280 px, and the field worker's 44 px targets on the phone. */
async function auditDefaultView(context: SurfaceContext): Promise<void> {
  const { page, role, route } = context;
  const fieldWorker = role === 'employee';
  for (const viewport of [DESKTOP, PHONE]) {
    await page.setViewportSize(viewport);
    await settled(page);
    await axeBothThemes(page, `${role} ${route} at ${viewport.width} px`, { fieldWorker });
    if (fieldWorker && viewport.width === PHONE.width)
      await expectTouchTargets(page.getByRole('main'), `${route} at 375 px`);
  }
  await page.setViewportSize(DESKTOP);
}

/**
 * One in-page tab: opened through its trigger, then the default-view measures
 * at every width, the strip keeping the active tab in view, and axe in both
 * themes at 375 and 1280 px.
 */
async function auditPageTab(context: SurfaceContext, value: string): Promise<void> {
  const { page, role, route } = context;
  const label = `${role} ${route} tab ${value}`;
  await page.setViewportSize(DESKTOP);
  const trigger = inPageTab(page.getByRole('main'), value);
  // A narrow-only pane switch (the office's start page) opens at the phone's width
  // and is hidden from 1280 px on, where its panes stand side by side.
  const narrowOnly = (await narrowOnlyTab(page.getByRole('main'), value).count()) > 0;
  if (narrowOnly) await page.setViewportSize(PHONE);
  await trigger.click();
  await expect(trigger).toHaveAttribute('data-state', 'active');
  await settled(page);
  for (const viewport of TAB_VIEWPORTS) {
    await page.setViewportSize(viewport);
    const at = `${label} at ${viewport.width} px`;
    await softly(at, () =>
      viewport.width === PHONE.width ? expectPhoneMeasures(page, at) : expectNoSidewaysOverflow(page, at),
    );
    if (phoneTaskView(route, viewport.width, value)) {
      await expect(trigger).toBeHidden();
      await expectPhoneTaskView(page, value);
    } else if (narrowOnly && viewport.width >= NARROW_ONLY_HIDDEN_FROM)
      await softly(`${at}: the pane switch gives way to both panes`, () => expect(trigger).toBeHidden());
    else
      await softly(`${at}: the active tab stays in its strip's view`, async () => {
        // A new width moves a strip far down the page off the screen. Scrolling the strip, not the
        // tab, brings it back and leaves the strip's own sideways position as the page set it.
        await trigger.locator('xpath=ancestor::*[@data-slot="tabs-list"]').scrollIntoViewIfNeeded();
        await expect(trigger).toBeInViewport({ ratio: 0.95 });
      });
    if (viewport.width === PHONE.width || viewport.width === DESKTOP.width)
      await axeBothThemes(page, at, { fieldWorker: role === 'employee' });
    if (viewport.width === PHONE.width && role === 'employee')
      await expectTouchTargets(page.getByRole('main'), at);
  }
  await page.setViewportSize(DESKTOP);
}

/** The dialog measures at the current width, the field worker's targets and axe at 375 and 1280 px. */
async function measureLayer(
  page: Page,
  layer: Locator,
  label: string,
  role: SurfaceContext['role'],
): Promise<void> {
  const width = page.viewportSize()?.width ?? DESKTOP.width;
  await softly(label, () => expectDialogFits(layer, label));
  if (width === PHONE.width && role === 'employee') await expectTouchTargets(layer, label);
  if (width !== 768)
    await axeBothThemes(page, label, {
      include: '[role="dialog"], [role="alertdialog"]',
      fieldWorker: role === 'employee',
    });
}

/** Both axe passes restore light. The Tab cycle must start where the opening left focus and scroll. */
async function measureBeforeTab(context: SurfaceContext, layer: Locator, label: string): Promise<void> {
  const unchanged = await layer.evaluateHandle((root) => {
    const focus = document.activeElement;
    const positions = [document.documentElement, root, ...root.querySelectorAll('*')].map((element) => ({
      element,
      top: element.scrollTop,
      left: element.scrollLeft,
    }));
    return () => ({
      focus: document.activeElement === focus,
      scroll: positions.every(
        ({ element, top, left }) => element.scrollTop === top && element.scrollLeft === left,
      ),
    });
  });
  try {
    await measureLayer(context.page, layer, label, context.role);
    expect
      .soft(await unchanged.evaluate((check) => check()), `${label}: measuring preserves focus and scroll`)
      .toEqual({ focus: true, scroll: true });
  } finally {
    await unchanged.dispose();
  }
}

/**
 * Open with Enter, check focus and Tab order, then Escape and focus return.
 * Measure a plain desktop dialog before Tab. Open every other width and
 * each dialog that needs its own setup anew, including its tab checks.
 */
async function auditDialog(
  context: SurfaceContext,
  target: DialogAuditTarget,
  opener: DialogOpener,
  fresh: boolean,
): Promise<void> {
  const { page, role } = context;
  const label = `${role} ${target.route} dialog ${target.opener}`;
  let desktopMeasured = false;
  const closeParents = async (): Promise<void> => {
    await opener.discardParent?.(page);
    for (const parent of opener.parents?.(page) ?? []) await dismissDialog(parent);
  };
  // The keyboard path at the trigger's own width: first focus, the Tab cycle,
  // Escape and focus return.
  const first = await openLayerAt(context, opener, opener.viewport?.width ?? DESKTOP.width, {
    fresh: false,
    onOpened: (layer) => expectOpeningFocus(layer, label),
  });
  if (opener.loading) {
    const close = first.layer.getByRole('button', { name: 'Schließen', exact: true });
    await expect(close).toBeEnabled();
    await pressKey(close, 'Tab', { into: close });
    await expect(close).toBeFocused();
    await pressKey(close, 'Shift+Tab', { into: close });
    await expect(close).toBeFocused();
    await pressKey(close, 'Escape', { into: close });
    await expect(first.layer).toBeHidden();
  } else {
    if (measureOnKeyboardOpen(target, opener, fresh)) {
      await measureBeforeTab(context, first.layer, `${label} at ${DESKTOP.width} px`);
      desktopMeasured = true;
    }
    await expectTabCycle(page, first.layer, label);
    if (opener.confirmDiscard) {
      await pressKey(first.layer, 'Escape', { into: first.layer.locator(':focus') });
      const question = metadataDiscardConfirmation(page);
      await expect(question.getByRole('button', { name: 'Zurück', exact: true })).toBeFocused();
      await pressKey(question, 'Enter', {
        into: question.getByRole('button', { name: 'Verwerfen', exact: true }),
      });
      await expect(question).toBeHidden();
      await expect(first.layer).toBeHidden();
    } else await dismissDialog(first.layer);
  }
  const returned = opener.returnFocus?.(context) ?? first.trigger;
  await softly(`${label}: Escape returns focus to the trigger`, () => expect(returned).toBeFocused());
  await closeParents();
  for (const viewport of DIALOG_VIEWPORTS) {
    if (desktopMeasured && viewport.width === DESKTOP.width) continue;
    const { layer } = await openLayerAt(context, opener, viewport.width, { fresh: true });
    const at = `${label} at ${viewport.width} px`;
    await measureLayer(page, layer, at, role);
    for (const value of target.tabs ?? []) {
      const tab = inPageTab(layer, value);
      await tab.click();
      await expect(tab).toHaveAttribute('data-state', 'active');
      await settled(layer);
      await measureLayer(page, layer, `${label} tab ${value} at ${viewport.width} px`, role);
    }
  }
  await page.setViewportSize(DESKTOP);
}

/** No dialog, alert dialog or sheet is open on the page. */
async function noLayerOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => document.querySelectorAll('[role="dialog"], [role="alertdialog"]').length === 0);
}

/**
 * One test of a surface group: opens the page for the role, audits its default
 * view and tabs when the test owns them, then each of its dialogs from a
 * freshly loaded page, so no dialog inherits the state another one left.
 * `openers` come from the modules under dialog-openers/ that the group's spec
 * imports. A spec imports only the modules its dialogs use, so a changed
 * helper of another area does not select its group (layout-groups.test.ts).
 */
export async function auditSurfaceTest(
  session: Omit<SurfaceContext, 'route'>,
  piece: SurfaceTest,
  openers: Partial<Record<DialogOpenerId, DialogOpener>>,
): Promise<void> {
  const { page, world, businessDate } = session;
  await page.setViewportSize(DESKTOP);
  const destination = await surfaceDestination(piece.route, page, world, businessDate);
  await openSurface(page, destination);
  const context: SurfaceContext = { ...session, route: destination.route };
  if (piece.defaultView) await auditDefaultView(context);
  for (const tab of piece.tabs) await auditPageTab(context, tab);
  let needsReload = piece.tabs.length > 0;
  for (const dialog of piece.dialogs) {
    const opener = openers[dialog.opener];
    if (!opener)
      throw new Error(`The spec passes no opener for ${dialog.opener}; import its dialog-openers/ module.`);
    const reload = needsReload || !(await noLayerOpen(page));
    if (reload) {
      await page.setViewportSize(DESKTOP);
      await openSurface(page, destination);
    }
    // The default audit already resized and probed the page, even when it left no layer open.
    await auditDialog(context, dialog, opener, reload || !piece.defaultView);
    needsReload = true;
  }
}
