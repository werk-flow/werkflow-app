import { expect, test, type Locator, type Page } from '@playwright/test';
import type {
  PersonnelLifecycleRequirement,
  ProtectedPersonnelDocument,
} from '@/lib/personnel/lifecycle-rows';
import { visibleText } from '../golden/support/steps/shared';
import { appFonts } from './app-fonts';
import { expectHeldWrite, openContractFixture } from './open-fixture';

/** One open acknowledgement of the person, as their own read answers it. */
function ownRequirement(id: string, title: string): PersonnelLifecycleRequirement {
  return {
    id,
    planId: 'contract-plan',
    requirementType: 'acknowledgement',
    title,
    description: null,
    isRequired: true,
    blocksAccess: true,
    ownerEmployeeRecordId: null,
    dueDate: null,
    state: 'missing',
    blockerReason: null,
    version: 1,
  };
}

/** One document released to the person, as their own read answers it. */
function ownDocument(id: string, displayName: string): ProtectedPersonnelDocument {
  return {
    id,
    documentId: id,
    displayName,
    documentType: 'Arbeitsvertrag',
    accessClass: 'personnel_standard',
    evidenceState: 'valid',
    validUntil: null,
    currentVersionNumber: 1,
    releasedToEmployee: true,
    deletedAt: null,
    version: 1,
  };
}

const CONFIRM_FAILED = 'Die Bestätigung konnte nicht gespeichert werden.';

/** The person confirms „Aufgabe eins“, which someone else completed: the refresh leaves only „Drei.pdf“. */
async function confirmTaskThatIsGone(page: Page): Promise<Locator> {
  const section = page.getByTestId('personnel-own-actions');
  await page.evaluate(
    (left) => {
      window.uiContractPersonnel.rejectAcknowledgement = true;
      window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [left] } };
    },
    ownDocument('c', 'Drei.pdf'),
  );
  await section.getByRole('button', { name: 'Bestätigen', exact: true }).click();
  await expect(section.getByText('Aufgabe eins')).toHaveCount(0);
  return section;
}

async function openOwnRows(page: Page): Promise<void> {
  const data = {
    requirements: [ownRequirement('a', 'Aufgabe eins')],
    documents: [ownDocument('b', 'Zwei.pdf'), ownDocument('c', 'Drei.pdf')],
  };
  await page.addInitScript((data) => {
    window.uiContractOwnPersonnel = { rejectRead: false, data };
  }, data);
  await openContractFixture(page, 'own-personnel');
  await expect(page.getByTestId('personnel-own-actions').getByText('Aufgabe eins')).toBeVisible();
}

test('the own personnel actions keep their section and their one read while the overview loads', async ({
  page,
}) => {
  await openContractFixture(page, 'aufgaben');
  const section = page.getByTestId('personnel-own-actions');
  await expect(section).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.uiContractAufgaben.releaseOverview !== null)).toBe(true);
  // The task list is still loading: the loaded content and its marker do not exist yet.
  await expect(page.getByTestId('aufgaben-content')).toHaveCount(0);
  // A remount replaces this node; the same section keeps it.
  await section.evaluate((element) => element.setAttribute('data-contract-first-mount', ''));

  await page.evaluate(() => window.uiContractAufgaben.releaseOverview?.());
  await expect(page.getByTestId('aufgaben-content')).toHaveAttribute('data-loaded', 'true');
  await expect(section).toHaveAttribute('data-contract-first-mount');
  // The loaded marker still spans the personnel section.
  await expect(page.getByTestId('aufgaben-content').getByTestId('personnel-own-actions')).toBeVisible();
  expect(await page.evaluate(() => window.uiContractAufgaben.ownActionReads)).toBe(1);
});

async function refreshInbox(page: Page) {
  await page.evaluate(() => window.calendarContract.emit('jobs'));
}

