// The checklist of a job, on the job page and in the work pack.
import { expect, type Locator, type Page } from '@playwright/test';
import { expectDefined } from '../../../../lib/testing/spec-support/expect-defined';
import { usableContentTarget } from '../browser-observation';
import { pressKey } from './interaction';
import { confirmed, visibleText } from './shared';
import { jobInstructionRowAsShown } from './work';

export const INSTRUCTION_EDITOR_COPY = {
  newItem: 'Neuen Schritt eingeben',
  editItem: 'Schritt bearbeiten',
  moveUp: 'Schritt nach oben verschieben',
  details: 'Schrittdetails bearbeiten',
  createdBy: 'Erstellt von',
  statusChangedBy: { done: 'Zuletzt erledigt von', open: 'Zuletzt offen von' },
  detailsField: {
    group: 'Gruppe',
    notes: 'Hinweise',
    evidenceDescription: 'Nachweisbeschreibung',
    evidenceCategory: 'Nachweiskategorie',
  },
  evidenceFulfilled: /^Nachweis erfüllt:/,
  ledJobSteps: /^Arbeitsschritte zu /,
  ledJobStepMark: { done: 'Erledigt', open: 'Offen' },
} as const;

/** Evidence categories as the template editor and the item details dialog name them. */
const EVIDENCE_CATEGORY_LABELS = { report: 'Bericht', other: 'Sonstiges' } as const;

/** Adds a checklist point through the manager's draft row: types it and presses Enter. */
export async function addJobInstruction(page: Page, content: string): Promise<void> {
  const field = page.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.newItem });
  await field.fill(content);
  await pressKey(page, 'Enter', { into: field });
}

/** Every editable text field of the manager's persisted checklist points, in list order. */
export function jobInstructionEditorFields(page: Page): Locator {
  return page.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.editItem });
}

/**
 * The manager's confirmed checklist row whose text field holds exactly this
 * content, that field, and the same row as shown while an action on it is
 * pending. Found by position among the confirmed rows (an optimistic row
 * changes its id when the server confirms it), then held by its server id.
 */
export async function jobInstructionEditorRow(
  page: Page,
  content: string,
): Promise<{ row: Locator; field: Locator; shown: Locator }> {
  const rows = confirmed(page.getByRole('main').getByTestId('job-instruction-item')).filter({
    has: jobInstructionEditorFields(page),
  });
  const fields = rows.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.editItem });
  let index = -1;
  // The confirmed rows only: an optimistic point joins them once the server's row replaced it.
  await expect
    .poll(
      async () => {
        const values = await fields.evaluateAll((elements: HTMLTextAreaElement[]) =>
          elements.map((element) => element.value),
        );
        index = values.indexOf(content);
        return index;
      },
      { message: `A confirmed checklist point holds the text "${content}"` },
    )
    .toBeGreaterThanOrEqual(0);
  const rowId = expectDefined(await rows.nth(index).getAttribute('data-row-id'), 'the checklist row id');
  const shown = jobInstructionRowAsShown(page, rowId);
  const row = confirmed(shown);
  return { row, field: row.getByRole('textbox', { name: INSTRUCTION_EDITOR_COPY.editItem }), shown };
}

export function jobInstructionMoveUp(row: Locator): Locator {
  return row.getByRole('button', { name: INSTRUCTION_EDITOR_COPY.moveUp });
}

/** The details buttons of every manager row, in list order. */
export function jobInstructionDetailsButtons(page: Page): Locator {
  return page.getByRole('button', { name: INSTRUCTION_EDITOR_COPY.details });
}

/**
 * The last row's details button. Manager rows render their text in a
 * textarea, so a row cannot be found by its text; callers assert the row count
 * first.
 */
export function lastJobInstructionDetailsButton(page: Page): Locator {
  return jobInstructionDetailsButtons(page).last();
}

export function jobInstructionDetailsDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: INSTRUCTION_EDITOR_COPY.details }),
  });
}

