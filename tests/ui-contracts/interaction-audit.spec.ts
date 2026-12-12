import { expect, test } from '@playwright/test';
import { measureInteractions } from '../audit/support/interaction-audit';

const identity = { role: 'employee', id: 'contract', width: 375, scheme: 'light' };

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

test('a tab selected on pointer-down is restored before measuring the next control', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; } [aria-selected=true] { background: black; color: white; }</style><button role="tab" aria-selected="true" onclick="this.setAttribute('aria-selected','true'); this.nextElementSibling.setAttribute('aria-selected','false')">Tag</button><button role="tab" aria-selected="false" onpointerdown="this.setAttribute('aria-selected','true'); this.previousElementSibling.setAttribute('aria-selected','false')">Woche</button>`,
  );
  await measureInteractions(page, identity);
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

test('a menu opened by the probe closes while the captured page keeps loading', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(
    `<style>button { width: 100px; height: 44px; }</style><div data-slot="skeleton">Wird geladen</div><button onpointerdown="document.getElementById('menu').hidden=false; this.style.background='black'">Aktionen</button><div id="menu" role="menu" hidden>Aktionen</div><script>document.addEventListener('keydown', (event) => { if (event.key === 'Escape') document.getElementById('menu').hidden = true; });</script>`,
  );
  await measureInteractions(page, identity);
  await expect(page.getByRole('menu')).toBeHidden();
});