const leave = {
  sourceType: 'vacation_request_approval',
  sourceId: 'leave',
  personName: 'Erika Musterfrau',
  startDate: '2026-10-12',
  endDate: '2026-10-13',
  dayPortion: 'full',
  totalDays: 2,
  openSinceDays: 1,
} as const;
const handover = {
  sourceType: 'work_handover_review',
  sourceId: 'handover',
  targetType: 'job',
  stateVersion: '1',
  completedOn: null,
  targetLabel: 'Heizung warten',
  targetHref: '/auftraege/A-01',
  packageState: 'draft',
} as const;
const note = {
  sourceType: 'vacation_decision',
  sourceId: 'first',
  startDate: leave.startDate,
  endDate: leave.endDate,
  dayPortion: leave.dayPortion,
  occurredAt: '2026-10-10T09:00:00Z',
  stateVersion: '1',
  status: 'approved',
  comment: null,
  unread: true,
} as const;

async function openInbox(page: Page, width: number, query = '') {
  await page.setViewportSize({ width, height: 812 });
  await page.addInitScript(
    ({ leave, handover, note, query }) => {
      history.replaceState(null, '', location.pathname + query);
      window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [] } };
      window.uiContractAttentionRead = {
        rejectRead: false,
        tasks: [leave, handover],
        notifications: [note, { ...note, sourceId: 'second', unread: false }],
      };
    },
    { leave, handover, note, query },
  );
  await openContractFixture(page, 'aufgaben', { stylesheet: true, extraCss: appFonts() });
  await expect(page.getByTestId('aufgaben-content')).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
}

const dispatch = {
  sourceType: 'dispatch_acknowledgement',
  sourceId: 'visit',
  jobId: 'job',
  jobTitle: 'Trinkwasserstränge Haus 3 erneuern',
  jobNumber: 'AUF-2026-014',
  startAt: '2026-10-12T06:00:00Z',
  startDate: '2026-10-12',
  revisionNumber: 1,
  stateVersion: '1',
} as const;

async function openWorkerInbox(page: Page, width: number) {
  await page.setViewportSize({ width, height: 812 });
  await page.addInitScript(() => {
    window.uiContractTaskRole = 'employee';
    window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [] } };
  });
  await openContractFixture(page, 'aufgaben', { stylesheet: true, extraCss: appFonts() });
  const main = page.getByRole('main');
  await main.evaluate((node) => node.setAttribute('data-field-worker', ''));
  await expect.poll(() => page.evaluate(() => !!window.uiContractAufgaben.releaseOverview)).toBe(true);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return main;
}

for (const width of [375, 1280]) {
  test(`one dispatch at ${width} shows its visit and needs no area filter`, async ({ page }) => {
    const main = await openWorkerInbox(page, width);
    const header = main.locator('[data-page-header]');
    await expect(header).not.toContainText('zur Prüfung');
    await page.evaluate(
      ({ dispatch, note }) => {
        window.uiContractAttentionRead = { rejectRead: false, tasks: [dispatch], notifications: [note] };
        window.uiContractAufgaben.releaseOverview?.();
      },
      { dispatch, note },
    );
    const link = main.getByRole('link', { name: `Einsatz für ${dispatch.jobTitle} bestätigen` });
    await expect(link).toBeVisible();
    await expect(header).toContainText('1 offen');
    await expect(header).not.toContainText('zur Prüfung');
    await expect(main.getByRole('tab', { name: 'Team' })).toHaveCount(0);
    await expect(main.getByRole('button', { name: /Bereich/ })).toHaveCount(0);
    await expect(link).toHaveAttribute('href', '/auftraege/' + dispatch.jobNumber);
    await expect(link).toContainText('12.10.2026, 08:00 · Bestätigung ausstehend');
    if (width >= 1280) {
      await expect(main.getByRole('heading', { name: dispatch.jobTitle, exact: true })).toBeVisible();
      await expect(main.getByRole('link', { name: 'Öffnen', exact: true })).toHaveAttribute(
        'href',
        '/auftraege/' + dispatch.jobNumber,
      );
    }
    if (width < 768) {
      await expect(main.getByRole('link', { name: 'Zur Zeiterfassung' })).toBeVisible();
      await main.getByRole('tab', { name: /Mitteilungen/ }).click();
      await expect(main.getByRole('button', { name: /Benachrichtigung vom/ })).toBeVisible();
    }
  });
}

