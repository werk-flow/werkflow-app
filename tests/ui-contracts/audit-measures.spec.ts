import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { labObservationSchema } from '@/lib/testing/lab-record';
import { getLabStep } from '@/lib/testing/lab-steps';
import { browserRunPaths } from '@/lib/testing/runs/run-paths';
import { expectNoAxeViolations } from '../audit/support/axe';
import { expectKeyboardPath } from '../audit/support/keyboard-path';
import { expectDialogFits, expectNoSidewaysOverflow } from '../audit/support/layout-measure';
import { expectPrimaryActions, primaryView } from '../audit/support/primary-actions';
import {
  SHELL as APP_SHELL,
  expectEntryLook,
  expectShellFit,
  navigationEntries,
  withCurrentEntryAtRest,
} from '../audit/support/shell-regions';
import { trackLabNetwork, type LabNetwork } from '../audit/support/lab-network';
import { installLabProbe } from '../audit/support/lab-probe';
import { recordLabStep } from '../audit/support/lab-recorder';
import type { RunManifest } from '../golden/support/run-state';
import { startLiveChannelServer, type LiveChannel } from './live-channel-server';
import { loadContractBundle } from './open-fixture';

// Planted-defect proofs of the rendered audit's measures (werkflow-design,
// "Checklist"): each measure fails on a page that breaks its rule and passes
// on the same page repaired. The pages are plain markup, so a proof does not
// depend on a product screen staying broken.

const SHELL = (body: string) => `<!doctype html><html lang="de"><head><title>Probe</title>
<style>:root{--primary:rgb(200,80,20);--primary-hover:rgb(190,70,10);--primary-active:rgb(180,60,0)}
.bg-primary,[class~="!bg-primary"],[class~="bg-primary!"]{background:var(--primary)}
body{margin:0;font:16px sans-serif} *{box-sizing:border-box}
[role=dialog],[role=alertdialog]{position:fixed;left:20px;top:20px;width:300px;background:#fff;color:#111}</style></head>
<body><main><h1>Probe</h1><div data-page-body style="width:360px;overflow:hidden">${body}</div></main></body></html>`;

async function show(page: Page, body: string): Promise<void> {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.setContent(SHELL(body));
}

test('the dialog measure fails on a wide, a too tall and a clipped dialog, and passes a fitting one', async ({
  page,
}) => {
  const dialog = page.getByRole('dialog');
  await show(page, '<div role="dialog" aria-label="Probe"><div style="width:600px">Zu breit</div></div>');
  await expect(expectDialogFits(dialog, 'wide')).rejects.toThrow(/scrolls sideways|leaves the dialog/);
  await show(page, '<div role="dialog" aria-label="Probe" style="height:1200px">Zu hoch</div>');
  await expect(expectDialogFits(dialog, 'tall')).rejects.toThrow(/lies inside the 375x812 viewport/);
  await show(
    page,
    '<div role="dialog" aria-label="Probe" style="height:200px;overflow:hidden"><p style="margin-top:400px">Abgeschnitten</p></div>',
  );
  await expect(expectDialogFits(dialog, 'clipped')).rejects.toThrow(/without a vertical scroll region/);
  await show(
    page,
    '<div role="dialog" aria-label="Probe" style="height:200px;display:flex;flex-direction:column"><div data-slot="dialog-body" style="flex:1;overflow-y:auto"><p style="margin-top:400px">Erreichbar</p></div><div data-slot="dialog-footer"><button>Speichern</button></div></div>',
  );
  await expectDialogFits(dialog, 'fitting');
});

test('the dialog measure fails a confirmation whose footer scrolls away and passes one with a scroll body', async ({
  page,
}) => {
  const dialog = page.getByRole('alertdialog');
  await show(
    page,
    '<div role="alertdialog" aria-label="Probe" style="max-height:700px;overflow-y:auto"><p style="margin-top:1200px">Lang</p><div data-slot="alert-dialog-footer"><button>Abbrechen</button></div></div>',
  );
  await expect(expectDialogFits(dialog, 'scrolling footer')).rejects.toThrow(/footer action is out of reach/);
  await show(
    page,
    '<div role="alertdialog" aria-label="Probe" style="max-height:700px;display:flex;flex-direction:column"><div data-slot="alert-dialog-body" style="min-height:0;flex:1;overflow-y:auto"><p style="margin-top:1200px">Lang</p></div><div data-slot="alert-dialog-footer"><button>Abbrechen</button></div></div>',
  );
  await expectDialogFits(dialog, 'scroll body');
});

/** The app shell's frame around a page, with one place each for a planted defect. */
function shellAround({ page = '', column = '', rail = '', current = 'aria-current="page"' }) {
  const link = (href: string, state = '') =>
    `<a href="${href}" ${state} style="display:block;${state ? 'background:gold' : ''}"><i>o</i><span>${href}</span></a>`;
  return `<!doctype html><html lang="de"><body style="margin:0;height:900px;overflow:hidden">
<aside data-app-shell data-shell-region="rail" style="position:absolute;left:0;top:0;width:248px;height:900px;${rail}">
<nav>${link('/kunden', current)}${link('/aufgaben')}</nav></aside>
<div style="position:absolute;left:248px;right:0;top:0;height:900px;overflow:clip">
<div data-app-shell style="display:none"></div>
<main style="height:100%;overflow:hidden"><div style="height:100%;box-sizing:border-box;padding-bottom:73px;${column}">
<h1 style="margin:0">Kunden</h1>${page}</div></main></div>
<nav data-app-shell data-shell-region="tabs" style="display:none"></nav>
<div data-app-shell data-clock-fab style="position:fixed;left:248px;right:0;bottom:0;height:73px">Uhr</div>
</body></html>`;
}

