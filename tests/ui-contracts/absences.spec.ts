import { expect, test, type Locator, type Page } from '@playwright/test';
import { openContractFixture } from './open-fixture';

// Recording an absence tells the office which planned work it takes the
// person away from, with each visit's dispatch state and a link to its day on
// the Plantafel; a failed read says so and retries. A person picker marks who
// is away on the chosen day from the calendar's capacity days, and says when
// the day lies outside the window it holds (walkthrough finding 43); so does
// „Einplanen am …“ for a parked job.

test('the saved sickness lists the affected visits with their dispatch state and Plantafel links', async ({
  page,
}) => {
  await openContractFixture(page, 'sickness-record', { stylesheet: true });
  await page.getByRole('button', { name: 'Krankmeldung öffnen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Krankmeldung erfassen' });
  await dialog.getByRole('button', { name: 'Krankmeldung erfassen' }).click();

  const affected = dialog.getByRole('region', { name: 'Betroffene Termine' });
  // In calendar order, each with the absent person's dispatch state.
  await expect(affected.getByRole('listitem')).toHaveText([
    /Heizungswartung Familie Berger.*Einsatz gesendet/,
    /Badsanierung Projekt Lindenstraße.*Einsatz nicht gesendet/,
  ]);
  await expect(affected.getByRole('link', { name: '30.10.2026, 08:00 Uhr' })).toHaveAttribute(
    'href',
    '/kalender?date=2026-10-30',
  );
  // The open-ended report names how far the list looks ahead.
  await expect(affected).toContainText('Diese Termine sind geplant bis 12.11.2026.');
  expect(await page.evaluate(() => window.uiContractAbsence.reads[0]?.endDate)).toBeNull();

  // The saved report stays until the office closes it.
  expect(await page.evaluate(() => window.uiContractAbsence.closed)).toBeNull();
  const done = dialog.getByRole('button', { name: 'Fertig' });
  await expect(done).toBeFocused();
  await expect(done).toHaveCSS('border-top-width', '1px');
  await expect(dialog.locator('form')).toHaveCount(0);
  await done.click();
  expect(await page.evaluate(() => window.uiContractAbsence.closed)).toBe(true);
});