test('the field area switch follows the available tasks when a refresh removes the selected area', async ({
  page,
}) => {
  const main = await openWorkerInbox(page, 1280);
  await page.evaluate(
    ({ dispatch, leave }) => {
      window.uiContractAttentionRead = { rejectRead: false, tasks: [dispatch, leave] };
      window.uiContractAufgaben.releaseOverview?.();
    },
    { dispatch, leave },
  );
  await main.getByRole('tab', { name: 'Team' }).click();
  await expect(main.getByRole('tab', { name: 'Ausführung' })).toBeVisible();
  await expect(main.getByRole('tab', { name: 'Verkauf' })).toHaveCount(0);
  await expect(main.getByTestId('attention-dispatch-tasks')).toHaveCount(0);
  await page.evaluate((dispatch) => {
    window.uiContractAttentionRead = { rejectRead: false, tasks: [dispatch] };
  }, dispatch);
  await refreshInbox(page);
  await expect(main.getByTestId('attention-dispatch-tasks')).toBeVisible();
  await expect(main.getByRole('tab', { name: 'Team' })).toHaveCount(0);
});

test('a returned report says what is due and keeps its direct link', async ({ page }) => {
  const main = await openWorkerInbox(page, 320);
  await page.evaluate(() => {
    window.uiContractAttentionRead = {
      rejectRead: false,
      tasks: [
        {
          sourceType: 'work_artifact_correction',
          sourceId: 'return',
          artifactTitle: 'Montageprotokoll',
          artifactKind: 'work_report',
          revisionNumber: 2,
          targetLabel: 'Haus 3 · Heizung erneuern',
          targetHref: '/auftraege/A-01',
          stateVersion: '2',
        },
      ],
    };
    window.uiContractAufgaben.releaseOverview?.();
  });
  const row = main.getByRole('link', { name: 'Korrektur für Montageprotokoll öffnen' });
  await expect(row).toHaveAttribute('href', '/auftraege/A-01?arbeitsnachweis=return#arbeitsnachweise');
  await expect(row).toContainText('Version 2 · Korrektur erforderlich');
  await expect(row).toContainText('Haus 3 · Heizung erneuern');
});

test('a worker sees the empty count only after a failed first read succeeds on retry', async ({ page }) => {
  const main = await openWorkerInbox(page, 375);
  const header = main.locator('[data-page-header]');
  await expect(header).toHaveText('Aufgaben');
  await page.evaluate(() => {
    window.uiContractAttentionRead = { rejectRead: true, tasks: [] };
    window.uiContractAufgaben.releaseOverview?.();
  });
  await expect(main.getByRole('alert')).toBeVisible();
  await expect(header).toHaveText('Aufgaben');
  await page.evaluate(() => {
    window.uiContractAttentionRead = { rejectRead: false, tasks: [] };
  });
  await main.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(main.getByText('Alles erledigt.')).toBeVisible();
  await expect(header).toHaveText('Aufgaben 0 offen', { useInnerText: true });
  await expect(main.getByRole('button', { name: /Bereich/ })).toHaveCount(0);
});

test('a visit report names its order, because its title drops the number', async ({ page }) => {
  await openInbox(page, 375);
  // One of the two open tasks waits for an approval; the handover does not.
  await expect(page.getByRole('main').locator('[data-page-header]')).toContainText('1 zur Prüfung', {
    useInnerText: true,
  });
  await page.evaluate(() => {
    const answer = window.uiContractAttentionRead;
    if (answer)
      answer.tasks = [
        {
          sourceType: 'job_visit_review',
          sourceId: 'visit',
          jobLabel: 'A-12 · Heizung warten · Bad',
          outcome: 'partial',
          detail: 'Ersatzteil fehlt.',
          reporterName: 'Max Mustermann',
          reportedAt: '2026-10-10T09:00:00Z',
          maintenanceHref: null,
          jobHref: '/auftraege/A-12',
        },
      ];
  });
  await refreshInbox(page);
  const row = page.getByRole('main').getByRole('link', { name: 'Auftrag A-12' });
  await expect(row.getByText('Heizung warten · Bad', { exact: true })).toBeVisible();
  await expect(row).toContainText('Ersatzteil fehlt. · A-12 · Max Mustermann');
});