test('the shell measure fails on each fault between the shell and the page, and passes a page that fits', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const fits = async (frame: Parameters<typeof shellAround>[0], current: string | null = '/kunden') => {
    await page.setContent(shellAround(frame));
    await expectShellFit(page, 'Probe', { desktop: true, current });
  };
  await fits({});
  // A gap, a page column that runs under the dock, and a missing piece.
  await expect(fits({ rail: 'width:240px' })).rejects.toThrow(/left edge is at 248, not 240/);
  await expect(fits({ column: 'padding-bottom:0' })).rejects.toThrow(
    /page column’s bottom is at 900, not 827/,
  );
  await expect(fits({ rail: 'display:none' })).rejects.toThrow(/the rail does not show/);
  // A page over the shell, seen by the pointer or not, and a word under the dock.
  const cover = 'position:fixed;left:0;top:300px;width:400px;height:40px';
  await expect(fits({ page: `<p style="${cover}">Quer</p>` })).rejects.toThrow(
    /the rail is covered by „Quer“/,
  );
  await expect(fits({ page: `<p style="${cover};pointer-events:none">Quer</p>` })).rejects.toThrow(
    /„Quer“ of the page lies under or over the rail/,
  );
  await expect(
    fits({ page: '<p style="position:absolute;top:840px;margin:0">Verdeckt</p>' }),
  ).rejects.toThrow(/„Verdeckt“ of the page lies under or over the clock dock/);
  // The wrong entry, none, and a current entry that looks like the others.
  await expect(fits({}, '/aufgaben')).rejects.toThrow(/marks the area the page belongs to/);
  await expect(fits({ current: '' })).rejects.toThrow(/marks the area the page belongs to/);
  await page.setContent(shellAround({}));
  await page.getByRole('link', { name: '/kunden' }).evaluate((link) => link.removeAttribute('style'));
  await page.addStyleTag({ content: 'a{display:block}' });
  await expect(expectShellFit(page, 'Probe', { desktop: true, current: '/kunden' })).rejects.toThrow(
    /the current entry looks unlike the others/,
  );
});

/** The phone's shell around a page: the tab bar, the clock dock above it, and the search in the corner. */
function phoneShellAround({ current = '/kunden', first = '/kunden' }) {
  const tab = (href: string) =>
    `<a href="${href}" ${href === current ? 'aria-current="page"' : ''}><i></i><span>${href}</span></a>`;
  return `<!doctype html><html lang="de"><head><style>body{margin:0;height:812px;overflow:hidden}
a{display:flex;flex-direction:column;align-items:center;gap:4px;font-size:11px;box-sizing:border-box;width:75px;height:72px;padding-top:8px}
i{display:block;width:22px;height:22px} a[aria-current]{color:gold}</style></head><body>
<aside data-app-shell data-shell-region="rail" style="display:none"></aside>
<div style="position:absolute;left:0;right:0;top:0;height:740px;overflow:clip">
<div data-app-shell style="position:absolute;right:0;top:0;width:92px;height:52px">Suchen</div>
<main style="height:100%;overflow:hidden"><div style="height:100%;box-sizing:border-box;padding-bottom:44px">
<h1 style="margin:0">Kunden</h1></div></main></div>
<nav data-app-shell data-shell-region="tabs" style="position:absolute;left:0;right:0;top:740px;height:72px;display:flex">
${tab(first)}${tab('/aufgaben')}</nav>
<div data-app-shell data-clock-fab style="position:fixed;left:0;right:0;top:696px;height:44px">Uhr</div>
</body></html>`;
}

test('the current entry fails when it is drawn otherwise than accepted, whatever its label', async ({
  page,
}) => {
  const style = 'a{height:30px;padding:0 8px;box-sizing:border-box} i{display:inline-block;width:18px}';
  for (const { viewport, accepted, other } of [
    {
      viewport: { width: 1440, height: 900 },
      accepted: `<style>${style}</style>${shellAround({})}`,
      other: `<style>${style}</style>${shellAround({}).replaceAll('/kunden', '/kunden-lang')}`,
    },
    {
      viewport: { width: 375, height: 812 },
      accepted: phoneShellAround({}),
      other: phoneShellAround({ current: '/aufgaben' }),
    },
  ]) {
    await page.setViewportSize(viewport);
    await page.setContent(accepted);
    const entries = await page.evaluate(navigationEntries, APP_SHELL);
    const looks = entries.filter(({ current }) => current).map(({ look }) => look);
    expect(looks).toHaveLength(1);
    // A longer label is no other look.
    await page.setContent(other);
    await expectEntryLook(page, looks, 'Probe');
    for (const fault of [
      'a[aria-current]{opacity:0}',
      'a[aria-current]{visibility:hidden}',
      'a[aria-current]{padding:12px 16px 0 !important}',
      'a[aria-current]{border-radius:3px}',
      'a[aria-current] i{opacity:0}',
      'a[aria-current] i{display:none}',
      'a[aria-current] i{width:12px}',
      'a[aria-current] span{color:transparent}',
    ]) {
      await page.setContent(accepted);
      await page.addStyleTag({ content: fault });
      await expect(expectEntryLook(page, looks, 'Probe'), fault).rejects.toThrow(/looks as accepted/);
    }
  }
});