test('a failed read of the affected visits says the report is saved and retries', async ({ page }) => {
  await openContractFixture(page, 'sickness-record');
  await page.getByRole('button', { name: 'Krankmeldung öffnen' }).click();
  await page.evaluate(() => {
    window.uiContractAbsence.affected = null;
  });
  const dialog = page.getByRole('dialog', { name: 'Krankmeldung erfassen' });
  await dialog.getByRole('button', { name: 'Krankmeldung erfassen' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Die Abwesenheit ist gespeichert.');

  await page.evaluate(() => {
    window.uiContractAbsence.affected = { through: '2026-11-12', visits: [] };
  });
  await dialog.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(dialog.getByText('Keine geplanten Termine betroffen bis 12.11.2026.')).toBeVisible();
});

// A saved absence never changes a closed month. The dialog that saved it names those months, once per
// save, until the person closes it; with nothing to say it closes as before.
const UNCHECKED_MONTHS =
  'Hinweis: Alles ist gespeichert. Ob ein abgeschlossener Monat betroffen ist, konnte nicht geprüft werden. Falls ja, bleibt er unverändert, bis ein Admin ihn wieder öffnet.';
const OFFICE_NOTES = [
  [
    ['2026-06-01'],
    'Hinweis: Der Juni 2026 ist bereits abgeschlossen. Zeitkonto und Lohnexport bleiben für diesen Monat unverändert, bis ein Admin ihn wieder öffnet.',
  ],
  [
    ['2025-11-01', '2025-12-01', '2026-01-01'],
    'Hinweis: November 2025, Dezember 2025 und Januar 2026 sind bereits abgeschlossen. Zeitkonto und Lohnexport bleiben für diese Monate unverändert, bis ein Admin sie wieder öffnet.',
  ],
  [null, UNCHECKED_MONTHS],
] as const;
const OWN_NOTES = [
  [
    ['2026-06-01'],
    'Hinweis: Der Juni 2026 ist bereits abgeschlossen. Damit das in deinem Zeitkonto zählt, muss ein Admin in deinem Betrieb den Monat wieder öffnen. Du musst nichts noch einmal eintragen.',
  ],
  [
    ['2025-11-01', '2025-12-01', '2026-01-01'],
    'Hinweis: November 2025, Dezember 2025 und Januar 2026 sind bereits abgeschlossen. Damit das in deinem Zeitkonto zählt, muss ein Admin in deinem Betrieb die Monate wieder öffnen. Du musst nichts noch einmal eintragen.',
  ],
  [null, UNCHECKED_MONTHS],
] as const;

const RANGE = '29.06.2026 – 03.07.2026';
const openRowDialog = (item: string) => async (page: Page) => {
  await page.getByRole('button', { name: `Aktionen für die Krankmeldung vom ${RANGE}` }).click();
  await page.getByRole('menuitem', { name: item }).click();
};
const openWith = (name: string) => (page: Page) => page.getByRole('button', { name, exact: true }).click();
const giveReason = (dialog: Locator) => dialog.getByRole('textbox', { name: 'Grund' }).fill('Falsche Tage');

const SICKNESS_SAVES = [
  {
    action: 'reportOwnSickness',
    open: openWith('Krank melden'),
    submit: 'Krank melden',
    saved: 'Deine Krankmeldung ist gespeichert.',
  },
  {
    action: 'endSicknessReport',
    open: openWith(`Enddatum für die Krankmeldung vom ${RANGE} setzen`),
    submit: 'Enddatum speichern',
    saved: 'Das Enddatum ist gespeichert.',
  },
  {
    action: 'cancelSicknessReport',
    confirms: true,
    open: openWith(`Krankmeldung vom ${RANGE} stornieren`),
    submit: 'Stornieren',
    saved: 'Die Krankmeldung ist storniert.',
  },
  {
    action: 'recordSicknessForMember',
    office: true,
    open: openWith('Krankmeldung erfassen'),
    submit: 'Krankmeldung erfassen',
    saved: 'Die Krankmeldung ist gespeichert.',
  },
  {
    action: 'endSicknessReport',
    office: true,
    open: openRowDialog('Enddatum ändern'),
    submit: 'Enddatum speichern',
    saved: 'Das Enddatum ist gespeichert.',
  },
  {
    action: 'correctSicknessReport',
    office: true,
    open: openRowDialog('Korrigieren'),
    fill: giveReason,
    submit: 'Korrektur speichern',
    saved: 'Die Korrektur ist gespeichert.',
  },
  {
    action: 'cancelSicknessReport',
    office: true,
    open: openRowDialog('Stornieren'),
    fill: giveReason,
    submit: 'Stornieren',
    saved: 'Die Krankmeldung ist storniert.',
  },
];

for (const { action, office = false, confirms = false, open, fill, submit, saved } of SICKNESS_SAVES) {
  test(`${action} by ${office ? 'the office' : 'the person'} names each closed month that misses it, and saves once`, async ({
    page,
  }) => {
    await openContractFixture(page, 'sickness-sections');
    const dialog = page.getByRole('dialog');
    const note = dialog.getByRole('status');
    const save = async (closedMonths: string[] | null) => {
      await page.evaluate((months) => {
        window.uiContractAbsence.closedMonths = months;
        window.uiContractAbsence.saves = [];
      }, closedMonths);
      await open(page);
      await fill?.(dialog);
      // A confirmation without a field starts on the way back, never on the red button.
      const form = confirms ? page.getByRole('alertdialog') : dialog;
      if (confirms) await expect(form.getByRole('button', { name: 'Abbrechen' })).toBeFocused();
      await form.getByRole('button', { name: submit, exact: true }).click();
      if (confirms) await expect(form).toHaveCount(0);
    };
    const done = dialog.getByRole('button', { name: office ? 'Fertig' : 'Verstanden' });

    for (const [closedMonths, sentence] of office ? OFFICE_NOTES : OWN_NOTES) {
      await save(closedMonths && [...closedMonths]);
      await expect(note).toHaveText(sentence);
      await expect(dialog).toHaveAccessibleDescription(saved);
      // The form is gone, so nothing invites a second save, and the way out holds the focus.
      await expect(dialog.locator('form')).toHaveCount(0);
      await expect(done).toBeFocused();
      // A screen reader reads the note with the button that holds the focus.
      await expect(done).toHaveAccessibleDescription(sentence);
      await done.press('Enter');
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.uiContractAbsence.saves)).toEqual([action]);
    }

    await save([]);
    if (action === 'recordSicknessForMember') {
      // The office's report stays open on the visits it affects, as before.
      await expect(done).toBeFocused();
      await expect(note).toHaveCount(0);
      await done.click();
    }
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.uiContractAbsence.saves)).toEqual([action]);
  });
}