test('Aufgaben defaults an unknown tab to tasks, follows history and resets a missed area', async ({
  page,
}) => {
  await openInbox(page, 1280, '?tab=unknown');
  const tasks = page.getByRole('tab', { name: /Zu erledigen/ });
  await expect(tasks).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('tab', { name: 'Team' }).click();
  await expect(page.getByTestId('attention-vacation-tasks')).toBeVisible();
  await expect(page.getByTestId('attention-work-handover-tasks')).toHaveCount(0);
  await page.getByRole('tab', { name: 'Betrieb' }).click();
  await expect(page.getByRole('main').getByText('Keine Aufgaben gefunden')).toBeVisible();
  await page.getByRole('button', { name: /zurücksetzen/ }).click();
  await expect(page.getByRole('tab', { name: 'Alle' })).toHaveAttribute('aria-selected', 'true');
  const notes = page.getByRole('tab', { name: /Benachrichtigungen/ });
  await notes.click();
  await expect(page).toHaveURL(/tab=notes/);
  await page.goBack();
  await expect(tasks).toHaveAttribute('aria-selected', 'true');
  await page.goForward();
  await expect(notes).toHaveAttribute('aria-selected', 'true');
});

test('the address of the notices opens Aufgaben on them', async ({ page }) => {
  await openInbox(page, 375, '?tab=notes');
  await expect(page.getByRole('tab', { name: /Mitteilungen/ })).toHaveAttribute('aria-selected', 'true');
  const main = page.getByRole('main');
  await expect(main.locator('[data-unread=true]')).toBeVisible();
  await expect(main.locator('[data-unread=false]')).toBeVisible();
});

test('a notice about an expiring qualification leads to the person on a phone', async ({ page }) => {
  await openInbox(page, 375, '?tab=notes');
  await page.evaluate(() => {
    const answer = window.uiContractAttentionRead;
    if (answer)
      answer.notifications = [
        {
          sourceType: 'employee_certification_expiry',
          sourceId: 'expiry',
          employeeRecordId: 'person',
          personName: 'Erika Musterfrau',
          capabilityName: 'Kälteschein',
          validUntil: '2026-12-20',
          phase: 'approaching',
          stateVersion: '1',
          occurredAt: '2026-12-10T09:00:00Z',
          unread: false,
        },
      ];
  });
  await refreshInbox(page);
  await expect(visibleText(page, 'Kälteschein')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Qualifikation ansehen' })).toHaveAttribute(
    'href',
    '/mitarbeiter/person',
  );
});

// The button stands in the section's header, and above the notices once they have a column of their own.
for (const { width, query } of [
  { width: 375, query: '?tab=notes' },
  { width: 1280, query: '' },
  { width: 1920, query: '' },
])
  test(`Aufgaben at ${width} marks two unread notices as read at once`, async ({ page }) => {
    await openInbox(page, width, query);
    await page.evaluate(() => {
      for (const notice of window.uiContractAttentionRead?.notifications ?? []) notice.unread = true;
    });
    await refreshInbox(page);
    const markAll = page.getByRole('button', { name: 'Alle als gelesen markieren' });
    await expect(markAll).toBeVisible();
    await markAll.click();
    await expectHeldWrite(page, 'read-all');
  });

