import { appendFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, type Page } from '@playwright/test';
import { armInteractionProbe, interactionTargets } from '../../../lib/testing/interaction-audit/browser';
import baseline from '../../../lib/testing/interaction-audit/baseline.json';
import { nextFrames } from './layout-measure';
import { currentRunKey, runDirectory } from '../../golden/support/run-state';

type AuditIdentity = { role: string; id: string; width: number; scheme: string };

/** Uses the acceptance inventory; pointer-down never commits a click or a navigation. */
export async function measureInteractions(page: Page, identity: AuditIdentity): Promise<string[]> {
  const root = page.locator('body').filter({ visible: true });
  const session = await page.context().newCDPSession(page);
  if (identity.width === 375) await session.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  const breaches: string[] = [];
  const key = (kind: string, path: string) =>
    [kind, identity.role, identity.id, identity.width, identity.scheme, path].join('|');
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
  await nextFrames(page);
  const targets = await root.evaluate(interactionTargets);
  const touchPaths = new Set(
    targets
      .filter((target) => !target.hidden && target.name)
      .map((target) => `${target.owner}|${target.name}`),
  );
  const hiddenActions: { path: string; name: string; owner: string }[] = [];
  try {
    for (const target of targets) {
      const control = root.locator(target.path);
      if (identity.width === 375) {
        if (identity.role === 'employee' && target.small && !target.hidden)
          breaches.push(key('target44', target.path));
        if (target.smallText && !target.hidden) breaches.push(key('input16', target.path));
      }
      if (target.hidden) {
        // A hover-only control with a painted box must be reachable on touch too.
        if (identity.width === 375) {
          await control.scrollIntoViewIfNeeded();
          const box = await control.boundingBox();
          if (box) {
            await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await nextFrames(page);
            const revealed = await control.evaluate((element) => {
              for (let ancestor: Element | null = element; ancestor; ancestor = ancestor.parentElement) {
                const style = getComputedStyle(ancestor);
                if (style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
              }
              return true;
            });
            if (revealed) hiddenActions.push({ path: target.path, name: target.name, owner: target.owner });
            await page.mouse.move(0, 0);
          }
        }
        continue;
      }
      if (!(await control.isVisible())) {
        breaches.push(key('press', target.path));
        continue;
      }
      await control.evaluate((element) =>
        element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }),
      );
      const box = await control.boundingBox();
      if (!box) continue;
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      if (identity.width !== 375) await page.mouse.move(x, y);
      if (identity.width !== 375) await nextFrames(page);
      const layers = await page
        .locator('[role=dialog]:visible, [role=menu]:visible, [role=listbox]:visible')
        .count();
      const hit = await control.evaluate(
        (element, point) => element.contains(document.elementFromPoint(point.x, point.y)),
        { x, y },
      );
      if (!hit) {
        breaches.push(key('press', target.path));
        continue;
      }
      const selectedTabs = await page
        .locator('[role=tab][aria-selected=true]')
        .filter({ visible: true })
        .elementHandles();
      const probe = await control.evaluateHandle(armInteractionProbe);
      if (identity.width === 375)
        await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      else await page.mouse.down();
      const { before, after } = await probe.evaluate(async (state) => ({
        before: state.before,
        after: await state.next,
      }));
      await probe.dispose();
      if (before === after) breaches.push(key('press', target.path));
      for (const action of await root.evaluate(interactionTargets))
        if (!action.hidden && action.name) touchPaths.add(`${action.owner}|${action.name}`);
      // Releasing outside the target avoids click, submit, delete and navigation.
      if (identity.width === 375)
        await session.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
      else {
        await page.mouse.move(0, 0);
        await page.mouse.up();
      }
      if (
        (await page.locator('[role=dialog]:visible, [role=menu]:visible, [role=listbox]:visible').count()) >
        layers
      )
        // eslint-disable-next-line playwright-spec/no-raw-key-press -- cancel only the layer opened by the probe; the captured page may deliberately hold its read and must remain busy
        await page.keyboard.press('Escape');
      for (const tab of selectedTabs) {
        if ((await tab.getAttribute('aria-selected')) === 'false')
          await tab.evaluate((element) => {
            if (element instanceof HTMLElement) element.click();
          });
        await tab.dispose();
      }
    }
  } finally {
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
      breaches.push(key('touch-path', action.path));
  return breaches;
}

/** Fail on new breaches; the run keeps measured keys for the UI waves. */
export async function expectInteractionFeedback(page: Page, identity: AuditIdentity): Promise<void> {
  const breaches = await measureInteractions(page, identity);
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