/**
 * Opens the last row's details dialog with one click. The server HTML shows
 * the button before React attaches its handler, so a click on it opens
 * nothing; the job detail marks its content usable from a mount effect
 * (components/shared/usable-content.tsx), which runs only after the content
 * hydrated. Callers assert the row count first.
 */
export async function openLastJobInstructionDetails(page: Page): Promise<Locator> {
  await expect(usableContentTarget(page, 'auftrag').locator).toBeVisible();
  await lastJobInstructionDetailsButton(page).click();
  const dialog = jobInstructionDetailsDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

export function jobInstructionDetailsField(
  dialog: Locator,
  field: keyof typeof INSTRUCTION_EDITOR_COPY.detailsField,
): Locator {
  return dialog.getByLabel(INSTRUCTION_EDITOR_COPY.detailsField[field]);
}

/** An evidence category option of an open category select. */
export function evidenceCategoryOption(page: Page, category: keyof typeof EVIDENCE_CATEGORY_LABELS): Locator {
  return page.getByRole('option', { name: EVIDENCE_CATEGORY_LABELS[category], exact: true });
}

/** The creation line of a checklist point by this person's first name. */
export function instructionCreatedBy(page: Page, firstName: string): Locator {
  return visibleText(page, `${INSTRUCTION_EDITOR_COPY.createdBy} ${firstName}`);
}

/** The last status change line of a checklist point by this person's first name. */
export function instructionStatusChangedBy(
  page: Page,
  markedAs: keyof typeof INSTRUCTION_EDITOR_COPY.statusChangedBy,
  firstName: string,
): Locator {
  return visibleText(page, `${INSTRUCTION_EDITOR_COPY.statusChangedBy[markedAs]} ${firstName}`);
}

/** The fulfilled evidence line of a checklist row. */
export function instructionEvidenceFulfilled(item: Locator): Locator {
  return item.getByText(INSTRUCTION_EDITOR_COPY.evidenceFulfilled);
}

/**
 * The checklist row whose primary label is exactly this text. Dependency
 * summaries repeat a predecessor's text inside other rows, but never as the
 * whole text of an element.
 */
export function jobInstructionItem(page: Page, label: string): Locator {
  return confirmed(
    page
      .getByRole('main')
      .getByTestId('job-instruction-item')
      .filter({
        has: page.getByText(label, { exact: true }),
      }),
  );
}

/** The row's primary label. */
export function jobInstructionLabel(item: Locator, label: string): Locator {
  return item.getByText(label, { exact: true });
}

/** The prerequisite line a checklist point shows for its predecessor. */
export function instructionPrerequisite(scope: Locator, predecessor: string): Locator {
  return scope.getByText(instructionPrerequisiteText(predecessor), { exact: true });
}

/** The prerequisite line's text, for the text helpers. */
export function instructionPrerequisiteText(predecessor: string): string {
  return `Voraussetzung: ${predecessor}`;
}

/** The step's box while a press marks it done or open again: an open box marks it done. */
export function jobInstructionToggle(item: Locator, markAs: 'done' | 'open'): Locator {
  return item.getByRole('checkbox', { checked: markAs === 'open' });
}

/** A step's mark in the project page's „Deine Projektleitung“, which only shows it. */
export function ledJobStepMark(page: Page, step: string, shownAs: 'done' | 'open'): Locator {
  return confirmed(
    page
      .getByRole('main')
      .getByTestId('led-jobs-section')
      .getByRole('list', { name: INSTRUCTION_EDITOR_COPY.ledJobSteps })
      .getByRole('listitem')
      .filter({ hasText: step }),
  ).getByLabel(INSTRUCTION_EDITOR_COPY.ledJobStepMark[shownAs], { exact: true });
}

export async function setInstructionCompletionOnJobPage(
  page: Page,
  label: string,
  completed: boolean,
): Promise<void> {
  const item = jobInstructionItem(page, label);
  const action = jobInstructionToggle(item, completed ? 'done' : 'open');
  await expect(action).toBeEnabled();
  await action.click();
  await expect(jobInstructionToggle(item, completed ? 'open' : 'done')).toBeEnabled();
}