// A failed read of the approved vacation is not „no vacation“: the saved report says it was not checked.
const VACATION_NOTES = [
  {
    reader: 'the office',
    name: 'Krankmeldung erfassen',
    saved: 'Die Krankmeldung ist gespeichert.',
    done: 'Fertig',
    notes: [
      [
        null,
        'Hinweis: Ob sich der Zeitraum mit genehmigtem Urlaub überschneidet, konnte nicht geprüft werden. Frag dazu bitte die Person, die Urlaub freigibt.',
      ],
      [
        true,
        'Hinweis: Der Zeitraum überschneidet sich mit genehmigtem Urlaub. Der Urlaub bleibt bestehen, bis er in der Zeiterfassung storniert wird.',
      ],
    ],
  },
  {
    reader: 'the person',
    name: 'Krank melden',
    saved: 'Deine Krankmeldung ist gespeichert.',
    done: 'Verstanden',
    notes: [
      [
        null,
        'Hinweis: Ob sich der Zeitraum mit genehmigtem Urlaub überschneidet, konnte nicht geprüft werden. Frag dazu bitte im Büro nach.',
      ],
      [
        true,
        'Hinweis: Der Zeitraum überschneidet sich mit genehmigtem Urlaub. Dein Büro entscheidet, wie damit umgegangen wird.',
      ],
    ],
  },
] as const;

for (const { reader, name, saved, done, notes } of VACATION_NOTES) {
  test(`a report saved by ${reader} tells an unread vacation apart from none and from an overlap`, async ({
    page,
  }) => {
    await openContractFixture(page, 'sickness-sections');
    const dialog = page.getByRole('dialog', { name });
    const note = dialog.getByRole('status');
    const save = async (vacationOverlap: boolean | null) => {
      await page.evaluate((overlap) => {
        window.uiContractAbsence.vacationOverlap = overlap;
        window.uiContractAbsence.saves = [];
      }, vacationOverlap);
      await page.getByRole('button', { name, exact: true }).click();
      await dialog.getByRole('button', { name, exact: true }).click();
    };

    for (const [vacationOverlap, sentence] of notes) {
      await save(vacationOverlap);
      await expect(note).toHaveText(sentence);
      // The report is saved: no error, and no form that invites a second save.
      await expect(dialog).toHaveAccessibleDescription(saved);
      await expect(dialog.getByRole('alert')).toHaveCount(0);
      await expect(dialog.locator('form')).toHaveCount(0);
      await dialog.getByRole('button', { name: done }).click();
      await expect(dialog).toHaveCount(0);
      expect(await page.evaluate(() => window.uiContractAbsence.saves)).toHaveLength(1);
    }

    await save(false);
    if (reader === 'the office') {
      // The office's report stays open on the visits it affects.
      await expect(dialog.getByRole('button', { name: done })).toBeFocused();
      await expect(note).toHaveCount(0);
    } else {
      await expect(dialog).toHaveCount(0);
    }
  });

  test(`a report saved by ${reader} names both checks when neither could be read`, async ({ page }) => {
    await openContractFixture(page, 'sickness-sections');
    await page.evaluate(() => {
      window.uiContractAbsence.vacationOverlap = null;
      window.uiContractAbsence.closedMonths = null;
    });
    await page.getByRole('button', { name, exact: true }).click();
    const dialog = page.getByRole('dialog', { name });
    await dialog.getByRole('button', { name, exact: true }).click();
    await expect(dialog.getByRole('status')).toHaveText([notes[0][1], UNCHECKED_MONTHS]);
    await expect(dialog).toHaveAccessibleDescription(saved);
    await expect(dialog.getByRole('alert')).toHaveCount(0);
  });
}

