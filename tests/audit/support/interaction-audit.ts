import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type CDPSession, type ElementHandle, type Locator, type Page } from '@playwright/test';
import {
  armInteractionProbe,
  interactionTargets,
  stageInteraction,
  prepareInteraction,
} from '../../../lib/testing/interaction-audit/browser';
import baseline from '../../../lib/testing/interaction-audit/baseline.json';
import { nextFrames } from './layout-measure';
import { currentRunKey, runDirectory } from '../../golden/support/run-state';

const OPEN_LAYERS =
  ':is([role=dialog], [role=alertdialog], [role=menu], [role=listbox]):not([data-state=closed])';

type AuditIdentity = { role: string; id: string; width: number; scheme: string };

/** Measures press feedback before cancellation; touch menus then prove their alternative actions. */
export async function measureInteractions(
  page: Page,
  identity: AuditIdentity,
  scope?: Locator,
): Promise<string[]> {
  const body = interactionRoot(page);
  const root = scope ?? body;
  const session = await page.context().newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', { enabled: identity.width === 375 });
  const breaches: string[] = [];
  const key = (kind: string, target: { path: string; decision: string | null }) =>
    target.decision
      ? [kind, target.decision].join('|')
      : [kind, identity.role, identity.id, identity.width, identity.scheme, target.path].join('|');
  const scroll = await page.evaluateHandle(() =>
    Array.from(document.querySelectorAll('*'))
      .filter(
        (element) =>
          element.scrollTop ||
          element.scrollLeft ||
          element.scrollHeight > element.clientHeight ||
          element.scrollWidth > element.clientWidth,
      )
      .map((element) => ({ element, top: element.scrollTop, left: element.scrollLeft })),
  );
  const focus = await page.evaluateHandle(() => document.activeElement);
  await page.mouse.move(-1, -1);
  await nextFrames(page);
  const targets = await interactionTargets(root);
  const touchPaths = new Set(
    targets
      .filter((target) => !target.hidden && target.name)
      .map((target) => `${target.owner}|${target.name}`),
  );
  const needsTouchPaths = identity.width === 375 && targets.some((target) => target.hidden);
  const hiddenActions: { path: string; name: string; owner: string; decision: string | null }[] = [];
  const selectedTabs = await page
    .locator('[role=tab][aria-selected=true]')
    .filter({ visible: true })
    .elementHandles();
  const menuPaths = new Set(
    targets.filter((target) => target.menuTrigger && !target.hidden).map((target) => target.path),
  );
  try {
    for (const target of targets) {
      const control = root.locator(target.path);
      if (identity.width === 375) {
        if (identity.role === 'employee' && target.small && !target.hidden)
          breaches.push(key('target44', target));
        if (target.smallText && !target.hidden) breaches.push(key('input16', target));
      }
      if (target.hidden) {
        if (identity.width === 375) {
          if (target.hoverReveal || (await revealByHover(page, control)))
            hiddenActions.push({
              path: target.path,
              name: target.name,
              owner: target.owner,
              decision: target.decision,
            });
          await page.mouse.move(-1, -1);
          continue;
        }
        if (!(await revealByHover(page, control))) {
          if (target.hoverReveal && target.action) breaches.push(key('press', target));
          continue;
        }
      }
      if (!target.action) continue;
      const point = await control.evaluateAll(stageInteraction);
      if (!point) {
        breaches.push(key('press', target));
        continue;
      }
      if (identity.width !== 375) {
        await page.mouse.move(point.x, point.y);
        await nextFrames(page);
      }
      const prepared = await control.evaluate(prepareInteraction, { ...point, layers: OPEN_LAYERS });
      if (!prepared.hit) {
        breaches.push(key('press', target));
        continue;
      }
      const { before, after, changedTabs } = await pressControl(session, control, {
        ...point,
        phone: identity.width === 375,
        tabs: selectedTabs,
      });
      if (before === after) breaches.push(key('press', target));
      const addedLayer =
        (await page.locator(OPEN_LAYERS).filter({ visible: true }).count()) > prepared.layers;
      if (needsTouchPaths && addedLayer) {
        for (const action of await interactionTargets(body))
          if (!action.hidden && action.name) touchPaths.add(`${action.owner}|${action.name}`);
        if ((await page.getByRole('menu').count()) > prepared.menus) menuPaths.add(target.path);
      }
      if (addedLayer) await closeProbeLayer(page);
      for (const [index, tab] of selectedTabs.entries())
        if (changedTabs[index]) {
          await tab.click();
          await nextFrames(page);
          await expect
            .poll(() => tab.getAttribute('aria-selected'), { message: 'the captured tab is restored' })
            .toBe('true');
        }
    }
    if (
      identity.width === 375 &&
      hiddenActions.some((action) => !action.name || !touchPaths.has(`${action.owner}|${action.name}`))
    )
      await collectTouchMenus(page, root, session, { touchPaths, menuPaths });
  } finally {
    for (const tab of selectedTabs) await tab.dispose();
    await session.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await session.detach();
    await scroll.evaluate((positions) => {
      for (const { element, top, left } of positions) {
        element.scrollTop = top;
        element.scrollLeft = left;
      }
    });
    await scroll.dispose();
    await focus.evaluate((element) => {
      if (element instanceof HTMLElement && element.isConnected) element.focus({ preventScroll: true });
    });
    await focus.dispose();
  }
  for (const action of hiddenActions)
    if (!action.name || !touchPaths.has(`${action.owner}|${action.name}`))
      breaches.push(key('touch-path', action));
  return [...new Set(breaches)];
}

