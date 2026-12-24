// Rule test: interaction enforcement measures rendered feedback and phone controls.
import { interactionTargets } from '../../lib/testing/interaction-audit/browser';
import { expect, test } from '@playwright/test';
import { interactionRoot, measureInteractions } from '../../lib/testing/interaction-audit/measure';

const identity = { role: 'employee', id: 'contract', width: 375, scheme: 'light' };

for (const covered of [false, true]) {
  test(`a wrapped inline link is pressed on its text, while an overlay still blocks it: ${covered}`, async ({
    page,
  }) => {
    await page.setContent(
      `<style>section {position:relative;width:200px;line-height:40px} a {font-size:16px;background:white} span {position:absolute;inset:0}</style><section><a href="#person" onpointerdown="this.style.background='black'">Emil<br>Golden</a>${covered ? '<span></span>' : ''}</section>`,
    );
    const breaches = await measureInteractions(page, { ...identity, width: 1280 });
    expect(breaches).toEqual(covered ? [expect.stringContaining('press|')] : []);
  });
}

test('a control that leaves interaction after its capture, like an exiting banner, is not pressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // The first press turns the banner inert, as a banner's exit does; hit testing then passes through it.
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} aside {position:fixed;top:0;right:0}</style><button onpointerdown="this.style.background='black';document.querySelector('aside').inert=true">Umlagern</button><aside><button onpointerdown="this.style.background='black'">Hinweis schließen</button></aside>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
});

// The first probe arms by adding its capture pointerdown listener; the planted change lands right after
// it, before the press arrives, as a banner's auto-dismiss can.
const AFTER_ARMING = (change: string) =>
  `<script>const add = document.addEventListener.bind(document); let armed = false; document.addEventListener = (type, listener, options) => { add(type, listener, options); if (!armed && type === 'pointerdown' && options?.capture) { armed = true; ${change} } };</script>`;

test('a control that turns inert between arming and the press, like an auto-dismissed banner, is no press breach', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white}</style><aside><button aria-label="Hinweis schließen">×</button></aside>${AFTER_ARMING("document.querySelector('aside').inert = true;")}`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
});

test('a control removed between arming and the press is judged itself, not the sibling that takes its path', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black}</style><aside id="banner"><button aria-label="Hinweis schließen">×</button></aside><aside><button>Speichern</button></aside>${AFTER_ARMING("document.getElementById('banner').remove();")}`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
});

// Runs a change right after the audit has read the banner's control for its press.
const AFTER_READING_CONTROL = `<script>const set = Reflect.set; Reflect.set = (target, key, value) => { const done = set(target, key, value); if (key === Symbol.for('werkflow.interaction-audit-root')) value.closest('#banner')?.remove(); return done; };</script>`;

for (const [moment, change] of [
  [
    'while the pointer moves to it',
    `<script>banner.addEventListener('mousemove', () => banner.remove());</script>`,
  ],
  ['while its press is armed', AFTER_READING_CONTROL],
] as const) {
  test(`a control removed ${moment}, like a banner that dismisses itself, is no press breach`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.setContent(
      `<style>button {width:100px;height:44px;background:white}</style><aside id="banner"><button aria-label="Hinweis schließen">×</button></aside><button onpointerdown="this.style.background='black'">Speichern</button>${change}`,
    );
    expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
    await expect(page.getByRole('button')).toHaveCount(1);
  });
}

const REDRAW = 'this.replaceWith(this.cloneNode(true));';
for (const { change, width = 1280, hover = '', script = '', cover = '' } of [
  { change: 'stays while a banner before it leaves', hover: 'banner.remove()' },
  { change: 'is drawn anew on every pointer move', hover: REDRAW },
  {
    change: 'is drawn anew under an overlay',
    hover: `${REDRAW} document.querySelector('aside').hidden = false`,
    cover: ' — covered by fixed aside',
  },
  {
    change: 'is drawn anew on a phone after it was found',
    width: 375,
    script: `<script>save.scrollIntoView = () => queueMicrotask(() => save.replaceWith(save.cloneNode(true)));</script>`,
  },
]) {
  test(`a control that ${change} is not skipped`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.setContent(
      `<style>button {width:100px;height:44px;background:white;border:0;outline:none} aside {position:fixed;inset:0}</style><div id="banner" style="position:fixed;right:0"><button onpointerdown="this.style.background='black'">Hinweis schließen</button></div><div><button id="save" onmousemove="${hover}">Speichern</button></div><aside hidden></aside>${script}`,
    );
    expect(await measureInteractions(page, { ...identity, width })).toEqual([
      `press|employee|contract|${width}|light|:scope > div:nth-of-type(2) > button:nth-of-type(1)${cover}`,
    ]);
  });
}