test('an own report over approved vacation in a closed month shows both notes', async ({ page }) => {
  await openContractFixture(page, 'sickness-sections');
  await page.evaluate(() => {
    window.uiContractAbsence.vacationOverlap = true;
    window.uiContractAbsence.closedMonths = ['2026-06-01'];
  });
  await page.getByRole('button', { name: 'Krank melden' }).click();
  const dialog = page.getByRole('dialog', { name: 'Krank melden' });
  await dialog.getByRole('button', { name: 'Krank melden' }).click();
  await expect(dialog.getByRole('status')).toHaveText([
    /überschneidet sich mit genehmigtem Urlaub/,
    /Der Juni 2026 ist bereits abgeschlossen/,
  ]);
});

test('after a failed refresh an empty sickness section says so and offers the retry before a new report', async ({
  page,
}) => {
  await openContractFixture(page, 'sickness-sections');
  const section = page.getByRole('region', { name: 'Krankmeldung', exact: true });
  const report = section.getByRole('button', { name: 'Krank melden' });
  // Each saved report reads the section again.
  const saveAndRead = async (next: [] | null) => {
    await page.evaluate((reports) => {
      window.uiContractAbsence.ownReports = reports;
    }, next);
    await report.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Krank melden' }).click();
  };
  await saveAndRead([]);
  await expect(section.getByRole('listitem')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await saveAndRead(null);
  await expect(section.getByRole('status')).toContainText('konnten nicht aktualisiert werden');
  const locked = section.locator('[data-stale] [inert]');
  await expect(locked.getByRole('button', { name: 'Krank melden' })).toBeVisible();

  await page.evaluate(() => {
    window.uiContractAbsence.ownReports = [];
  });
  await section.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(locked).toHaveCount(0);
  await expect(report).toBeEnabled();
});

test('a refused period keeps its explanation through unrelated edits until the dates change', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00Z'));
  await openContractFixture(page, 'sickness-record', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractAbsence.refusal = 'overlap_conflict';
  });
  await page.getByRole('button', { name: 'Krankmeldung öffnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Krankmeldung erfassen' }).click();
  const message = dialog.getByText('Für diesen Zeitraum ist bereits eine Krankmeldung erfasst.');
  await expect(message).toBeVisible();
  await expect(dialog.getByRole('group', { name: 'Ab', exact: true })).toBeFocused();
  const evidence = dialog.getByRole('checkbox', { name: /Nachweis erforderlich/ });
  await evidence.click();
  await expect(message).toBeVisible();
  const known = dialog.getByRole('checkbox', { name: 'Enddatum ist schon bekannt' });
  await known.click();
  await expect(message).toHaveCount(0);
  await expect(evidence).toBeChecked();
  await expect(known).toBeFocused();
});

