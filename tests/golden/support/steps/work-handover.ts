// The handover section and review on the work page.
import { expect, type Locator, type Page } from '@playwright/test';
import {
  WORK_HANDOVER_STATE_LABELS,
  type WorkHandoverPackageState,
} from '../../../../lib/work-handover/types';

export function workHandoverSection(page: Page): Locator {
  return page.getByRole('main').getByTestId('work-handover-section');
}

// card on the work page.

const HANDOVER_COPY = {
  action: {
    saveDraft: 'Entwurf speichern',
    openPreview: 'Vorschau öffnen',
    release: 'Freigeben und übergeben',
    withdraw: 'Übergabe zurücknehmen',
    reopenForCorrection: 'Zur Korrektur in Ausführung geben',
  },
  field: {
    exceptionReason: 'Begründung der Ausnahme',
    withdrawReason: 'Grund für die Rücknahme',
    reopenReason: 'Ausführung erneut öffnen',
  },
  message: {
    draftSaved: 'Entwurf gespeichert.',
    previewCreated: 'Vorschau erstellt.',
    released: 'Übergabepaket freigegeben',
    withdrawn: 'Übergabe zurückgenommen.',
    reopened: 'Ausführung zur Korrektur geöffnet.',
  },
  text: {
    openReviewPoints: 'Offene Prüfpunkte',
    requiredStepsOpen: 'Erforderliche Arbeitsschritte offen',
    notAssessed: 'Nicht automatisch bewertet',
    executionMustBeComplete: 'Die Ausführung muss abgeschlossen sein',
    staleDraft: 'Die Übergabe wurde inzwischen geändert',
  },
  reviewLink: 'Übergabe prüfen',
  openJobLink: 'Auftrag öffnen',
} as const;

type HandoverAction = keyof typeof HANDOVER_COPY.action;

type HandoverField = keyof typeof HANDOVER_COPY.field;

type HandoverMessage = keyof typeof HANDOVER_COPY.message;

/** Section texts a spec checks with toContainText. */
export const HANDOVER_TEXT = HANDOVER_COPY.text;

export function handoverAction(section: Locator, action: HandoverAction): Locator {
  return section.getByRole('button', { name: HANDOVER_COPY.action[action] });
}

export function handoverField(section: Locator, field: HandoverField): Locator {
  return section.getByLabel(HANDOVER_COPY.field[field]);
}

/** The confirmation the section shows after an action; the longer sentences match by their start. */
export function handoverMessage(section: Locator, message: HandoverMessage): Locator {
  return section.getByText(HANDOVER_COPY.message[message]);
}

/** The package state as the product names it, for toContainText. */
export function handoverStateLabel(state: WorkHandoverPackageState | 'missing'): string {
  return WORK_HANDOVER_STATE_LABELS[state];
}

/** The rows of the release history, one for each release. */
export function handoverReleaseHistory(section: Locator): Locator {
  return section.getByRole('region', { name: 'Freigabeverlauf' }).getByText(/^Freigabe \d+ · /);
}

/** The link on the work page's handover summary that opens the review. */
export function handoverReviewLink(page: Page): Locator {
  return page.getByRole('main').getByRole('link', { name: HANDOVER_COPY.reviewLink, exact: true });
}

/** The empty review's link to the job, where its next step happens. */
export function handoverOpenJobLink(section: Locator): Locator {
  return section.getByRole('link', { name: HANDOVER_COPY.openJobLink, exact: true });
}

export async function selectAllHandoverSources(section: Locator): Promise<void> {
  await expect(section.getByRole('checkbox').first()).toBeAttached();
  const sourceCheckboxes = await section.getByRole('checkbox').all();
  for (const checkbox of sourceCheckboxes) {
    if (!(await checkbox.isChecked())) await checkbox.check();
  }
}