test('a capture whose root is missing still fails', async ({ page }) => {
  await page.setContent('<button>Los</button>');
  await expect(interactionTargets(page.getByRole('dialog'))).rejects.toThrow('exactly one root');
});

test('a control whose own press makes it inert still needs press feedback', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<button style="width:100px;height:44px;background:white;border:0;outline:none" onpointerdown="this.inert=true">Schließen</button>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([
    'press|employee|contract|1280|light|:scope > button:nth-of-type(1)',
  ]);
});

test('a control covered between arming and the press still fails, and its breach names the cover', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black} div {position:fixed;inset:0}</style><button>Los</button>${AFTER_ARMING("const cover = document.createElement('div'); cover.dataset.slot = 'planted-overlay'; document.body.append(cover);")}`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([
    expect.stringMatching(/^press\|.* — covered by fixed div\[data-slot="planted-overlay"\]$/),
  ]);
});

test('a control hidden only from assistive technology after its capture is still pressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // aria-hidden leaves the button pressable, so its missing press feedback still fails.
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} aside {position:fixed;top:0;right:0}</style><button onpointerdown="this.style.background='black';document.querySelector('aside').setAttribute('aria-hidden','true')">Umlagern</button><aside><button>Hinweis schließen</button></aside>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([
    expect.stringMatching(/^press\|.*:scope > aside:nth-of-type\(1\) > button:nth-of-type\(1\)$/),
  ]);
});

test('a control under a fixed overlay still fails, and its breach names the overlay', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} div {position:fixed;inset:0}</style><button onpointerdown="this.style.background='black'">Los</button><div data-slot="planted-overlay"></div>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([
    expect.stringMatching(/^press\|.* — covered by fixed div\[data-slot="planted-overlay"\]$/),
  ]);
});

test('text entry and labels use native focus feedback, while their phone targets are still measured', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>input,label,textarea,[contenteditable],[role=group] {display:block;width:100px;height:43px;background:white;border:0;outline:none;font-size:16px}</style><label for="name">Name</label><input id="name"><textarea aria-label="Notiz"></textarea><div contenteditable="true" aria-label="Beschreibung"></div><div role="group" class="focus-field" tabindex="0" onclick="void 0">Datum</div><div role="group" tabindex="0" onclick="void 0"><span data-segment="hours">08</span>:<span data-segment="minutes">00</span></div>`,
  );
  const breaches = await measureInteractions(page, identity);
  expect(breaches.filter((key) => key.startsWith('press|'))).toEqual([]);
  expect(breaches.filter((key) => key.startsWith('target44|'))).toHaveLength(6);
});

test('static rows and event propagation wrappers are not actions', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>div {width:200px;height:100px} button {width:100px;height:44px;background:white}</style><div data-slot="list-row">Auftrag</div><div role="presentation" onclick="event.stopPropagation()"><button onpointerdown="this.style.background='black'">Öffnen</button></div>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([]);
});

test('press feedback is measured on touch-down before release', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 44px; height: 44px; background: white; } </style><button onpointerdown="this.style.background='black'">Los</button>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([]);
});

test('release-only feedback fails the first-frame invariant', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 44px; height: 44px; background: white; }</style><button onclick="this.style.background='black'">Los</button>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('press|')]);
});

