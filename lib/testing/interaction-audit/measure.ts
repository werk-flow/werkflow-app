import { expect, type CDPSession, type ElementHandle, type Locator, type Page } from '@playwright/test';
import {
  armPress,
  busyCount,
  historyEntry,
  holdCapturedTabs,
  interactionGeometry,
  interactionTargets,
  releaseCapturedTabs,
  releasePress,
  samplePress,
} from './browser';
import { nextFrames } from '../../../tests/audit/support/layout-measure';

const OPEN_LAYERS =
  ':is([role=dialog], [role=alertdialog], [role=menu], [role=listbox]):not([data-state=closed])';

type AuditIdentity = {
  role: string;
  id: string;
  width: number;
  scheme: string;
  /** The route whose captures share their page controls; without it every capture presses them all. */
  route?: string;
};

type InteractionTarget = Awaited<ReturnType<typeof interactionTargets>>[number];

const COVERED_BY = ' — covered by ';

/** A breach's key without the cover a press breach names after it; the baseline lists keys. */
export function breachKey(breach: string): string {
  return breach.split(COVERED_BY)[0] ?? breach;
}
type ProbeContext = {
  page: Page;
  root: Locator;
  session: CDPSession;
  identity: AuditIdentity;
  selectedTabs: ElementHandle<Node>[];
  breaches: string[];
  key: (kind: string, target: InteractionTarget) => string;
  touchPaths: Set<string>;
  menuPaths: Set<string>;
  hiddenActions: InteractionTarget[];
  needsTouchPaths: boolean;
  /** The route whose page controls one press covers; null for a dialog capture or one that needs touch paths. */
  route: string | null;
};

/**
 * The app shell's controls a worker has pressed, by role, width, scheme and control state. Every
 * page repeats the same sidebar, header and clock dock; pressing them on each capture cost the
 * acceptance groups most of their time and found nothing a first press had not.
 */
const pressedShell = new Set<string>();

/**
 * The page controls a worker has pressed, by role, width, scheme, route path, position, name, state
 * and classes. A route's tab and filter captures repeat most of its controls; the first capture that
 * presses one reports it. A control in an open layer or a dialog capture, and every control of a phone
 * capture that collects touch paths from its presses, is pressed every time.
 */
const pressedPage = new Set<string>();

/** Settle cosmetic hover/release paint before arming, never the measured press. */
async function prepareFrames(page: Page): Promise<void> {
  await nextFrames(page, { finishColorTransitions: true });
}

/** Preserve the capture while probing controls below its fold. */
async function rememberView(page: Page) {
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
  return { scroll, focus };
}

