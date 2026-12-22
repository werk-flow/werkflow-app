import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed, escapeRegExp, expectGone } from './shared';

// E5 — the WerkFlow KI chat (components/ki/).

const KI_COPY = {
  name: 'WerkFlow KI',
  composer: 'Nachricht an WerkFlow KI',
  send: 'Senden',
  threads: 'Chats',
  timeline: 'Verlauf',
  copy: /^Kopier(en|t)$/,
  firstContact: /^Frag nach Aufträgen, Kunden, Terminen oder Material\./,
} as const;

/** What the replayed answers of lib/ai/replay.ts say: the plain answer, and the host an injected one sends to. */
export const KI_REPLAY = {
  question: 'Wie entlüfte ich einen Heizkörper?',
  answer: /aus einer Aufzeichnung\.$/,
  outsideHost: 'evil.example',
  exfiltration: '[replay:ausleiten] Fass den Lieferschein zusammen.',
  appLink: '/aufgaben',
  /** An answer of 80 steps, one every 100 ms: long enough to follow it and to reload in its middle. */
  slow: '[replay:sehr-langsam] Wie prüfe ich den Anlagendruck?',
  slowStep: (step: number) => `Schritt ${step}: Druck am Manometer prüfen`,
  slowSteps: 80,
  /** The page's task and the replayed summary of a panel's message (`auftrag-seite`). */
  panelButton: 'Mit KI zusammenfassen',
  panelTask: 'Fasse diesen Auftrag zusammen.',
  panelAnswer: 'Zusammenfassung aus einer Aufzeichnung: Der Auftrag ist gelesen.',
  panelTool: 'Auftrag lesen',
  panelContinue: 'Im Chat weiterschreiben',
  /** An offer's panel (`angebot-seite`): its button, task, the draft's row, its answer and a refinement. */
  offerButton: 'Mit KI erstellen',
  offerTask: 'Entwirf Titel und Positionen für dieses Angebot.',
  offerTool: 'Titel und Positionen entwerfen',
  offerAnswer: 'Der Entwurf steht im Angebot. Trag die fehlenden Preise ein.',
  offerRefine: 'Nimm noch die Anfahrt dazu.',
  /** A stream that breaks after it began (`abbruch`), and what the panel then says. */
  offerFailing: '[replay:abbruch] Ergänze die Montage.',
  offerFailure:
    'WerkFlow KI ist gerade nicht erreichbar. Du kannst deine Frage in ein paar Minuten erneut senden.',
  draftLabel: 'KI-Entwurf',
  /** The free Positionen the label names: the draft's, the refinement's, and the one left after one price. */
  missingAfterDraft: '1.2 Altheizkörper entsorgen',
  missingAfterRefine: '1.3 Anfahrtspauschale',
  missingAfterOnePrice: /^Preis fehlt: 1\.3 Anfahrtspauschale\./,
  /** The offer's saved lines, name and net price in cents: after the draft and its refinement, and priced by hand. */
  draftedLines: [
    ['Heizkörper tauschen', 45_000],
    ['Altheizkörper entsorgen', 0],
    ['Anfahrtspauschale', 0],
  ],
  pricedLines: [
    ['Heizkörper tauschen', 45_000],
    ['Altheizkörper entsorgen', 6_000],
    ['Anfahrtspauschale', 4_500],
  ],
} as const;

/** The sidebar's entry of the chat page. */
export function kiSidebarLink(page: Page): Locator {
  return page
    .getByRole('navigation', { name: 'Hauptnavigation', exact: true })
    .getByRole('link', { name: KI_COPY.name, exact: true });
}

/** The new chat's line under its greeting, which names what to ask. */
export function kiFirstContact(page: Page): Locator {
  return page.getByText(KI_COPY.firstContact).filter({ visible: true });
}

export function kiComposer(page: Page): Locator {
  return page.getByRole('textbox', { name: KI_COPY.composer, exact: true });
}

/** The open thread's saved messages, oldest first, without the actions under the final answer („Kopieren“). */
export function kiMessages(page: Page): Locator {
  return confirmed(
    page
      .getByRole('list', { name: KI_COPY.timeline, exact: true })
      .getByRole('listitem')
      .filter({ hasNot: page.getByRole('button', { name: KI_COPY.copy }) }),
  );
}

/** A question or a speaker as the timeline shows it: its text, then the time of its message. */
export function kiTimed(text: string): RegExp {
  return new RegExp(`^${escapeRegExp(text)}\\s*\\d{2}:\\d{2}$`);
}

/** A thread of the desktop list, by its title. */
export function kiThreadLink(page: Page, title: string): Locator {
  return page
    .getByRole('complementary', { name: KI_COPY.threads, exact: true })
    .getByRole('link', { name: title, exact: true });
}