test('phone controls are measured at 44 px and text inputs at 16 px', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 43px; height: 43px; } input { font-size: 15px; width: 100px; height: 44px; } :active { background: black; }</style><button>Los</button><input aria-label="Name">`,
  );
  const breaches = await measureInteractions(page, identity);
  expect(breaches.filter((key) => key.startsWith('target44|'))).toHaveLength(1);
  expect(breaches.filter((key) => key.startsWith('input16|'))).toHaveLength(1);
});

test('a 44 px control keeps its size while it slides, and a 43.98 px control is still too small', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>div {position:absolute;top:60px} button {display:block;width:100px;padding:0}</style><div><button style="height:44px">Schließen</button><button style="height:43.98px">Los</button></div>`,
  );
  // Stop the slide where Chromium's rounding makes the 44 px box a little smaller.
  const measured = await page.getByRole('button', { name: 'Schließen' }).evaluate((button) => {
    const slide = button.parentElement;
    if (!slide) throw new Error('The button slides in its parent.');
    for (let step = 0; step <= 2000; step += 1) {
      slide.style.transform = `translateY(${step / 250 - 8}px)`;
      const { height } = button.getBoundingClientRect();
      if (height < 44) return height;
    }
    return 44;
  });
  expect(measured).toBeLessThan(44);
  const targets = await interactionTargets(interactionRoot(page));
  expect(targets.map(({ name, small }) => ({ name, small }))).toEqual([
    { name: 'Schließen', small: false },
    { name: 'Los', small: true },
  ]);
});

test('a hidden hover action has no direct touch path', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 44px; height: 44px; opacity: 0; } div:hover button { opacity: 1; }</style><div><button>Bearbeiten</button></div>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('touch-path|')]);
});

test('a hover action with a visible equivalent on the same row has a touch path', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; } .hidden { opacity: 0; } section:hover .hidden { opacity: 1; }</style><section><button class="hidden">Bearbeiten</button><button onpointerdown="this.style.background='black'">Bearbeiten</button></section>`,
  );
  const breaches = await measureInteractions(page, identity);
  expect(breaches.filter((key) => key.startsWith('touch-path|'))).toEqual([]);
});

test('another row does not excuse a hover-only action', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; } .hidden { opacity: 0; } section:hover .hidden { opacity: 1; }</style><section><button class="hidden">Bearbeiten</button></section><section><button onpointerdown="this.style.background='black'">Bearbeiten</button></section>`,
  );
  const breaches = await measureInteractions(page, identity);
  expect(breaches.filter((key) => key.startsWith('touch-path|'))).toHaveLength(1);
});

test('a tab selected on mouse-down is restored before measuring the next control', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; } [aria-selected=true] { background: black; color: white; }</style><button role="tab" aria-selected="true" onmousedown="this.setAttribute('aria-selected','true'); this.nextElementSibling.setAttribute('aria-selected','false')">Tag</button><button role="tab" aria-selected="false" onmousedown="this.setAttribute('aria-selected','true'); this.previousElementSibling.setAttribute('aria-selected','false')">Woche</button>`,
  );
  await measureInteractions(page, { ...identity, width: 1280 });
  await expect(page.getByRole('tab', { name: 'Tag' })).toHaveAttribute('aria-selected', 'true');
});

test('changing only an invisible child cannot pass as visible feedback', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; outline: none; } span { opacity: 0; }</style><button onpointerdown="this.firstElementChild.style.color='red'">Los<span>Versteckt</span></button>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('press|')]);
});

test('measuring controls below the fold restores the captured scroll position', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>main { height: 500px; overflow: auto; } .space { height: 1000px; } button { width: 100px; height: 44px; }</style><main><div class="space"></div><button onpointerdown="this.style.background='black'">Los</button></main>`,
  );
  await measureInteractions(page, identity);
  await expect(page.getByRole('main')).toHaveJSProperty('scrollTop', 0);
});

test('a probe layer that still shrinks the page while it closes cannot clamp the captured scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>main { height: 500px; overflow: auto; } #space { height: 1000px; } button { width: 100px; height: 44px; }</style><main><div id="space"></div><button onpointerdown="document.getElementById('menu').hidden=false; this.style.background='black'">Aktionen</button></main><div id="menu" role="menu" hidden>Aktionen</div><script>document.addEventListener('keydown', (event) => { if (event.key !== 'Escape') return; document.getElementById('menu').hidden = true; const space = document.getElementById('space'); space.style.height = '0'; setTimeout(() => { space.style.height = ''; }, 300); });</script>`,
  );
  await page.getByRole('main').evaluate((main) => main.scrollTo({ top: 300 }));
  await measureInteractions(page, identity);
  await expect(page.getByRole('main')).toHaveJSProperty('scrollTop', 300);
});