test('a current entry that leaves the place it has at rest fails before the shell is compared at rest', async ({
  page,
}) => {
  for (const { viewport, shell } of [
    { viewport: { width: 1440, height: 900 }, shell: shellAround({}) },
    { viewport: { width: 375, height: 812 }, shell: phoneShellAround({}) },
  ]) {
    await page.setViewportSize(viewport);
    let compared = 0;
    const atRest = async (style: string) => {
      await page.setContent(shell);
      await page.addStyleTag({ content: `a{transition:transform 60s} ${style}` });
      await withCurrentEntryAtRest(page, async () => {
        compared += 1;
        await expect(page.getByRole('navigation').locator('a[aria-current]')).toHaveCount(0);
      });
    };
    await atRest('a[aria-current]{color:gold}');
    expect(compared).toBe(1);
    for (const [fault, side] of [
      ['transform:translateX(8px)', 'left'],
      ['transform:translateY(-4px)', 'top'],
      ['width:60px !important', 'width'],
      ['height:40px !important', 'height'],
    ] as const) {
      await expect(atRest(`a[aria-current]{${fault}}`), fault).rejects.toThrow(
        new RegExp(`the current entry’s ${side} is`),
      );
      // The page is as it was: the entry carries its mark again.
      await expect(page.getByRole('navigation').locator('a[aria-current]')).toHaveCount(1);
    }
    expect(compared).toBe(1);
  }
});

test('a phone entry that leads elsewhere and loses its mark fails', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const fits = async (frame: Parameters<typeof phoneShellAround>[0]) => {
    await page.setContent(phoneShellAround(frame));
    await expectShellFit(page, 'Probe', { desktop: false, current: '/kunden' });
  };
  await fits({});
  await expect(fits({ first: '/falsch' })).rejects.toThrow(/marks the area the page belongs to/);
});

test('the page measure fails on an unnamed sideways scroller and passes a named region', async ({ page }) => {
  await show(page, '<div style="overflow-x:auto"><div style="width:900px">Breite Tabelle</div></div>');
  // An unnamed scroller no longer excuses what it hides, so its content counts as past the edge too.
  await expect(expectNoSidewaysOverflow(page, 'unnamed')).rejects.toThrow(
    /past the right edge|without a scroll-region name/,
  );
  await show(
    page,
    '<div data-scroll-region="tab-strip" style="overflow-x:auto"><div style="width:900px">Reiter</div></div>',
  );
  await expectNoSidewaysOverflow(page, 'named');
  // A table may scroll only from the tablet breakpoint; on a phone it is a card list.
  await show(
    page,
    '<div data-scroll-region="table" style="overflow-x:auto"><div style="width:900px">Tabelle</div></div>',
  );
  await expect(expectNoSidewaysOverflow(page, 'table on a phone')).rejects.toThrow(
    /does not allow at this width/,
  );
});

test('the page measure fails on a marker that its line cuts or that has another size', async ({ page }) => {
  const line = (height: number, size: number) =>
    `<div style="overflow:hidden;height:${height}px"><span style="display:flex"><span data-slot="marker-disc" style="flex:none;width:${size}px;height:${size}px;margin:-1px 0"></span>Konflikt</span></div>`;
  // A page body scrolls down only, so it still cuts a marker at its side.
  const pageBody = (margin: string) =>
    `<div style="overflow-x:hidden;overflow-y:auto;height:40px"><div style="height:200px"></div><span data-slot="marker-disc" style="display:block;width:22px;height:22px;margin:${margin}"></span></div>`;
  for (const body of [
    line(20, 22),
    `<div style="padding:4px">${line(30, 20)}</div>`,
    pageBody('0 0 0 -1px'),
  ]) {
    await show(page, body);
    await expect(expectNoSidewaysOverflow(page, 'cut')).rejects.toThrow(/a marker is cut or not 22 px/);
  }
  await show(page, pageBody('0'));
  await expectNoSidewaysOverflow(page, 'further down');
  await show(
    page,
    `<div style="padding:4px;overflow:hidden">${line(22, 22).replace('overflow:hidden', '')}</div>`,
  );
  await expectNoSidewaysOverflow(page, 'whole');
});

test('the axe pass fails on an unnamed button and passes a named one', async ({ page }) => {
  await show(page, '<button></button>');
  await expect(expectNoAxeViolations(page, 'unnamed')).rejects.toThrow(/button-name/);
  await show(page, '<button>Speichern</button>');
  await expectNoAxeViolations(page, 'named');
});

test('the axe pass waits for a title that is replaced while the page loads, and fails on a page without one', async ({
  page,
}) => {
  await show(
    page,
    '<script>document.title = ""; setTimeout(() => (document.title = "Probe"), 1000);</script>',
  );
  await expectNoAxeViolations(page, 'replaced title');
  await show(page, '<script>document.title = "";</script>');
  await expect(expectNoAxeViolations(page, 'no title')).rejects.toThrow(/the page has a title/);
});