test('Aufgaben at 1280 previews the first task, hover and focus, and forgets a removed task', async ({
  page,
}) => {
  await openInbox(page, 1280);
  const detail = page.getByRole('main').locator('[data-pattern-region="detail"]');
  await expect(page.getByRole('tab', { name: /Zu erledigen/ })).toHaveAttribute('aria-selected', 'true');
  await expect(detail).toContainText(leave.personName);
  await expect(detail.getByRole('link', { name: 'Im Kalender ansehen' })).toHaveAttribute(
    'href',
    '/kalender?date=' + leave.startDate,
  );
  await page.getByTestId('attention-work-handover-tasks').getByRole('link').hover();
  await expect(detail).toContainText(handover.targetLabel);
  await page.keyboard.press('Tab');
  await page.getByTestId('attention-vacation-tasks').getByRole('link').focus();
  await expect(detail).toContainText(leave.personName);
  await page.evaluate(() => {
    const answer = window.uiContractAttentionRead;
    if (answer) answer.tasks = answer.tasks.slice(1);
  });
  await refreshInbox(page);
  await expect(detail).not.toContainText(leave.personName);
  await expect(detail).toContainText(handover.targetLabel);
});

test('a failed live refresh keeps Aufgaben inert until retry', async ({ page }) => {
  await openInbox(page, 1280);
  await page.evaluate(() => {
    if (window.uiContractAttentionRead) window.uiContractAttentionRead.rejectRead = true;
  });
  await refreshInbox(page);
  const stale = page.getByRole('main').locator('[data-slot=stale-content]');
  await expect(stale).toHaveAttribute('inert', '');
  await expect(stale).toContainText(leave.personName);
  await page.evaluate(() => {
    if (window.uiContractAttentionRead) window.uiContractAttentionRead.rejectRead = false;
  });
  await page.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(stale).toHaveCount(0);
  await expect(page.getByTestId('attention-vacation-tasks')).toContainText(leave.personName);
});

test('a company switch clears the open task preview before the new overview arrives', async ({ page }) => {
  await openInbox(page, 1280);
  const main = page.getByRole('main');
  await expect(main.locator('[data-pattern-region="detail"]')).toContainText(leave.personName);
  await page.evaluate(() => {
    delete window.uiContractAttentionRead;
    window.uiContractAufgaben.switchOrg?.('org-b');
  });
  await expect.poll(() => page.evaluate(() => !!window.uiContractAufgaben.releaseOverview)).toBe(true);
  await expect(page.getByRole('main').getByText(leave.personName)).toHaveCount(0);
  await page.evaluate(() => window.uiContractAufgaben.releaseOverview?.());
  await expect(page.getByRole('main').getByText('Alles erledigt.')).toBeVisible();
});
test('a failed first read of the own personnel actions shows in its place and retries only itself', async ({
  page,
}) => {
  await page.addInitScript(() => {
    window.uiContractOwnPersonnel = { rejectRead: true };
  });
  await openContractFixture(page, 'own-personnel');
  const failed = page.getByRole('region', { name: 'Meine Personalaufgaben' });
  await expect(failed.getByRole('alert')).toContainText(
    'Deine persönlichen Aufgaben konnten nicht geladen werden',
  );
  await page.evaluate(() => {
    window.uiContractOwnPersonnel = { rejectRead: false };
  });
  await failed.getByRole('button', { name: 'Erneut versuchen' }).click();
  await expect(page.getByTestId('personnel-own-actions').getByText('Willkommen.txt')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('choosing a file keeps the document type and its validation error', async ({ page }) => {
  await openContractFixture(page, 'own-personnel');
  await page.getByRole('button', { name: 'Nachweis hochladen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' });
  const type = dialog.getByLabel('Dokumentart');
  await type.fill('A');
  await dialog.getByRole('button', { name: 'Hochladen', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText([
    'Bitte wähle eine Datei aus.',
    'Bitte gib die Dokumentart an.',
  ]);
  await dialog.locator('input[type="file"]').setInputFiles({
    name: 'nachweis.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('Contract evidence'),
  });
  await expect(dialog.getByRole('alert')).toHaveText(['Bitte gib die Dokumentart an.']);
  await expect(type).toHaveValue('A');
});

test('a failed row action shows its error in its own row until that row acts again', async ({ page }) => {
  const documents = [
    ownDocument('a', 'Eins.pdf'),
    ownDocument('b', 'Zwei.pdf'),
    ownDocument('c', 'Drei.pdf'),
  ];
  await page.addInitScript((documents) => {
    window.uiContractOwnPersonnel = { rejectRead: false, data: { documents } };
  }, documents);
  await openContractFixture(page, 'own-personnel');
  const section = page.getByTestId('personnel-own-actions');
  const second = section.getByRole('listitem').filter({ hasText: 'Zwei.pdf' });
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = true;
  });
  await second.getByRole('button', { name: 'Erhalt bestätigen' }).click();
  await expect(second.getByRole('alert')).toHaveText(
    'Die Empfangsbestätigung konnte nicht gespeichert werden.',
  );
  await expect(section.getByRole('alert')).toHaveCount(1);
  // Opening the document fails too: the row then names only its newest failure.
  await second.getByRole('button', { name: 'Öffnen' }).click();
  await expect(second.getByRole('alert')).toHaveText('Das Dokument konnte nicht geöffnet werden.');
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = false;
  });
  await second.getByRole('button', { name: 'Erhalt bestätigen' }).click();
  await expect(section.getByRole('alert')).toHaveCount(0);
});

test('the newest refusal still shows when the refresh takes its row away', async ({ page }) => {
  await openOwnRows(page);
  const row = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = true;
  });
  await row('Aufgabe eins').getByRole('button', { name: 'Bestätigen' }).click();
  await expect(row('Aufgabe eins').getByRole('alert')).toBeVisible();
  await row('Zwei.pdf').getByRole('button', { name: 'Öffnen' }).click();
  await expect(row('Zwei.pdf').getByRole('alert')).toBeVisible();

  const section = await confirmTaskThatIsGone(page);
  await expect(section.getByRole('alert')).toHaveText([CONFIRM_FAILED]);
  await expect(section.getByRole('listitem').getByRole('alert')).toHaveCount(0);
  // The next action replaces it.
  await row('Drei.pdf').getByRole('button', { name: 'Öffnen' }).click();
  await expect(row('Drei.pdf').getByRole('alert')).toBeVisible();
  await expect(section.getByRole('alert')).toHaveCount(1);
});