test('a menu opened by the probe closes while the captured page keeps loading', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; }</style><div data-slot="skeleton">Wird geladen</div><button onpointerdown="document.getElementById('menu').hidden=false; this.style.background='black'">Aktionen</button><div id="menu" role="menu" hidden>Aktionen</div><script>document.addEventListener('keydown', (event) => { if (event.key === 'Escape') document.getElementById('menu').hidden = true; });</script>`,
  );
  await measureInteractions(page, identity);
  await expect(page.getByRole('menu')).toBeHidden();
});

test('a menu that returns focus to its trigger on close leaves no focus for the next capture', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; }</style><button id="trigger" onpointerdown="document.getElementById('menu').hidden=false; this.style.background='black'">Aktionen</button><div id="menu" role="menu" hidden>Aktionen</div><script>document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { document.getElementById('menu').hidden = true; document.getElementById('trigger').focus(); } });</script>`,
  );
  await measureInteractions(page, identity);
  expect(
    await page.evaluate(() => document.activeElement === document.body),
    'the captured page had no focused control, so its next scheme shows no keyboard ring',
  ).toBe(true);
});

test('generated control paths stay within the body root', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white}</style><div><button onpointerdown="this.style.background='black'">Erste Aktion</button><section><div><button onpointerdown="this.style.background='black'">Zweite Aktion</button></div></section></div>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([]);
});

test('pointer intent bookkeeping does not make a wrapper an action', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white}</style><div id="intent"><button onpointerdown="this.style.background='black'">Los</button></div>`,
  );
  await page.evaluate(() => {
    const wrapper = document.getElementById('intent');
    if (!wrapper) throw new Error('Missing intent wrapper');
    // React stores the Card's intent preloader on the host without an onClick action.
    Object.defineProperty(wrapper, '__reactProps$probe', {
      enumerable: true,
      value: { onPointerDown: () => undefined },
    });
  });
  expect(await measureInteractions(page, identity)).toEqual([]);
});

test('dialog control identities ignore unrelated portal siblings', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white}</style><div role="dialog" data-slot="dialog-content" data-state="open"><button onpointerdown="this.style.background='black'">Los</button></div>`,
  );
  const body = interactionRoot(page);
  const before = await interactionTargets(body);
  await page.evaluate(() => {
    const sibling = document.createElement('div');
    sibling.setAttribute('aria-hidden', 'true');
    document.body.prepend(sibling);
  });
  expect(await interactionTargets(body)).toEqual(before);
  expect(await measureInteractions(page, identity)).toEqual([]);
});

test('an SVG action is measured against the employee target size', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<svg role="button" aria-label="Aufträge anzeigen" width="43" height="43" onpointerdown="this.firstElementChild.style.fill='black'"><rect width="43" height="43" fill="white" /></svg>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('target44|')]);
});

test('a hover action hidden with display none needs a touch path', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>section {width:100px;height:44px} button {display:none;width:100px;height:44px} @media (hover:hover) {section:hover button {display:block}}</style><section><button class="hidden group-hover:block">Bearbeiten</button></section>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('touch-path|')]);
});

test('desktop hover-revealed controls also need feedback when pressed', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>section {width:100px;height:44px} button {opacity:0;width:100px;height:44px;background:white;border:0;outline:none} section:hover button {opacity:1}</style><section><button>Bearbeiten</button></section>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([
    expect.stringContaining('press|'),
  ]);
});

test('a nonmodal capture probes its layer without pressing the background', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white}</style><button onpointerdown="document.getElementById('layer').hidden=true;this.style.background='black'">Untergrund</button><div id="layer" role="dialog" data-slot="popover-content" data-state="open"><button onpointerdown="this.style.background='black'">Bearbeiten</button></div>`,
  );
  const layer = page.getByRole('dialog');
  expect(await measureInteractions(page, identity, layer)).toEqual([]);
  await expect(layer).toBeVisible();
});

test('a portalled overflow menu supplies the same object touch action', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} .hidden-action {opacity:0} section:hover .hidden-action {opacity:1}</style><div id="panel" role="dialog" data-slot="dialog-content" data-state="open"><section><button class="hidden-action">Bearbeiten</button><button id="trigger" onpointerdown="document.getElementById('panel').setAttribute('aria-hidden','true'); document.getElementById('menu').hidden=false; this.style.background='black'">Aktionen</button></section></div><div role="menu" id="menu" aria-labelledby="trigger" hidden><div role="menuitem">Bearbeiten</div></div><script>document.addEventListener('keydown', (event) => {if(event.key === 'Escape') {document.getElementById('menu').hidden=true; document.getElementById('panel').removeAttribute('aria-hidden');}})</script>`,
  );
  expect(await measureInteractions(page, identity, page.getByRole('dialog'))).toEqual([]);
});