test('an unrelated checkbox keeps keyboard focus after a start date refusal', async ({ page }) => {
  await openContractFixture(page, 'sickness-record', { stylesheet: true });
  await page.evaluate(() => {
    window.uiContractAbsence.refusal = 'start_too_far_future';
  });
  await page.getByRole('button', { name: 'Krankmeldung öffnen' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Krankmeldung erfassen' }).click();
  await expect(dialog.getByRole('group', { name: 'Ab', exact: true })).toBeFocused();
  const known = dialog.getByRole('checkbox', { name: 'Enddatum ist schon bekannt' });
  await known.press('Space');
  await expect(known).toBeChecked();
  await expect(known).toBeFocused();
  await expect(dialog.getByText('Das Startdatum liegt zu weit in der Zukunft.')).toBeVisible();
});

test('a missing last day receives focus and errors clear only when the effective dates change', async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date('2026-10-29T10:00:00Z'));
  await openContractFixture(page, 'sickness-record', { stylesheet: true });
  await page.getByRole('button', { name: 'Berufsschule öffnen' }).click();
  const dialog = page.getByRole('dialog');
  const known = dialog.getByRole('checkbox', { name: 'Enddatum ist schon bekannt' });
  const submit = dialog.getByRole('button', { name: 'Berufsschule speichern' });
  await known.click();
  await submit.click();
  const end = dialog.getByRole('group', { name: 'Bis' });
  await expect(end).toBeFocused();
  await expect(end).toHaveAccessibleDescription(/Bitte wähle ein Datum aus/);
  await end.getByRole('button', { name: 'Kalender öffnen' }).click();
  await page
    .getByRole('gridcell')
    .getByRole('button', { name: /29. Oktober 2026/ })
    .click();
  await expect(end).not.toHaveAttribute('data-invalid', 'true');
  await expect(dialog.getByText('Bitte wähle ein Datum aus.')).toHaveCount(0);

  const kind = dialog.getByRole('combobox', { name: 'Art' });
  const switchTo = async (name: string) => {
    await kind.click();
    await page.getByRole('option', { name }).click();
  };
  const refusal = dialog.getByText(/nur für Tage eintragen/);
  await submit.click();
  await expect(refusal).toBeVisible();
  await switchTo('Blockunterricht');
  await expect(refusal).toBeVisible();
  await switchTo('Fester Schultag pro Woche');
  await known.uncheck();
  await expect(refusal).toHaveCount(0);
  await submit.click();
  await expect(refusal).toBeVisible();
  await switchTo('Blockunterricht');
  await expect(refusal).toHaveCount(0);
});

for (const width of [375, 1280]) {
  test(`at ${width} px the date pair fits and a restored start clears its error`, async ({ page }) => {
    await page.setViewportSize({ width, height: 812 });
    await page.clock.setFixedTime(new Date('2026-10-29T10:00:00Z'));
    await openContractFixture(page, 'sickness-record', { stylesheet: true });
    await page.getByRole('button', { name: 'Krankmeldung öffnen' }).click();
    const dialog = page.getByRole('dialog');
    const known = dialog.getByRole('checkbox', { name: 'Enddatum ist schon bekannt' });
    await known.click();
    const start = dialog.getByRole('group', { name: 'Ab', exact: true });
    const end = dialog.getByRole('group', { name: 'Bis', exact: true });
    const left = await start.boundingBox();
    const right = await end.boundingBox();
    const form = await dialog.locator('form').boundingBox();
    if (!left || !right || !form) throw new Error('Both dates must be visible in the form');
    expect(left.x).toBeCloseTo(form.x);
    expect(right.x + right.width).toBeCloseTo(form.x + form.width);
    if (width === 375) expect(right.y).toBeGreaterThan(left.y + left.height);
    else expect(right.y).toBeCloseTo(left.y);
    await start.getByRole('button', { name: 'Kalender öffnen' }).click();
    await page.getByRole('gridcell', { selected: true }).getByRole('button').click();
    await dialog.getByRole('button', { name: 'Krankmeldung erfassen' }).click();
    await expect(start).toBeFocused();
    await expect(start).toHaveAttribute('data-invalid', 'true');
    await start.getByRole('button', { name: 'Kalender öffnen' }).click();
    await page
      .getByRole('gridcell')
      .getByRole('button', { name: /29. Oktober 2026/ })
      .click();
    await expect(start).not.toHaveAttribute('data-invalid', 'true');
    await expect(dialog.getByText('Bitte wähle ein Datum aus.')).toHaveCount(0);
  });
}