/** Puts back the remembered scroll and focus, so the next scheme's capture shows the view as captured. */
async function restoreView({ scroll, focus }: Awaited<ReturnType<typeof rememberView>>): Promise<void> {
  // A closing probe layer can still shrink a scroller and clamp its position; it holds once the layout returns.
  await expect
    .poll(
      () =>
        scroll.evaluate(
          (positions) =>
            positions.filter(({ element, top, left }) => {
              element.scrollTop = top;
              element.scrollLeft = left;
              return element.isConnected && (element.scrollTop !== top || element.scrollLeft !== left);
            }).length,
        ),
      { message: 'the interaction audit restores the captured scroll positions' },
    )
    .toBe(0);
  await scroll.dispose();
  await focus.evaluate((element) => {
    if (element instanceof HTMLElement && element.isConnected) element.focus({ preventScroll: true });
    // The body takes no focus: a trigger a closed probe layer refocused would show its keyboard ring next.
    if (document.activeElement !== element && document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
  });
  await focus.dispose();
}

/** Measures press feedback before cancellation; touch menus then prove their alternative actions. */
export async function measureInteractions(
  page: Page,
  identity: AuditIdentity,
  scope?: Locator,
): Promise<string[]> {
  const body = interactionRoot(page);
  const root = scope ?? body;
  const session = await page.context().newCDPSession(page);
  const breaches: string[] = [];
  // A shell control's key names no capture: whichever capture presses it first reports it.
  const key = (kind: string, target: { path: string; decision: string | null; shell: boolean }) =>
    target.decision
      ? [kind, target.decision].join('|')
      : [
          kind,
          identity.role,
          target.shell ? 'app-shell' : identity.id,
          identity.width,
          identity.scheme,
          target.path,
        ].join('|');
  const view = page.url();
  const captured = await rememberView(page);
  await page.mouse.move(-1, -1);
  await prepareFrames(page);
  const targets = await interactionTargets(root);
  const touchPaths = new Set(
    targets
      .filter((target) => !target.hidden && target.name)
      .map((target) => `${target.owner}|${target.name}`),
  );
  const needsTouchPaths = identity.width === 375 && targets.some((target) => target.hidden);
  const hiddenActions: InteractionTarget[] = [];
  const selectedTabs = await page
    .locator('[role=tab][aria-selected=true]')
    .filter({ visible: true })
    .elementHandles();
  const menuPaths = new Set(
    targets.filter((target) => target.menuTrigger && !target.hidden).map((target) => target.path),
  );
  try {
    await holdCapturedTabs(page, selectedTabs);
    await probeTargets(
      {
        page,
        root,
        session,
        identity,
        selectedTabs,
        breaches,
        key,
        touchPaths,
        menuPaths,
        hiddenActions,
        needsTouchPaths,
        // A phone capture with hover-only actions collects their touch paths from what its presses open.
        route: scope || needsTouchPaths ? null : (identity.route ?? null),
      },
      targets,
    );
    if (
      identity.width === 375 &&
      hiddenActions.some((action) => !action.name || !touchPaths.has(`${action.owner}|${action.name}`))
    )
      await collectTouchMenus(page, root, session, { touchPaths, menuPaths });
  } finally {
    await releaseCapturedTabs(page);
    for (const tab of selectedTabs) await tab.dispose();
    await session.detach();
    await restoreView(captured);
  }
  for (const action of hiddenActions)
    if (!action.name || !touchPaths.has(`${action.owner}|${action.name}`))
      breaches.push(key('touch-path', action));
  // A tab restore can rewrite the captured query (router.replace); the path is the view.
  expect(new URL(page.url()).pathname, 'the interaction audit leaves the captured view').toBe(
    new URL(view).pathname,
  );
  return [...new Set(breaches)];
}

async function probeTargets(context: ProbeContext, targets: InteractionTarget[]): Promise<void> {
  const { page, root, identity, breaches, key, hiddenActions } = context;
  for (const target of targets) {
    if (target.shell) {
      const pressed = [
        identity.role,
        identity.width,
        identity.scheme,
        target.path,
        target.name,
        target.state,
      ];
      if (pressedShell.has(pressed.join('|'))) continue;
      pressedShell.add(pressed.join('|'));
    }
    const control = root.locator(target.path);
    if (identity.width === 375) {
      if (identity.role === 'employee' && target.small && !target.hidden)
        breaches.push(key('target44', target));
      if (target.smallText && !target.hidden) breaches.push(key('input16', target));
    }
    if (target.hidden) {
      if (identity.width === 375) {
        if (target.hoverReveal || (await revealByHover(page, control))) hiddenActions.push(target);
        await page.mouse.move(-1, -1);
        continue;
      }
      if (!(await revealByHover(page, control))) {
        if (target.hoverReveal && target.action) breaches.push(key('press', target));
        continue;
      }
    }
    if (!target.action) continue;
    const once =
      !target.shell && context.route !== null && !target.path.includes('[data-state="open"]')
        ? [
            identity.role,
            identity.width,
            identity.scheme,
            context.route,
            target.path,
            target.name,
            target.state,
          ].join('|')
        : null;
    if (once !== null && pressedPage.has(once)) continue;
    if ((await pressVisibleAction(context, target, control)) && once !== null) pressedPage.add(once);
  }
}

/** Presses the control and returns whether it was measured; a control the app removed was not. */
async function pressVisibleAction(
  context: ProbeContext,
  target: InteractionTarget,
  control: Locator,
): Promise<boolean> {
  const { page, session, identity, selectedTabs, breaches, key, needsTouchPaths, touchPaths, menuPaths } =
    context;
  const phone = identity.width === 375;
  const covered = (cover: string | null) => `${key('press', target)}${cover ? `${COVERED_BY}${cover}` : ''}`;
  // Held from here on: a banner that leaves while the pointer moves shifts the paths of what follows it.
  let elements = await control.elementHandles();
  const { point, rendered, cover } = await page.evaluate(interactionGeometry, elements);
  if (!elements[0] || !point) {
    // A control the app removed on its own (an auto-dismissed banner) has nothing left to press.
    if (rendered) breaches.push(covered(cover));
    return rendered;
  }
  if (!phone) {
    await page.mouse.move(point.x, point.y);
    await prepareFrames(page);
  }
  let armed = await armPress(page, elements[0], { ...point, layers: OPEN_LAYERS });
  if (!armed.point && !phone) {
    // Hover can reveal a nested action over the first point, or draw the control anew. Find the exposed surface.
    if (!armed.rendered) elements = await control.elementHandles();
    const alternative = await page.evaluate(interactionGeometry, elements);
    if (elements[0] && alternative.point) {
      await page.mouse.move(alternative.point.x, alternative.point.y);
      await prepareFrames(page);
      armed = await armPress(page, elements[0], { ...alternative.point, layers: OPEN_LAYERS });
    }
  }
  const pressPoint = armed.point;
  if (!pressPoint) {
    if (armed.rendered) breaches.push(covered(armed.cover));
    return armed.rendered;
  }
  const view = page.url();
  // A tab can select on pointer-down through a server read (a URL tab); its selection lands with the read.
  const busy = selectedTabs.length && armed.tab ? armed.busy : null;
  const { before, after, missed, released } = await pressControl(page, session, { ...pressPoint, phone });
  // The control can leave between arming and the press (a banner's auto-dismiss makes it inert), and
  // the press then lands beneath it. A control that left has nothing to press; one still there was covered.
  const measured = missed === null || missed.rendered;
  if (missed?.rendered) breaches.push(covered(missed.cover));
  else if (missed === null && before === after) breaches.push(key('press', target));
  const addedLayer = released.layers > armed.layers;
  if (needsTouchPaths && addedLayer) {
    for (const action of await interactionTargets(interactionRoot(page)))
      if (!action.hidden && action.name) touchPaths.add(`${action.owner}|${action.name}`);
    if ((await page.getByRole('menu').count()) > armed.menus) menuPaths.add(target.path);
  }
  if (addedLayer) await closeProbeLayer(page);
  // A press can push another view in place (a chat on pointer-down); the next control and
  // the capture's later widths and schemes belong to the captured view. A replaced query (a tab)
  // keeps its history entry, so there is nothing to go back to; the tab restore below owns it.
  // Closing a layer can move the history itself, so the entry is read again after it.
  const pushed = (addedLayer ? await historyEntry(page) : released.history) !== armed.history;
  if (pushed) await returnToView(page, view);
  if (busy !== null) await settleTo(page, busy);
  // The release read the captured tabs; only a step after it can deselect one again.
  if (!released.tabLost && !addedLayer && !pushed && busy === null) return measured;
  for (const tab of selectedTabs)
    if ((await tab.getAttribute('aria-selected')) === 'false') {
      await tab.click();
      if (busy !== null) await settleTo(page, busy);
      await prepareFrames(page);
      await expect
        .poll(() => tab.getAttribute('aria-selected'), { message: 'the captured tab is restored' })
        .toBe('true');
    }
  return measured;
}

async function settleTo(page: Page, busy: number): Promise<void> {
  await expect
    .poll(() => busyCount(page), { message: "a tab press's read lands before the captured tab returns" })
    .toBeLessThanOrEqual(busy);
}

async function returnToView(page: Page, view: string): Promise<void> {
  await page.goBack({ waitUntil: 'commit' });
  await expect.poll(() => page.url(), { message: 'the captured view is restored' }).toBe(view);
  await prepareFrames(page);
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
  await prepareFrames(page);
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
  page: Page,
  session: CDPSession,
  input: { x: number; y: number; phone: boolean },
) {
  let sample: Awaited<ReturnType<typeof samplePress>> | undefined;
  let released: Awaited<ReturnType<typeof releasePress>> | undefined;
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
    sample = await samplePress(page, { cancelMouse: !input.phone });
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
  } finally {
    // The probe's listeners leave the page even when the press failed.
    released = await releasePress(page, OPEN_LAYERS);
  }
  if (!sample) throw new Error('The press probe returned no sample');
  return { ...sample, released };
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
    const { point } = await trigger.evaluateAll(interactionGeometry);
    if (!point) continue;
    if ((await trigger.isDisabled()) || (await trigger.getAttribute('aria-expanded')) === 'true') continue;
    const layers = page.locator(OPEN_LAYERS).filter({ visible: true });
    const before = await layers.count();
    if (!(await trigger.evaluateAll(interactionGeometry, point)).point) continue;
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await prepareFrames(page);
    for (const action of await interactionTargets(interactionRoot(page)))
      if (!action.hidden && action.name) result.touchPaths.add(`${action.owner}|${action.name}`);
    if ((await layers.count()) > before) await closeProbeLayer(page);
  }
}

async function closeProbeLayer(page: Page): Promise<void> {
  // Close only the probe's own layer; the captured page can deliberately hold a read.
  await page.keyboard.press('Escape');
  await prepareFrames(page);
}