test('a nonvisual dialog attribute cannot count as press feedback', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white;border:0;outline:none}</style><div role="dialog" data-slot="dialog-content" data-state="open"><button onpointerdown="this.parentElement.dataset.pointer='down'">Los</button></div>`,
  );
  expect(await measureInteractions(page, identity, page.getByRole('dialog'))).toEqual([
    expect.stringContaining('press|'),
  ]);
});

test('a desktop probe neither drags nor commits its press', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black}</style><button onclick="document.body.dataset.committed='yes'">Los</button><script>document.addEventListener('pointermove', event => {if(event.buttons) document.body.dataset.dragged='yes'})</script>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  expect(await interactionRoot(page).getAttribute('data-dragged')).toBeNull();
  expect(await interactionRoot(page).getAttribute('data-committed')).toBeNull();
});

test('a focusable reading region is not a clickable action', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>div {width:200px;height:100px;background:white;outline:none}</style><div role="region" tabindex="0" aria-label="Kalenderansicht">Kalender</div>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([]);
});

test('a plain click surface still needs press feedback', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>div {width:100px;height:44px;background:white}</style><div onclick="void 0">Auftrag öffnen</div>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('press|')]);
});

test('an ARIA option still needs press feedback', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>div {width:100px;height:44px;background:white;outline:none}</style><div role="option">Auswahl</div>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('press|')]);
});

test('offscreen feedback cannot pass as a visible first-frame change', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white;border:0;outline:none} [role=dialog] {position:fixed;left:200vw;top:0;width:100px;height:100px;background:black}</style><button onpointerdown="document.getElementById('feedback').hidden=false">Öffnen</button><div id="feedback" role="dialog" hidden>Inhalt</div><script>document.addEventListener('keydown', event => {if(event.key==='Escape') document.getElementById('feedback').hidden=true})</script>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([expect.stringContaining('press|')]);
});

for (const menu of [
  { action: 'Bearbeiten', reachable: true },
  { action: 'Löschen', reachable: false },
])
  test(`a menu opened on touch release supplies only its ${menu.action} action`, async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.setContent(
      `<style>button {width:100px;height:44px;background:white} .hidden-action {opacity:0} section:hover .hidden-action {opacity:1}</style><section id="row"><button id="hidden" class="hidden-action">Bearbeiten</button><button id="trigger" aria-haspopup="menu" aria-expanded="false" onpointerdown="this.style.background='black';document.getElementById('hidden').style.opacity='0'" onclick="this.setAttribute('aria-expanded','true');document.getElementById('row').setAttribute('aria-hidden','true');document.getElementById('menu').hidden=false">Aktionen</button></section><div role="menu" id="menu" aria-labelledby="trigger" hidden><div role="menuitem">${menu.action}</div></div><script>document.addEventListener('keydown', event=>{if(event.key==='Escape'){document.getElementById('menu').hidden=true;document.getElementById('row').removeAttribute('aria-hidden');document.getElementById('trigger').setAttribute('aria-expanded','false')}})</script>`,
    );
    const breaches = await measureInteractions(page, identity);
    expect(breaches.filter((key) => key.startsWith('touch-path|'))).toHaveLength(menu.reachable ? 0 : 1);
  });

test('an asynchronously selected tab finishes restoring its original selection', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} [aria-selected=true] {background:black;color:white}</style><button role="tab" aria-selected="true" onmousedown="requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>{this.setAttribute('aria-selected','true');this.nextElementSibling.setAttribute('aria-selected','false')})))))">Tag</button><button role="tab" aria-selected="false" onmousedown="this.setAttribute('aria-selected','true');this.previousElementSibling.setAttribute('aria-selected','false')">Woche</button>`,
  );
  await measureInteractions(page, { ...identity, width: 1280 });
  await expect(page.getByRole('tab', { name: 'Tag', exact: true })).toHaveAttribute('aria-selected', 'true');
});

for (const mode of ['hover', 'eased', 'instant']) {
  test(`preparing desktop hover preserves the ${mode} press invariant`, async ({ page }) => {
    await page.setContent(
      `<style>button {width:100px;height:44px;background:white;transition:background-color 150ms} button:hover {background:gray} ${mode === 'hover' ? '' : `button:active {background:black;${mode === 'instant' ? 'transition:none' : ''}}`}</style><button>Los</button>`,
    );
    expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual(
      mode === 'instant' ? [] : [expect.stringContaining('press|')],
    );
  });
}