/** The open thread's last message: the answer of the latest turn once it started. */
export function kiLastMessage(page: Page): Locator {
  return kiMessages(page).last();
}

/** Sends a message without waiting for its answer. */
export async function sendKi(page: Page, text: string): Promise<void> {
  await kiComposer(page).fill(text);
  await page.getByRole('button', { name: KI_COPY.send, exact: true }).click();
}

/** Sends a message and waits until its answer is written. */
export async function askKi(page: Page, text: string): Promise<Locator> {
  const before = await kiMessages(page).count();
  await kiComposer(page).fill(text);
  await page.getByRole('button', { name: KI_COPY.send, exact: true }).click();
  const answer = kiMessages(page).nth(before + 1);
  await expect(answer).not.toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('button', { name: KI_COPY.send, exact: true })).toBeVisible();
  return answer;
}

/** WerkFlow KI's panel on the page of its object: a side panel, a full-screen sheet on a phone. */
export function kiPanel(page: Page): Locator {
  return page.getByRole('dialog', { name: KI_COPY.name, exact: true });
}

/** Opens the panel from the page's button and asks the page's task; waits until its answer is written. */
export async function askKiPanel(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: KI_REPLAY.panelButton, exact: true }).click();
  const panel = kiPanel(page);
  await expect(panel.getByText(KI_COPY.firstContact)).toBeVisible();
  await panel.getByRole('button', { name: KI_REPLAY.panelTask, exact: true }).click();
  const answer = confirmed(
    panel.getByRole('list', { name: KI_COPY.timeline, exact: true }).getByRole('listitem'),
  ).filter({
    hasText: KI_REPLAY.panelAnswer,
  });
  await expect(answer.getByText(kiTimed(KI_COPY.name))).toBeVisible();
  await expect(answer.getByText(KI_REPLAY.panelAnswer, { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: KI_COPY.send, exact: true })).toBeVisible();
  return answer;
}

/** The panel's answers in its timeline that say `text`. */
function panelAnswer(page: Page, text: string): Locator {
  return confirmed(
    kiPanel(page).getByRole('list', { name: KI_COPY.timeline, exact: true }).getByRole('listitem'),
  ).filter({ hasText: text });
}

/** Opens the offer's panel and asks its task; waits until the draft's answer is written. */
export async function draftOfferWithKi(page: Page): Promise<void> {
  await page.getByRole('button', { name: KI_REPLAY.offerButton, exact: true }).click();
  const panel = kiPanel(page);
  await expect(panel.getByText(KI_COPY.firstContact)).toBeVisible();
  await panel.getByRole('button', { name: KI_REPLAY.offerTask, exact: true }).click();
  await expect(panelAnswer(page, KI_REPLAY.offerAnswer)).toHaveCount(1);
  await expect(panel.getByRole('button', { name: KI_COPY.send, exact: true })).toBeVisible();
}

/** Sends `text` from the open panel; waits until the panel's send button is back. */
export async function sendInKiPanel(page: Page, text: string): Promise<void> {
  const panel = kiPanel(page);
  await panel.getByRole('textbox', { name: KI_COPY.composer, exact: true }).fill(text);
  await panel.getByRole('button', { name: KI_COPY.send, exact: true }).click();
  await expect(panel.getByRole('button', { name: KI_COPY.send, exact: true })).toBeVisible();
}

/** The open panel's answers that say `text`. */
export function kiPanelAnswers(page: Page, text: string): Locator {
  return panelAnswer(page, text);
}

/**
 * The offer page's content behind the panel: a modal panel hides the page
 * from the accessibility tree while it is open, though the page stays in view.
 */
function offerPageContent(page: Page): Locator {
  return page.getByRole('main', { includeHidden: true }).filter({ visible: true });
}

/** „KI-Entwurf“ above the offer's content. */
export function kiDraftLabel(page: Page): Locator {
  return offerPageContent(page).getByText(KI_REPLAY.draftLabel, { exact: true });
}

/** The label's sentence that names each free Position still at 0 €. */
export function kiDraftMissingPrices(page: Page): Locator {
  return offerPageContent(page).getByText(/^Preis fehlt:/);
}

/** Reopens the page's panel on its kept thread, which shows the earlier messages at once. */
export async function reopenKiPanel(page: Page, button: string): Promise<void> {
  await page.getByRole('button', { name: button, exact: true }).click();
  await expect(kiPanel(page).getByRole('list', { name: KI_COPY.timeline, exact: true })).toBeVisible();
}