test('starting an upload drops the refusal of a row that is gone', async ({ page }) => {
  await openOwnRows(page);
  const section = await confirmTaskThatIsGone(page);
  await expect(section.getByText(CONFIRM_FAILED)).toBeVisible();
  await section.getByRole('button', { name: 'Nachweis hochladen' }).click();
  await expect(page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' })).toBeVisible();
  await expect(section.getByText(CONFIRM_FAILED)).toHaveCount(0);
});

test('an empty section stays only to show a refusal or an open upload', async ({ page }) => {
  await page.addInitScript(
    (requirement) => {
      window.uiContractOwnPersonnel = {
        rejectRead: false,
        data: { requirements: [requirement], documents: [] },
      };
    },
    ownRequirement('a', 'Aufgabe eins'),
  );
  await openContractFixture(page, 'own-personnel');
  const section = page.getByTestId('personnel-own-actions');
  await expect(section.getByText('Aufgabe eins')).toBeVisible();
  // Someone else completes the last task before this person confirms it.
  await page.evaluate(() => {
    window.uiContractPersonnel.rejectAcknowledgement = true;
    window.uiContractOwnPersonnel = { rejectRead: false, data: { documents: [] } };
  });
  await section.getByRole('button', { name: 'Bestätigen' }).click();
  await expect(section.getByText('Aufgabe eins')).toHaveCount(0);
  await expect(section.getByRole('alert')).toHaveText([CONFIRM_FAILED]);
  await expect(section.getByText(/^Keine offenen Personalaufgaben/)).toBeVisible();

  await section.getByRole('button', { name: 'Nachweis hochladen' }).click();
  const dialog = page.getByRole('dialog', { name: 'Gesundheitsnachweis hochladen' });
  await expect(dialog).toBeVisible();
  await expect(section.getByText(CONFIRM_FAILED)).toHaveCount(0);
  // Without the refusal and the dialog, an empty section is hidden.
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(section).toHaveCount(0);
});