test('visual desktops retain a mouse hover capability across phone probes', async ({ browser }) => {
  const controlled = await browser.browserType().launch({
    args: [
      '--blink-settings=primaryPointerType=4,availablePointerTypes=4,primaryHoverType=2,availableHoverTypes=2',
    ],
  });
  try {
    const page = await controlled.newPage();
    await page.setContent(
      `<style>button {width:100px;height:44px;background:white} .hidden-action {opacity:0} @media(hover:hover) {section:hover .hidden-action {opacity:1}}</style><section><button class="hidden-action" onpointerdown="this.style.background='black';document.body.dataset.pointer=event.pointerType" onpointercancel="this.style.background=''">Bearbeiten</button><button onpointerdown="this.style.background='black';document.body.dataset.pointer=event.pointerType" onpointercancel="this.style.background=''">Bearbeiten</button></section>`,
    );
    expect(await page.evaluate(() => matchMedia('(hover:hover)').matches)).toBe(true);
    for (const width of [1280, 375, 1280]) {
      await page.setViewportSize({ width, height: 812 });
      const breaches = await measureInteractions(page, { ...identity, width });
      expect(breaches).toEqual([]);
      await expect(interactionRoot(page)).toHaveAttribute('data-pointer', width === 375 ? 'touch' : 'mouse');
      expect(await page.evaluate(() => matchMedia('(hover:hover)').matches)).toBe(true);
    }
  } finally {
    await controlled.close();
  }
});

for (const handler of ['onpointerdown', 'onmousedown']) {
  test(`captured controls are pressed before a ${handler} navigation replaces them`, async ({ page }) => {
    await page.setContent(
      `<style>a,button {display:block;width:100px;height:44px;background:white} button:active {background:black}</style><a href="#chat" ${handler}="this.style.background='black';document.getElementById('later').remove()">Chat öffnen</a><button id="later">Anhängen</button>`,
    );
    expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  });
}

test('a press that opens another view in place returns to the captured view', async ({ page }) => {
  await page.route('https://audit.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<style>a {display:block;width:100px;height:44px;background:white}</style><p id="view" role="status">Chat 1</p><a href="/chat-2" onpointerdown="this.style.background='black';history.pushState(null,'','/chat-2');view.textContent='Chat 2'">Chat 2</a><script>addEventListener('popstate',()=>{view.textContent=location.pathname==='/chat-2'?'Chat 2':'Chat 1'})</script>`,
    }),
  );
  await page.goto('https://audit.test/chat-1');
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  await expect(page).toHaveURL('https://audit.test/chat-1');
  await expect(page.getByRole('status')).toHaveText('Chat 1');
});

test('a press that opens another view returns even when the history is full', async ({ page }) => {
  await page.route('https://audit.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<style>a {display:block;width:100px;height:44px;background:white}</style><p id="view" role="status">Chat 1</p><a href="/chat-2" onpointerdown="this.style.background='black';history.pushState(null,'','/chat-2');view.textContent='Chat 2'">Chat 2</a><script>addEventListener('popstate',()=>{view.textContent=location.pathname==='/chat-2'?'Chat 2':'Chat 1'})</script>`,
    }),
  );
  await page.goto('https://audit.test/chat-1');
  // A long acceptance run reaches the browser's 50-entry history cap, where a push adds no length.
  await page.evaluate(() => {
    for (let entry = 0; entry < 60; entry += 1) history.pushState(null, '', '/chat-1');
  });
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  await expect(page).toHaveURL('https://audit.test/chat-1');
  await expect(page.getByRole('status')).toHaveText('Chat 1');
});

test('a tab press that replaces the query keeps the captured view', async ({ page }) => {
  await page.route('https://audit.test/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<style>button {width:100px;height:44px;background:white} button:active {background:black}</style><div role="tablist"><button role="tab" aria-selected="true" onclick="select(this)">Alle</button><button role="tab" aria-selected="false" onpointerdown="this.style.background='black';select(this)">Lager</button></div><script>function select(tab){for(const other of document.querySelectorAll('[role=tab]'))other.setAttribute('aria-selected',String(other===tab));history.replaceState(null,'','?tab='+tab.textContent)}</script>`,
    }),
  );
  await page.goto('https://audit.test/inventar');
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  await expect(page).toHaveURL(/^https:\/\/audit\.test\/inventar\?tab=Alle$/);
  await expect(page.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');
});