/** Fail on new breaches; the run keeps measured keys for the UI waves. */
export async function expectInteractionFeedback(
  page: Page,
  identity: AuditIdentity,
  scope?: Locator,
): Promise<void> {
  const breaches = await measureInteractions(page, identity, scope);
  const directory = resolve(runDirectory(currentRunKey()), 'interaction-audit');
  mkdirSync(directory, { recursive: true });
  appendFileSync(resolve(directory, 'breaches.ndjson'), `${JSON.stringify({ identity, breaches })}\n`);
  const allowed: Readonly<Record<string, string>> = baseline;
  expect
    .soft(
      breaches.filter((entry) => !(entry in allowed)),
      `${identity.id}: first-frame and phone interaction breaches`,
    )
    .toEqual([]);
}

/** Reveal the same action a mouse user sees before sampling its press. */
async function revealByHover(page: Page, control: Locator): Promise<boolean> {
  const point = await control.evaluate((element) => {
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      const initial = ancestor.getBoundingClientRect();
      if (!initial.width || !initial.height) continue;
      ancestor.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const box = ancestor.getBoundingClientRect();
      const left = Math.max(0, box.left),
        right = Math.min(innerWidth, box.right);
      const top = Math.max(0, box.top),
        bottom = Math.min(innerHeight, box.bottom);
      if (right > left && bottom > top) return { x: (left + right) / 2, y: (top + bottom) / 2 };
    }
    return null;
  });
  if (!point) return false;
  await page.mouse.move(point.x, point.y);
  await nextFrames(page);
  return control.evaluate((element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return false;
    for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
      const style = getComputedStyle(ancestor);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0)
        return false;
    }
    return true;
  });
}

/** The app chrome and the main view share the document capture. */
export function interactionRoot(page: Page): Locator {
  return page.locator('body').filter({ visible: true });
}

/** Sample before release; cancellation never moves a held pointer or commits a click. */
async function pressControl(
  session: CDPSession,
  control: Locator,
  input: { x: number; y: number; phone: boolean; tabs: ElementHandle<Node>[] },
) {
  const probe = await armInteractionProbe(control);
  try {
    if (input.phone)
      await session.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: input.x, y: input.y }],
      });
    else
      await session.send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: input.x,
        y: input.y,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      });
    const result = await probe.evaluate(
      async (state, saved) => {
        const after = await state.next;
        if (!saved.phone) state.cancelMouse();
        return {
          before: state.before,
          after,
          changedTabs: saved.tabs.map(
            (tab) => tab instanceof Element && tab.getAttribute('aria-selected') === 'false',
          ),
        };
      },
      { phone: input.phone, tabs: input.tabs },
    );
    if (input.phone) await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    else
      await session.send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: -1,
        y: -1,
        button: 'left',
        buttons: 0,
        clickCount: 0,
      });
    return result;
  } finally {
    await probe.evaluate((state) => state.cleanup());
    await probe.dispose();
  }
}

/** A touch menu can open on release; no hover event or business action is sent. */
async function collectTouchMenus(
  page: Page,
  root: Locator,
  session: CDPSession,
  result: { touchPaths: Set<string>; menuPaths: ReadonlySet<string> },
): Promise<void> {
  const triggers = [...result.menuPaths].map((path) => root.locator(path));
  for (const trigger of triggers) {
    const point = await trigger.evaluateAll(stageInteraction);
    if (!point) continue;
    if ((await trigger.isDisabled()) || (await trigger.getAttribute('aria-expanded')) === 'true') continue;
    const prepared = await trigger.evaluate(prepareInteraction, { ...point, layers: OPEN_LAYERS });
    if (!prepared.hit) continue;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await nextFrames(page);
    for (const action of await interactionTargets(interactionRoot(page)))
      if (!action.hidden && action.name) result.touchPaths.add(`${action.owner}|${action.name}`);
    if ((await page.locator(OPEN_LAYERS).filter({ visible: true }).count()) > prepared.layers)
      await closeProbeLayer(page);
  }
}

async function closeProbeLayer(page: Page): Promise<void> {
  // eslint-disable-next-line playwright-spec/no-raw-key-press -- close only the probe's own layer; the captured page can deliberately hold a read
  await page.keyboard.press('Escape');
  await nextFrames(page);
}