test('on a field worker’s phone the box of the own report is a full target in a row of the same height', async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await openContractFixture(page, 'sickness-sections', { stylesheet: true });
  await page.getByRole('main').evaluate((node) => node.setAttribute('data-field-worker', ''));
  await page.getByRole('button', { name: 'Krank melden' }).click();
  const dialog = page.getByRole('dialog', { name: 'Krank melden' });
  const box = await dialog.getByRole('checkbox', { name: 'Enddatum ist schon bekannt' }).boundingBox();
  const row = await dialog.getByText('Enddatum ist schon bekannt').boundingBox();
  const start = await dialog.getByRole('group', { name: 'Ab', exact: true }).boundingBox();
  if (!box || !row || !start) throw new Error('The box, its row and the start date must be visible');
  expect({ width: box.width, height: box.height, row: row.height }).toEqual({
    width: 44,
    height: 44,
    row: 44,
  });
  // The target reaches into the dialog's inset; its 16 px mark stands below the date field's edge.
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + 14).toBeCloseTo(start.x);
});

test('the person picker marks who is away on the day, and names a day outside the window', async ({
  page,
}) => {
  await page.clock.install({ time: new Date('2026-10-29T10:00:00Z') });
  await openContractFixture(page, 'absence-picker');
  await page.getByRole('combobox', { name: 'Mitarbeiter' }).click();
  await page.clock.runFor(1);
  await expect.poll(() => page.evaluate(() => window.planningOptionContract.requests.length)).toBe(1);
  await page.evaluate(() =>
    window.planningOptionContract.resolve(0, [
      {
        value: '00000000-0000-4000-8000-000000000021',
        label: 'Daniel Krüger',
        description: 'P-7',
        userId: null,
      },
      {
        value: '00000000-0000-4000-8000-000000000022',
        label: 'Lena Brandt',
        description: 'P-8',
        userId: null,
      },
    ]),
  );
  await expect(page.getByRole('option', { name: /Daniel Krüger/ })).toContainText('Abwesend · P-7');
  await expect(page.getByRole('option', { name: /Lena Brandt/ })).not.toContainText('Abwesend');
  const form = page.getByRole('main');
  await expect(form.getByText('Für diesen Tag sind keine Abwesenheiten geladen.')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Anderen Tag wählen' }).click();
  await expect(form.getByText('Für diesen Tag sind keine Abwesenheiten geladen.')).toBeVisible();
});

test('„Einplanen am …“ marks who is away on the chosen day, and names a day outside the window', async ({
  page,
}) => {
  await openContractFixture(page, 'schedule-parked-picker');
  await page.getByRole('button', { name: 'Einplanen am …' }).click();
  const dialog = page.getByRole('dialog', { name: 'Auftrag einplanen' });
  const date = dialog.getByRole('group', { name: 'Datum' });
  const person = dialog.getByRole('combobox', { name: 'Mitarbeiter' });
  const notLoaded = dialog.getByText('Für diesen Tag sind keine Abwesenheiten geladen.');
  const chooseDate = async (digits: string) => {
    await date.click();
    await date.press('ArrowLeft');
    await date.press('ArrowLeft');
    await date.pressSequentially(digits);
  };

  // Without a date the picker marks nobody and says nothing.
  await person.click();
  await expect(page.getByRole('option', { name: /Daniel Krüger/ })).not.toContainText('Abwesend');
  await page.keyboard.press('Escape');
  await expect(notLoaded).toHaveCount(0);

  await chooseDate('30102026');
  await person.click();
  await expect(page.getByRole('option', { name: /Daniel Krüger/ })).toContainText('Abwesend');
  await expect(page.getByRole('option', { name: /Lena Brandt/ })).not.toContainText('Abwesend');
  await page.keyboard.press('Escape');
  await expect(notLoaded).toHaveCount(0);

  await chooseDate('20112026');
  await expect(notLoaded).toBeVisible();
  await person.click();
  await expect(page.getByRole('option', { name: /Daniel Krüger/ })).not.toContainText('Abwesend');
});