test('a banner that leaves the page before its probe is no press breach', async ({ page }) => {
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black}</style><button onpointerdown="banner.remove()">Speichern</button><div id="banner" role="status"><p>Der Bestand wurde umgelagert.</p><button aria-label="Hinweis schließen">×</button></div>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('a banner that turns inert while it dismisses itself is no press breach', async ({ page }) => {
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black}</style><button onpointerdown="banner.inert=true;banner.setAttribute('aria-hidden','true')">Speichern</button><div id="banner" role="status"><p>Der Bestand wurde umgelagert.</p><button aria-label="Hinweis schließen">×</button></div>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  await expect(page.getByRole('status')).toHaveCount(0);
});

test('a tab whose selection waits for a server read is restored once the read lands', async ({ page }) => {
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black}</style><div role="tablist"><button role="tab" aria-selected="true" onmousedown="select(this)">Alle</button><button role="tab" aria-selected="false" onmousedown="select(this)">Bewegungen</button></div><section id="panel" aria-label="Liste">Liste</section><script>function select(tab){panel.setAttribute('aria-busy','true');setTimeout(()=>{for(const other of document.querySelectorAll('[role=tab]'))other.setAttribute('aria-selected',String(other===tab));panel.removeAttribute('aria-busy')},100)}</script>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  await expect(page.getByRole('region', { name: 'Liste' })).not.toHaveAttribute('aria-busy');
  await expect(page.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');
});

test('an open phone drawer owns the available controls and its dismiss surface is pressed last', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} [data-slot=mobile-drawer-overlay] {position:fixed;inset:0;background:black;z-index:1} aside {position:fixed;left:0;top:0;width:280px;height:100%;background:white;z-index:2}</style><button onpointerdown="this.style.background='black'">Seitenaktion</button><div data-slot="mobile-drawer-overlay" onclick="void 0" onpointerdown="document.querySelector('aside').remove();this.remove()"></div><aside data-slot="mobile-drawer-content"><button onpointerdown="this.style.background='black'">Menüaktion</button></aside>`,
  );
  expect(await measureInteractions(page, identity)).toEqual([]);
});

const COUNTED_PRESS = 'onpointerdown="this.dataset.presses=Number(this.dataset.presses ?? 0)+1"';

test('the app shell is pressed once per role, width, scheme and state, the page on every capture', async ({
  page,
}) => {
  const first = { role: 'shell-once', id: 'first', width: 1280, scheme: 'light' };
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black}</style><nav data-app-shell><button aria-current="page" ${COUNTED_PRESS}>Aufträge</button></nav><button id="page" ${COUNTED_PRESS}>Speichern</button>`,
  );
  const shell = page.getByRole('button', { name: 'Aufträge' });
  const own = page.getByRole('button', { name: 'Speichern' });
  expect(await measureInteractions(page, first)).toEqual([]);
  expect(await measureInteractions(page, { ...first, id: 'second' })).toEqual([]);
  await expect(shell).toHaveAttribute('data-presses', '1');
  await expect(own).toHaveAttribute('data-presses', '2');
  await shell.evaluate((element) => element.removeAttribute('aria-current'));
  expect(await measureInteractions(page, { ...first, id: 'third' })).toEqual([]);
  await expect(shell).toHaveAttribute('data-presses', '2');
  expect(await measureInteractions(page, { ...first, id: 'fourth', scheme: 'dark' })).toEqual([]);
  await expect(shell).toHaveAttribute('data-presses', '3');
});