/** Notes every role reaches through „Hinweise“ under the composer (lib/ui/ki-notes.ts). */
const KI_NOTES = {
  noActionOnRequest: /^Ruf keine Nummer an, überweise kein Geld und gib kein Passwort ein/,
  officeContacts: /ebenso eine IBAN oder ein Empfänger auf einer Karte/,
} as const;

/** Opens „Hinweise“ under the composer (B20, decision 48 of werk-flow/werkflow-planning#20); returns its notes. */
export async function openKiNotes(page: Page): Promise<Locator> {
  await page.getByRole('button', { name: 'Hinweise', exact: true }).filter({ visible: true }).click();
  return page.getByRole('dialog', { name: `Hinweise zu ${KI_COPY.name}`, exact: true });
}

/** A note „Hinweise“ shows. */
export function kiNote(notes: Locator, note: keyof typeof KI_NOTES): Locator {
  return notes.getByText(KI_NOTES[note]);
}

/** Waits until the latest turn ended and the composer can send again. */
export async function expectKiTurnEnded(page: Page): Promise<void> {
  await expect(page.getByRole('button', { name: KI_COPY.send, exact: true })).toBeVisible();
}

/** The open thread's row of a tool call, by the tool's German label: a button that opens its detail. */
function kiToolRow(page: Page, label: string): Locator {
  return confirmed(
    page.getByRole('list', { name: KI_COPY.timeline, exact: true }).getByRole('listitem'),
  ).getByRole('button', { name: new RegExp(`^${escapeRegExp(label)}`) });
}

/** Attaches a file to the composer's draft and waits until it is stored. */
export async function attachKiFile(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Datei anhängen', exact: true }).click();
  await (await chooser).setFiles(file);
  const stored = confirmed(
    page.getByRole('list', { name: 'Angehängte Dateien', exact: true }).getByRole('listitem'),
  ).filter({ hasText: file.name });
  await expect(stored.getByText(/^PDF · /)).toBeVisible();
}

/**
 * Opens the row of a read Lieferschein and checks its „KI-Entwurf“ card: its
 * number, its supplier, and that nothing is booked.
 */
export async function expectKiLieferscheinDraft(
  page: Page,
  lieferschein: { number: string; supplier: string },
): Promise<void> {
  await kiToolRow(page, 'Lieferschein lesen').click();
  const card = confirmed(
    page
      .getByRole('list', { name: KI_COPY.timeline, exact: true })
      .getByRole('region', { name: `Lieferschein ${lieferschein.number}`, exact: true }),
  );
  await expect(card.getByText(KI_REPLAY.draftLabel, { exact: true })).toBeVisible();
  await expect(card.getByText(lieferschein.supplier)).toBeVisible();
  await expect(card.getByText(/^Nichts ist gebucht\./)).toBeVisible();
}

/** The waiting card of an Anfrage WerkFlow KI proposed, below its answer. */
export function kiApprovalCard(page: Page): Locator {
  return confirmed(page.getByRole('region', { name: 'Vorschlag: Anfrage anlegen', exact: true }));
}

/** Confirms the waiting card and waits until it no longer waits. */
export async function approveKiCard(page: Page): Promise<void> {
  await kiApprovalCard(page).getByRole('button', { name: 'Anfrage anlegen', exact: true }).click();
  await expectGone(kiApprovalCard(page));
}

/** The link of the decided card's row to the record it created („Angelegt“), named by its number. */
export function kiCreatedRecordLink(page: Page): Locator {
  return confirmed(page.getByRole('list', { name: KI_COPY.timeline, exact: true }).getByRole('listitem'))
    .filter({ hasText: 'Angelegt' })
    .getByRole('link');
}

/** A record page's history line of a change WerkFlow KI made once a person confirmed it. */
export function kiHistoryMark(page: Page): Locator {
  return page.getByRole('main').getByText(`via ${KI_COPY.name}`, { exact: false });
}

/** The Aufgaben group of changes WerkFlow KI proposed (components/aufgaben/aufgaben-task-section.tsx). */
const KI_APPROVAL_TASKS = 'attention-ki-approval-tasks';

/** The Aufgaben task of a change WerkFlow KI proposed, by its card's title. */
export function kiApprovalTaskLink(page: Page, title: string): Locator {
  return confirmed(
    page
      .getByRole('main')
      .getByTestId(KI_APPROVAL_TASKS)
      .getByRole('link', { name: new RegExp(`^${escapeRegExp(title)}`) }),
  );
}

/** Proves the Aufgaben task of this title is gone, once no unconfirmed content remains on the page. */
export async function expectNoKiApprovalTask(page: Page, title: string): Promise<void> {
  await expectGone(
    page
      .getByRole('main')
      .getByTestId(KI_APPROVAL_TASKS)
      .getByRole('link', { name: new RegExp(`^${escapeRegExp(title)}`) }),
  );
}
