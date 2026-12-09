import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed } from './shared';

// E5 — the WerkFlow KI chat (components/ki/).

const KI_COPY = {
  name: 'WerkFlow KI',
  composer: 'Nachricht an WerkFlow KI',
  send: 'Senden',
  threads: 'Chats',
  timeline: 'Verlauf',
  firstContact: /Ich bin eine KI und kann mich irren\./,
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
  offerFailure: 'WerkFlow KI ist gerade nicht erreichbar. Versuch es in ein paar Minuten noch einmal.',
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

/** The first-contact line that says the assistant is an AI (B20). */
export function kiFirstContact(page: Page): Locator {
  return page.getByText(KI_COPY.firstContact).filter({ visible: true });
}

export function kiComposer(page: Page): Locator {
  return page.getByRole('textbox', { name: KI_COPY.composer, exact: true });
}

/** The open thread's saved messages, oldest first. */
export function kiMessages(page: Page): Locator {
  return confirmed(page.getByRole('list', { name: KI_COPY.timeline, exact: true }).getByRole('listitem'));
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
  await expect(answer).toHaveText(KI_REPLAY.panelAnswer);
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