test('the keyboard path fails when focus stays outside the dialog or Tab leaves it', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await show(
    page,
    '<button>Öffnen</button><div role="dialog" aria-label="Probe"><input aria-label="Name"><button>Speichern</button></div>',
  );
  await page.getByRole('button', { name: 'Öffnen' }).focus();
  await expect(expectKeyboardPath(page, dialog, 'outside', { soft: false })).rejects.toThrow(
    /focus starts on the first control, the declared start control or the dialog/,
  );
  await page.getByRole('textbox', { name: 'Name' }).focus();
  // Without a focus trap the third Tab leaves the plain dialog: the path fails there too.
  await expect(expectKeyboardPath(page, dialog, 'untrapped', { soft: false })).rejects.toThrow(
    /moved focus out of the dialog/,
  );
});

// A dialog that traps Tab as the registry's does, with a third control after the declared start.
const TRAPPED_DIALOG = (start: string) => `<div role="dialog" aria-label="Probe"${start}>
  <input id="nummer" aria-label="Nummer"><input id="titel" aria-label="Titel"><input id="ort" aria-label="Ort">
</div>
<script>
  (() => {
    const dialog = document.querySelector('[role=dialog]');
    dialog.addEventListener('keydown', (event) => {
      const controls = [...dialog.querySelectorAll('input')];
      if (event.key === 'Tab' && document.activeElement === controls.at(-1)) {
        event.preventDefault();
        controls[0].focus();
      }
    });
  })();
</script>`;

test('the keyboard path accepts a declared start control, and only that one', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await show(page, TRAPPED_DIALOG(' data-dialog-start="titel"'));
  await page.getByRole('textbox', { name: 'Titel' }).focus();
  await expectKeyboardPath(page, dialog, 'declared start', { soft: false });

  // Without the declaration a later control is a focus that landed by accident.
  await show(page, TRAPPED_DIALOG(''));
  await page.getByRole('textbox', { name: 'Titel' }).focus();
  await expect(expectKeyboardPath(page, dialog, 'undeclared', { soft: false })).rejects.toThrow(
    /not on input#titel/,
  );

  // The declaration names one control; focus on another still fails.
  await show(page, TRAPPED_DIALOG(' data-dialog-start="titel"'));
  await page.getByRole('textbox', { name: 'Ort' }).focus();
  await expect(expectKeyboardPath(page, dialog, 'other control', { soft: false })).rejects.toThrow(
    /not on input#ort/,
  );

  // Focus that falls back to the first control means the declared start no longer works.
  await show(page, TRAPPED_DIALOG(' data-dialog-start="titel"'));
  await page.getByRole('textbox', { name: 'Nummer' }).focus();
  await expect(expectKeyboardPath(page, dialog, 'fallback to first', { soft: false })).rejects.toThrow(
    /not on input#nummer/,
  );
});

test('the lab network read keeps the rows of a read that replaced an aborted one', async ({ page }) => {
  const origin = 'http://lab.test';
  const board = JSON.stringify({ rows: Array.from({ length: 90 }, (_, index) => ({ index })) });
  let supersededArrived: () => void = () => undefined;
  const supersededStarted = new Promise<void>((resolve) => (supersededArrived = resolve));
  await page.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (!url.pathname.startsWith('/api/'))
      return route.fulfill({ contentType: 'text/html', body: SHELL('') });
    // The superseded read never answers; the page aborts it.
    if (url.searchParams.has('superseded')) return supersededArrived();
    return route.fulfill({ contentType: 'application/json', body: board });
  });
  await page.goto(`${origin}/`);
  const network = await trackLabNetwork(await page.context().newCDPSession(page), origin);
  network.reset();

  const superseded = await page.evaluateHandle(() => {
    const controller = new AbortController();
    void fetch('/api/calendar-board?superseded', { signal: controller.signal }).catch(() => undefined);
    return controller;
  });
  await supersededStarted;
  await superseded.evaluate((controller) => controller.abort());
  await page.evaluate(async () => {
    await (await fetch('/api/calendar-board?current')).json();
  });
  await expect.poll(() => network.inFlight()).toEqual([]);
  await expect.poll(() => network.quietForMs()).toBeGreaterThan(100);

  const payload = network.read().payloads.find((entry) => entry.shape === 'api:/api/calendar-board');
  expect(payload).toMatchObject({ requests: 2, rows: 90 });
});

