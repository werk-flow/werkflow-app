// Rule test: the journey click probe counts what a person does and flags a screen whose only way forward is back.
import { expect, test, type Page } from '@playwright/test';
import { startJourneyTally } from '../../lib/testing/journey-clicks';

const ORIGIN = 'http://journey-clicks.test';

/** Serves each page at its path, so the probe's session storage and init script hold as in the app. */
async function serve(page: Page, pages: Readonly<Record<string, string>>): Promise<void> {
  await page.route(`${ORIGIN}/**`, (route) => {
    const body = pages[new URL(route.request().url()).pathname];
    return body === undefined
      ? route.fulfill({ status: 404, body: '' })
      : route.fulfill({
          contentType: 'text/html; charset=utf-8',
          body: `<!doctype html><html lang="de"><body>${body}</body></html>`,
        });
  });
}

test('presses, drags, browser backs and fields the user must click into count; typing and app focus do not', async ({
  page,
}) => {
  await serve(page, {
    '/start': `<main>
      <button onclick="document.getElementById('name').focus()">Neu</button>
      <input id="name" aria-label="Name"><input aria-label="Notiz"><input aria-label="Ort">
      <div style="width:80px;height:40px;background:#ddd">Einsatz</div>
      <a href="/next">Weiter</a>
    </main>`,
    '/next': `<main><button onclick="history.pushState({}, '', '/next/detail')">Details</button></main>`,
  });
  await page.goto(`${ORIGIN}/start`);
  const tally = await startJourneyTally(page);

  await page.getByRole('button', { name: 'Neu' }).click();
  await expect(page.getByLabel('Name')).toBeFocused();
  await page.getByLabel('Name').fill('Heizung');
  await page.getByLabel('Notiz').fill('Keller');
  await page.getByLabel('Ort').click();
  await page.getByLabel('Ort').fill('Bad');
  const card = await page.getByRole('main').getByText('Einsatz', { exact: true }).boundingBox();
  if (!card) throw new Error('The drag source has no box.');
  await page.mouse.move(card.x + 10, card.y + 10);
  await page.mouse.down();
  await page.mouse.move(card.x + 60, card.y + 30, { steps: 3 });
  await page.mouse.up();
  await page.getByRole('link', { name: 'Weiter' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/next`);
  await page.getByRole('button', { name: 'Details' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/next/detail`);
  await page.goBack();
  await expect(page).toHaveURL(`${ORIGIN}/next`);

  expect(await tally.read(), 'Neu, Ort, the drag, Weiter, Details; Notiz; one back').toEqual({
    presses: 5,
    fields: 1,
    backs: 1,
    deadEnds: [],
  });
});

test('a press or a key attributes only the focus its own events move, however late page timers run', async ({
  page,
}) => {
  // Frozen timers stand in for a loaded renderer that runs a timer task after the next protocol command.
  await page.clock.install({ time: new Date('2026-12-14T08:00:00Z') });
  await serve(page, {
    '/start': `<main>
      <button onclick="document.getElementById('name').focus()">Neu</button>
      <input id="name" aria-label="Name"><input aria-label="Notiz"><input aria-label="Ort"><input aria-label="PLZ">
      <label for="street">Straße</label><input id="street">
    </main>`,
  });
  await page.goto(`${ORIGIN}/start`);
  await page.clock.pauseAt(new Date('2026-12-14T09:00:00Z'));
  const tally = await startJourneyTally(page);

  await page.getByRole('button', { name: 'Neu' }).click();
  await expect(page.getByLabel('Name')).toBeFocused();
  await page.getByLabel('Notiz').fill('Keller');
  await page.getByLabel('Ort').click();
  await page.getByLabel('Ort').press('Tab');
  await expect(page.getByLabel('PLZ')).toBeFocused();
  await page.getByLabel('PLZ').fill('12345');
  await page.getByLabel('Name').fill('Heizung');
  await page.getByRole('main').getByText('Straße', { exact: true }).click();
  await expect(page.getByLabel('Straße')).toBeFocused();
  await page.getByLabel('Straße').fill('Hauptstraße 1');

  expect(
    await tally.read(),
    'Neu, Ort and Straße pressed; Notiz and Name moved into by the test alone',
  ).toEqual({
    presses: 3,
    fields: 2,
    backs: 0,
    deadEnds: [],
  });
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap or label click the page cancels attributes no later focus; a stopped label click still does', async ({
    page,
  }) => {
    await serve(page, {
      '/start': `<main>
        <div id="overlay" style="width:120px;height:60px">Hinweis</div>
        <input aria-label="Notiz"><input aria-label="Ort">
        <label for="street" onclick="event.preventDefault()">Straße</label><input id="street">
        <label for="zip" onclick="event.stopPropagation()">PLZ</label><input id="zip">
      </main>`,
    });
    await page.goto(`${ORIGIN}/start`);
    // A drawer's backdrop cancels the touch, so no click and no compatibility mouse events follow.
    await page.evaluate(() => {
      const overlay = document.getElementById('overlay');
      overlay?.addEventListener(
        'touchstart',
        (event) => {
          event.preventDefault();
          overlay.remove();
        },
        { passive: false },
      );
    });
    const tally = await startJourneyTally(page);

    await page.getByRole('main').getByText('Hinweis', { exact: true }).tap();
    await page.getByLabel('Notiz').fill('Keller');
    await page.getByRole('main').getByText('Straße', { exact: true }).click();
    await page.getByLabel('Straße').fill('Hauptstraße 1');
    await page.getByLabel('Ort').tap();
    await expect(page.getByLabel('Ort')).toBeFocused();
    await page.getByLabel('Ort').fill('Bad');
    await page.getByRole('main').getByText('PLZ', { exact: true }).click();
    await expect(page.getByLabel('PLZ')).toBeFocused();
    await page.getByLabel('PLZ').fill('12345');

    expect(
      await tally.read(),
      'Hinweis, Straße, Ort and PLZ pressed; Notiz and Straße moved into by the test alone',
    ).toEqual({ presses: 4, fields: 2, backs: 0, deadEnds: [] });
  });
});