test('a route presses a page control once per role, width, scheme, position, name, state and classes', async ({
  page,
}) => {
  const first = { role: 'page-once', id: 'first', width: 1280, scheme: 'light', route: '/auftraege' };
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} button:active {background:black} .plain:active {background:white}</style><main><button ${COUNTED_PRESS}>Speichern</button><button class="plain">Löschen</button></main><div data-slot="popover-content" data-state="open"><button ${COUNTED_PRESS}>Übernehmen</button></div>`,
  );
  const own = page.getByRole('button', { name: 'Speichern' });
  const layer = page.getByRole('button', { name: 'Übernehmen' });
  // The route's first capture reports a press without feedback; its tab captures share that press.
  expect(await measureInteractions(page, first)).toEqual([
    expect.stringMatching(/^press\|page-once\|first\|/),
  ]);
  expect(await measureInteractions(page, { ...first, id: 'tab' })).toEqual([]);
  await expect(own).toHaveAttribute('data-presses', '1');
  await expect(layer).toHaveAttribute('data-presses', '2');
  await own.evaluate((element) => element.classList.add('selected'));
  expect(await measureInteractions(page, { ...first, id: 'selected' })).toEqual([]);
  await expect(own).toHaveAttribute('data-presses', '2');
  expect(await measureInteractions(page, { ...first, id: 'other-route', route: '/kunden' })).toEqual([
    expect.stringMatching(/^press\|page-once\|other-route\|/),
  ]);
  await expect(own).toHaveAttribute('data-presses', '3');
  for (const id of ['dialog', 'dialog-again'])
    expect(await measureInteractions(page, { ...first, id }, page.getByRole('main'))).toEqual([
      expect.stringMatching(/^press\|page-once\|dialog/),
    ]);
  await expect(own).toHaveAttribute('data-presses', '5');
});

test('a phone capture that needs touch paths presses its route controls every time', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white} .hidden-action {opacity:0} section:hover .hidden-action {opacity:1}</style><main id="panel"><section><button class="hidden-action">Bearbeiten</button><button id="trigger" onpointerdown="document.getElementById('panel').setAttribute('aria-hidden','true'); document.getElementById('menu').hidden=false; this.style.background='black'">Aktionen</button></section></main><div role="menu" id="menu" aria-labelledby="trigger" hidden><div role="menuitem">Bearbeiten</div></div><script>document.addEventListener('keydown', (event) => {if(event.key === 'Escape') {document.getElementById('menu').hidden=true; document.getElementById('panel').removeAttribute('aria-hidden');}})</script>`,
  );
  // The menu the trigger's press opens is the hidden action's only touch path, on every capture.
  for (const id of ['first', 'tab'])
    expect(
      await measureInteractions(page, { ...identity, role: 'touch-once', id, route: '/aufgaben' }),
    ).toEqual([]);
});

test('a shell breach names the app shell, not the capture that pressed it first', async ({ page }) => {
  await page.setContent(
    `<style>button {width:100px;height:44px;background:white}</style><nav data-app-shell><button>Aufträge</button></nav>`,
  );
  expect(
    await measureInteractions(page, { role: 'shell-key', id: 'first', width: 1280, scheme: 'light' }),
  ).toEqual([expect.stringMatching(/^press\|shell-key\|app-shell\|1280\|light\|/)]);
});

test('an exposed control edge remains a real press target when its center is covered', async ({ page }) => {
  await page.setContent(
    `<style>section{position:relative;width:100px;height:44px}button{width:100px;height:44px;background:white}span{position:absolute;left:40px;top:0;width:20px;height:44px;background:white}</style><section><button onpointerdown="this.style.background='black'">Aktualisieren</button><span></span></section>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
});

test('a row cannot borrow its nested action feedback at its center', async ({ page }) => {
  await page.setContent(
    `<style>section{position:relative;width:200px;height:60px;background:white}button{position:absolute;left:60px;top:8px;width:80px;height:44px;background:white}</style><section onclick="void 0"><span>Auftrag</span><button onpointerdown="this.style.background='black'">Menü</button></section>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([
    'press|employee|contract|1280|light|:scope > section:nth-of-type(1)',
  ]);
});

test('a hover-revealed nested action leaves the row pressable on its exposed edge', async ({ page }) => {
  await page.setContent(
    `<style>section{position:relative;width:200px;height:60px;background:white}section:active{background:gold}button{position:absolute;left:60px;top:8px;width:80px;height:44px;background:white;visibility:hidden}section:hover button{visibility:visible}button:active{background:black}</style><section onclick="void 0" onpointerdown="if(event.target===this)document.body.dataset.rowPress='owned'"><span>Auftrag</span><button>Menü</button></section>`,
  );
  expect(await measureInteractions(page, { ...identity, width: 1280 })).toEqual([]);
  await expect(interactionRoot(page)).toHaveAttribute('data-row-press', 'owned');
});