/** Reads one page answer that names a script file, stops it when asked to, and returns its recorded sizes. */
async function recordPageAnswer(page: Page, input: { stop: boolean; body: 'kept' | 'lost' }) {
  const names = '3:"static/chunks/1m-bnw7kja-7t.js"\n4:I[7,["$3"],"default"]\n';
  const sent = `${names}1:"Stand"\n`;
  const server = createServer((request, response) => {
    if (request.url === '/') return response.setHeader('content-type', 'text/html').end(SHELL(''));
    response.setHeader('content-type', 'text/x-component').write(sent);
    // A stopped answer never ends by itself.
    if (!input.stop) response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The contract server has no port.');
  const origin = `http://127.0.0.1:${address.port}`;
  try {
    await page.goto(origin);
    const cdp = await page.context().newCDPSession(page);
    const send = cdp.send.bind(cdp);
    if (input.body === 'lost')
      cdp.send = async (method, params) => {
        if (method === 'Network.streamResourceContent' || method === 'Network.getResponseBody')
          throw new Error('No data found for resource with given identifier');
        return send(method, params);
      };
    const network = await trackLabNetwork(cdp, origin);
    await page.evaluate(async (stop) => {
      const response = await fetch('/kalender', { headers: { rsc: '1' } });
      if (!stop) return void (await response.text());
      const reader = response.body?.getReader();
      await reader?.read();
      await reader?.cancel();
    }, input.stop);
    await expect.poll(() => network.inFlight()).toEqual([]);
    await expect.poll(() => network.quietForMs()).toBeGreaterThan(0);
    const [payload] = network.read().payloads;
    return { sent: sent.length, names: names.length - '4:I[7,[],"default"]\n'.length, payload };
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

for (const stop of [false, true])
  test(`the lab network read counts the script names of a page answer ${stop ? 'the app stopped reading' : 'read to its end'} on their own`, async ({
    page,
  }) => {
    const { sent, names, payload } = await recordPageAnswer(page, { stop, body: 'kept' });
    expect(payload).toMatchObject({
      shape: 'route:/kalender',
      decodedBytes: sent - names,
      scriptNameBytes: names,
    });
  });

test('the lab network read judges the full size of a page answer whose body is lost', async ({ page }) => {
  const { sent, payload } = await recordPageAnswer(page, { stop: true, body: 'lost' });
  expect(payload).toMatchObject({ shape: 'route:/kalender', decodedBytes: sent, scriptNameBytes: 0 });
});

/** A run directory the recorder can write to: a manifest and the workload file its digest reads. */
function plantLabRun(): { directory: string; remove: () => void } {
  const archive = dirname(browserRunPaths(resolve(__dirname, '../..'), 'probe').directory);
  mkdirSync(archive, { recursive: true });
  const directory = mkdtempSync(join(archive, 'lab-contract-'));
  const manifest: RunManifest = {
    version: 1,
    runKey: basename(directory),
    sourceRunKey: null,
    lane: 'direct',
    suite: 'audit',
    grep: null,
    command: 'lab step contract',
    status: 'passed',
    startedAt: '2026-12-25T00:00:00.000Z',
    completedAt: null,
    gitHead: '',
    sourceFingerprint: '',
    buildId: null,
    baseUrl: '',
    projectRef: '',
    r2Bucket: '',
    total: 0,
    passed: 0,
    failed: 0,
    skipped: 0,
    failures: [],
    world: null,
    retainedAt: null,
    cleanedAt: null,
    classification: null,
    classifiedAt: null,
    rootCause: null,
    prevention: null,
    rerunOverrideReason: null,
  };
  writeFileSync(join(directory, 'manifest.json'), JSON.stringify(manifest));
  writeFileSync(join(directory, 'performance-workload.json'), '{}');
  const outerRunKey = process.env.WERKFLOW_RUN_KEY;
  process.env.WERKFLOW_RUN_KEY = manifest.runKey;
  return {
    directory,
    remove: () => {
      if (outerRunKey === undefined) delete process.env.WERKFLOW_RUN_KEY;
      else process.env.WERKFLOW_RUN_KEY = outerRunKey;
      rmSync(directory, { recursive: true, force: true });
    },
  };
}

const gatewayReads = (lines: readonly string[]) => lines.filter((line) => line.startsWith('GET '));

type ContractLab = { gateway: string[]; cdp: CDPSession; network: LabNetwork };

/** Opens `html` with the lab probe. One route read of the page costs one gateway request. */
async function openLabPage(page: Page, html: string): Promise<string[]> {
  const gateway: string[] = [];
  await page.route('http://localhost/**', (route) => {
    if (route.request().headers()['rsc'] !== '1')
      return route.fulfill({ contentType: 'text/html', body: html });
    gateway.push('GET /rest/v1/clients');
    return route.fulfill({ contentType: 'text/x-component', body: 'Stand' });
  });
  await installLabProbe(page);
  await page.goto('http://localhost/ui-contracts');
  return gateway;
}

async function trackContractLab(page: Page, gateway: string[]): Promise<ContractLab> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  return { gateway, cdp, network: await trackLabNetwork(cdp, 'http://localhost') };
}

/** A page without the app, whose shell says that its live channel is settled. It opens seconds sooner. */
async function openStaticLab(page: Page): Promise<ContractLab> {
  const gateway = await openLabPage(
    page,
    '<html lang="de" data-realtime-state="subscribed" data-realtime-postgres-state="ready"><body><p aria-label="Serverstand">Stand</p></body></html>',
  );
  return trackContractLab(page, gateway);
}

/** A page with the app's real live refresh. */
async function openContractLab(page: Page): Promise<ContractLab> {
  const gateway = await openLabPage(page, '<html lang="de"><body><div id="root"></div></body></html>');
  await page.evaluate(() => {
    window.uiContractFixture = 'route-refresh';
    const read = window.fetch.bind(window);
    let refreshes = 0;
    window.addEventListener('ui-contract:route-refresh', () => {
      const index = refreshes;
      refreshes += 1;
      // The router sends its request after the refresh is counted.
      setTimeout(() => {
        void read('/kalender', { headers: { rsc: '1' } })
          .then((response) => response.text())
          .then(() => window.routeRefreshContract.complete(index, 'vorher'));
      }, 100);
    });
  });
  await loadContractBundle(page);
  await expect(page.getByLabel('Serverstand')).toHaveText('vorher');
  await page.evaluate(() => {
    window.calendarContract.status('SUBSCRIBED');
    window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' });
  });
  return trackContractLab(page, gateway);
}

/** Records one step with the real recorder; `mark` stands for the gateway's log. */
async function recordContractStep(
  page: Page,
  { gateway, cdp, network }: ContractLab,
  stepId: string,
  options: { trigger: () => Promise<void>; mark?: (label: string) => Promise<number> },
): Promise<{ counts: Record<string, number>; diagnosis: string }> {
  const step = getLabStep(stepId);
  const run = plantLabRun();
  try {
    await recordLabStep(
      {
        page,
        gotoForMeasurement: page.goto.bind(page),
        role: step.role,
        viewport: step.viewport,
        cpuThrottle: step.cpuThrottle,
        network,
        cdp,
        backend: {
          mark: options.mark ?? (async (label) => gateway.push(label) - 1),
          requestsBetween: (from, to) => ({
            own: gatewayReads(gateway.slice(from + 1, to)),
            foreign: 0,
          }),
          linesBetween: (from, to) => gateway.slice(from, to + 1),
          stop: () => undefined,
        },
        dispose: async () => undefined,
      },
      step.id,
      { usable: page.getByLabel('Serverstand'), trigger: options.trigger },
    );
    const { counts } = labObservationSchema.parse(
      JSON.parse(readFileSync(join(run.directory, 'lab-counts.ndjson'), 'utf8')),
    );
    const { requests, routeRenders, echoRenders, backendRequests } = counts;
    return {
      counts: { requests, routeRenders, echoRenders, backendRequests },
      diagnosis: readFileSync(join(run.directory, 'lab-diagnosis.ndjson'), 'utf8'),
    };
  } finally {
    run.remove();
  }
}

type RefreshAt = 'start mark' | 'slow start mark' | 'end engine counts' | 'slow end mark';

/**
 * Records a lab step that does nothing and returns its counts. At the named point of the recorder the
 * live channel is confirmed a second time, so the page reads its route again. A slow mark returns once
 * that read is over.
 */
async function recordIdleStep(page: Page, refreshAt: RefreshAt): Promise<Record<string, number>> {
  const { gateway, cdp, network } = await openContractLab(page);
  let reached = false;
  const reach = async (point: RefreshAt): Promise<void> => {
    if (reached || point !== refreshAt) return;
    reached = true;
    const activityBefore = network.activity();
    // Returns once the refresh is counted, before its request leaves.
    await page.evaluate(() => {
      const counted = new Promise<void>((done) =>
        window.addEventListener('ui-contract:route-refresh', () => done(), { once: true }),
      );
      window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' });
      return counted;
    });
    if (!point.startsWith('slow')) return;
    await expect.poll(() => gatewayReads(gateway).length).toBe(2);
    // The browser may report the request after the gateway has answered it.
    await expect.poll(() => network.activity()).toBeGreaterThan(activityBefore);
    await expect.poll(() => network.inFlight()).toEqual([]);
  };
  let started = false;
  const send = cdp.send.bind(cdp);
  cdp.send = async (method, params) => {
    if (started && method === 'Performance.getMetrics') await reach('end engine counts');
    return send(method, params);
  };
  const { counts } = await recordContractStep(
    page,
    // Always quiet long enough: no test waits that time out, and a slow mark outlasts it.
    { gateway, cdp, network: { ...network, quietForMs: () => Number.POSITIVE_INFINITY } },
    'lab.office.entry-open',
    {
      trigger: async () => {
        started = true;
      },
      mark: async (label) => {
        // The window is as wide as a slow mark can make it: first at the start, last at the end.
        if (!label.includes('-start-')) {
          await reach('slow end mark');
          return gateway.push(label) - 1;
        }
        const line = gateway.push(label) - 1;
        await reach('start mark');
        await reach('slow start mark');
        return line;
      },
    },
  );
  expect(reached, `the recorder reached its ${refreshAt}`).toBe(true);
  return counts;
}

/**
 * Records a step that saves, on a page with a live channel. A seeded row's change arrives late, in the
 * step but committed before it; `ownChange` then sends the step's own. The page reads its route some
 * time after that, as it does when a running save held the change.
 */
async function recordSavingStep(
  page: Page,
  lab: ContractLab,
  ownChange: (channel: LiveChannel) => void,
): Promise<{ counts: Record<string, number>; diagnosis: string }> {
  const channel = await startLiveChannelServer();
  try {
    // The page is served by a route, so Chromium asks before it reaches a server on this machine.
    await page.context().grantPermissions(['local-network-access'], { origin: 'http://localhost' });
    await page.evaluate(
      (url) =>
        new Promise<void>((joined, refused) => {
          const socket = new WebSocket(url);
          socket.addEventListener('error', () => refused(new Error('The live channel did not open.')));
          socket.addEventListener('open', () => {
            socket.send(JSON.stringify({ event: 'phx_join', payload: { access_token: 'geheimes-token' } }));
            joined();
          });
          socket.addEventListener('message', ({ data }) => {
            if (!String(data).includes('"UPDATE"')) return;
            setTimeout(
              () => window.calendarContract.system({ extension: 'postgres_changes', status: 'ok' }),
              300,
            );
          });
        }),
      channel.url,
    );
    const { channel: said, quietForMs } = lab.network;
    return await recordContractStep(
      page,
      {
        ...lab,
        // Quiet long enough until the own change arrives, so only the wait for it keeps the step open.
        network: {
          ...lab.network,
          quietForMs: () =>
            said().some((message) => message.includes(' UPDATE,')) ? quietForMs() : Number.POSITIVE_INFINITY,
        },
      },
      'lab.office.visit-move',
      {
        trigger: async () => {
          channel.change('INSERT', 'planning_occurrences', 60_000);
          ownChange(channel);
        },
      },
    );
  } finally {
    channel.close();
  }
}

test('a step that saves ends only after the reads of its own live change, however late that arrives', async ({
  page,
}) => {
  const { counts, diagnosis } = await recordSavingStep(page, await openContractLab(page), (channel) => {
    // Committed as the step began.
    setTimeout(() => channel.change('UPDATE', 'planning_occurrences', 400), 500);
  });
  expect(counts).toEqual({ requests: 1, routeRenders: 0, echoRenders: 1, backendRequests: 1 });
  expect(JSON.parse(diagnosis)).toMatchObject({
    channel: [
      expect.stringMatching(/^\d+ planning_occurrences INSERT, 6\d{4} ms after its commit$/),
      expect.stringMatching(/^\d{3,} planning_occurrences UPDATE, \d{3,} ms after its commit$/),
    ],
  });
  expect(diagnosis).not.toMatch(/geheim|4711/);
});

test('a step whose own live change never arrives fails and says what the channel said', async ({ page }) => {
  const failure = await recordSavingStep(page, await openStaticLab(page), (channel) => {
    channel.change('INSERT', 'jobs', 0);
    channel.confirm();
  }).then(
    () => 'recorded',
    // Playwright marks where two texts differ with colour codes.
    (error: unknown) => stripVTControlCharacters(String(error)),
  );
  expect(failure).toContain(
    'lab.office.visit-move: the live change of its own save in planning_occurrences arrives within 5000 ms',
  );
  expect(failure).toMatch(
    /the channel said: \d+ planning_occurrences INSERT, 6\d{4} ms after its commit; \d+ jobs INSERT, \d+ ms after its commit; \d+ confirmed/,
  );
  expect(failure).not.toMatch(/geheim|4711|ratchet|reference/);
});

for (const refreshAt of ['start mark', 'slow start mark'] as const) {
  test(`a live refresh at the ${refreshAt} of a lab step stays outside the step`, async ({ page }) => {
    expect(await recordIdleStep(page, refreshAt)).toEqual({
      requests: 0,
      routeRenders: 0,
      echoRenders: 0,
      backendRequests: 0,
    });
  });
}

for (const refreshAt of ['end engine counts', 'slow end mark'] as const) {
  test(`a live refresh at the ${refreshAt} of a lab step counts with its request and its gateway read`, async ({
    page,
  }) => {
    expect(await recordIdleStep(page, refreshAt)).toEqual({
      requests: 1,
      routeRenders: 0,
      echoRenders: 1,
      backendRequests: 1,
    });
  });
}

test('the page measure rejects nested Cards regardless of component boundaries and allows siblings', async ({
  page,
}) => {
  await show(
    page,
    '<div data-slot="card"><section><div data-slot="card">Unterabschnitt</div></section></div>',
  );
  await expect(expectNoSidewaysOverflow(page, 'nested cards')).rejects.toThrow(
    'a Card contains another Card',
  );
  await show(
    page,
    '<div data-slot="card"><section>Abschnitt</section></div><div data-slot="card">Objekt</div>',
  );
  await expectNoSidewaysOverflow(page, 'sibling cards');
});

test('the dialog measure rejects nested Cards and allows sibling Cards', async ({ page }) => {
  await show(
    page,
    '<div role="dialog" aria-label="Probe" style="height:100px"><div data-slot="card"><section><div data-slot="card">Unterabschnitt</div></section></div></div>',
  );
  await expect(expectDialogFits(page.getByRole('dialog'), 'nested dialog cards')).rejects.toThrow(
    'a Card contains another Card',
  );
  await show(
    page,
    '<div role="dialog" aria-label="Probe" style="height:100px"><div data-slot="card">Objekt</div><div data-slot="card">Objekt</div></div>',
  );
  await expectDialogFits(page.getByRole('dialog'), 'sibling dialog cards');
});

test('primary actions count each view and each dialog separately and exempt only the clock dock', async ({
  page,
}, testInfo) => {
  const primary = '<button class="bg-primary">Speichern</button>';
  expect(
    primaryView(
      {
        id: 'probe',
        role: 'admin',
        route: '/anfragen/[requestId]',
        view: { kind: 'dialog', opener: 'requests.edit' },
        state: 'loading',
        widths: [1280],
        schemes: ['light'],
      },
      'main',
    ),
  ).toBe('/anfragen/[requestId]:page::ready');
  // A page whose client reads are held still shows its server-rendered actions: the ready view's ceiling.
  expect(
    primaryView({
      id: 'client-loading',
      role: 'admin',
      route: '/auftraege/[jobNumber]',
      view: { kind: 'page', clientLoading: true },
      state: 'loading',
      widths: [1280],
      schemes: ['light'],
    }),
  ).toBe('/auftraege/[jobNumber]:page::ready');
  const ordersMain = primaryView(
    {
      id: 'orders',
      role: 'admin',
      route: '/inventar',
      view: { kind: 'dialog', opener: 'inventory.order-create' },
      widths: [1280],
      schemes: ['light'],
    },
    'main',
    { tab: 'orders' },
  );
  expect(ordersMain).toBe('/inventar:tab:orders:ready');
  await show(page, primary + primary);
  await expect(
    expectPrimaryActions(page, 'admin:/inventar:page::ready:1280:light', testInfo),
  ).rejects.toThrow('keep one filled primary');
  await show(page, primary + primary + primary + '<div role="dialog">' + primary + '</div>');
  await expectPrimaryActions(
    page,
    'admin:/inventar:dialog:inventory.order-create:ready:1280:light',
    testInfo,
    {
      mainIdentity: `admin:${ordersMain}:1280:light`,
      // Its own limit: the pages listed in the baseline leave it as they get fixed.
      limits: { [`admin:${ordersMain}:1280:light:main`]: 3 },
    },
  );
  await show(
    page,
    primary +
      '<style>@media(min-width:640px){.sm-transparent{background:transparent}}</style><button class="bg-primary sm-transparent">Abbrechen</button><div style="opacity:0">' +
      primary +
      '</div>',
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  await expectPrimaryActions(page, 'probe', testInfo);
  await show(page, primary + '<button style="background:var(--primary-hover)">Weiter</button>');
  await expect(expectPrimaryActions(page, 'probe', testInfo)).rejects.toThrow('keep one filled primary');
  // The dialog inherits the request page's single-action limit for the view behind it.
  const requestDialog = 'admin:/anfragen/[requestId]:dialog:requests.new-dialog:ready:1280:light';
  const dialog = '<div role="dialog">' + primary + '</div>';
  await show(page, primary + dialog);
  await expectPrimaryActions(page, requestDialog, testInfo);
  await show(page, primary + primary + dialog);
  await expect(expectPrimaryActions(page, requestDialog, testInfo)).rejects.toThrow(
    'admin:/anfragen/[requestId]:page::ready:1280:light:main: Speichern, Speichern',
  );
  await show(
    page,
    primary +
      '<style>.interactive{transition:background-color .2s}.interactive:hover{background:color-mix(in oklab,var(--primary) 90%,transparent)}.interactive:active{background:color-mix(in oklab,var(--primary) 80%,transparent)}</style><button class="bg-primary interactive">Weiter</button>',
  );
  await page.getByRole('button', { name: 'Weiter', exact: true }).hover();
  await expect(expectPrimaryActions(page, 'probe', testInfo)).rejects.toThrow('keep one filled primary');
  await page.mouse.down();
  await expect(expectPrimaryActions(page, 'probe', testInfo)).rejects.toThrow('keep one filled primary');
  await page.mouse.up();
  await show(page, primary + primary);
  await expect(expectPrimaryActions(page, 'probe', testInfo)).rejects.toThrow('keep one filled primary');
  await show(
    page,
    primary + '<div data-clock-fab>' + primary + primary + '</div><div role="dialog">' + primary + '</div>',
  );
  await expectPrimaryActions(page, 'probe', testInfo);
  await show(
    page,
    primary +
      '<button role="checkbox" aria-checked="true" class="bg-primary"></button>' +
      '<button role="switch" aria-checked="true" class="bg-primary">Umschalten</button>' +
      '<button role="tab" aria-selected="true" class="bg-primary">Ansicht</button>' +
      '<button role="radio" aria-checked="true" class="bg-primary">Auswahl</button>' +
      '<button role="combobox" aria-expanded="false" class="bg-primary">Eintrag</button>' +
      '<button aria-pressed="true" class="bg-primary">Markieren</button>',
  );
  await expectPrimaryActions(page, 'probe', testInfo);
  await show(page, primary + '<div role="dialog">' + primary + primary + '</div>');
  await expect(expectPrimaryActions(page, 'probe', testInfo)).rejects.toThrow('keep one filled primary');
  await show(
    page,
    primary +
      '<button class="!bg-primary" hidden>Versteckt</button><button class="bg-secondary">Abbrechen</button>',
  );
  await expectPrimaryActions(page, 'probe', testInfo);
  await show(page, primary + '<a href="#" class="bg-primary!">Anlegen</a>');
  await expect(expectPrimaryActions(page, 'probe', testInfo)).rejects.toThrow('keep one filled primary');
  await show(page, primary + '<button style="background-color:rgb(200,80,20)">Anlegen</button>');
  await page.evaluate(() => document.documentElement.style.setProperty('--primary', 'rgb(200,80,20)'));
  await expect(expectPrimaryActions(page, 'probe', testInfo)).rejects.toThrow('keep one filled primary');
});