for (const actions of [[], ['Bearbeiten']]) {
  test(`closing a dialog that offers ${actions.length ? 'an action' : 'nothing else'} ${actions.length ? 'is no' : 'is a'} dead end`, async ({
    page,
  }) => {
    const extra = actions.map((name) => `<button>${name}</button>`).join('');
    await serve(page, {
      '/dialog': `<main><button onclick="document.getElementById('saved').hidden = false">Speichern</button></main>
        <div id="saved" role="dialog" data-state="open" aria-labelledby="saved-title" hidden>
          <h2 id="saved-title">Gespeichert</h2>${extra}
          <button data-slot="dialog-close" onclick="document.getElementById('saved').hidden = true"><span>Schließen</span></button>
        </div>`,
    });
    await page.goto(`${ORIGIN}/dialog`);
    const tally = await startJourneyTally(page);
    await page.getByRole('button', { name: 'Speichern' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Schließen' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    expect((await tally.read()).deadEnds).toEqual(actions.length ? [] : ['/dialog dialog „Gespeichert“']);
  });
}

test('a page whose only control leads back is a dead end where the journey ends', async ({ page }) => {
  await serve(page, {
    '/start': `<main><a href="/end">Abschließen</a></main>`,
    '/end': `<main><nav aria-label="Pfad"><a href="/start">Aufträge</a></nav><p>Erledigt.</p><button disabled>Senden</button><div data-slot="skeleton" aria-hidden="true" hidden></div></main>`,
  });
  await page.goto(`${ORIGIN}/start`);
  const tally = await startJourneyTally(page);
  await page.getByRole('link', { name: 'Abschließen' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/end`);
  expect(await tally.read()).toEqual({ presses: 1, fields: 0, backs: 0, deadEnds: ['/end main'] });
});

test('a browser back that reaches the loading skeleton of the next page is no dead end', async ({ page }) => {
  await serve(page, {
    '/list': `<main>
      <div id="loading" data-slot="skeleton" aria-hidden="true" hidden></div>
      <div id="list"><button onclick="history.pushState({}, '', '/job')">Auftrag</button></div>
    </main>`,
  });
  await page.goto(`${ORIGIN}/list`);
  const tally = await startJourneyTally(page);
  await page.getByRole('button', { name: 'Auftrag' }).click();
  await expect(page).toHaveURL(`${ORIGIN}/job`);
  // The skeleton stands in for the list when the browser reports the back, and the list follows.
  await page.evaluate(() => {
    const show = (loading: boolean): void => {
      document.getElementById('loading')?.toggleAttribute('hidden', !loading);
      document.getElementById('list')?.toggleAttribute('hidden', loading);
    };
    show(true);
    window.addEventListener('popstate', () => show(false));
  });
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Auftrag' })).toBeVisible();
  expect(await tally.read()).toEqual({ presses: 1, fields: 0, backs: 1, deadEnds: [] });
});

for (const forward of [false, true]) {
  test(`a browser back across a full document load counts, and its page ${forward ? 'with an action is no' : 'without one is a'} dead end`, async ({
    page,
  }) => {
    await serve(page, {
      '/start': `<main><a href="/end">Weiter</a></main>`,
      '/end': `<main><button onclick="history.back()">Zurück</button>${forward ? '<button>Senden</button>' : ''}<p>Erledigt.</p></main>`,
    });
    await page.goto(`${ORIGIN}/start`);
    const tally = await startJourneyTally(page);
    await page.getByRole('link', { name: 'Weiter' }).click();
    await expect(page).toHaveURL(`${ORIGIN}/end`);
    await page.goBack();
    await expect(page).toHaveURL(`${ORIGIN}/start`);
    expect(await tally.read()).toEqual({
      presses: 1,
      fields: 0,
      backs: 1,
      deadEnds: forward ? [] : ['/end main'],
    });
  });
}

test('a field the browser autofocused on a new document needs no click', async ({ page }) => {
  await serve(page, {
    '/start': `<main><a href="/next">Weiter</a></main>`,
    '/next': `<main><input aria-label="Titel" autofocus><button>Speichern</button></main>`,
  });
  await page.goto(`${ORIGIN}/start`);
  const tally = await startJourneyTally(page);
  await page.getByRole('link', { name: 'Weiter' }).click();
  await expect(page.getByLabel('Titel')).toBeFocused();
  await page.getByLabel('Titel').fill('Heizung');
  expect(await tally.read()).toEqual({ presses: 1, fields: 0, backs: 0, deadEnds: [] });
});
