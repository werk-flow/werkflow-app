// The work template list and editor.
import { expect, type Locator, type Page } from '@playwright/test';
import { confirmed, SHARED_COPY, toggleInSearchableMulti, visibleText } from './shared';
import { INSTRUCTION_EDITOR_COPY } from './work-instructions';

export async function createAndPublishWorkTemplate(
  page: Page,
  options: {
    name: string;
    targetType: 'job' | 'project';
    firstItem: string;
    secondItem?: string;
    evidenceDescription?: string;
  },
): Promise<void> {
  await page.goto('/arbeitsvorlagen');
  await workTemplateCreateButton(page).click();
  const createDialog = workTemplateCreateDialog(page);
  await createDialog.locator('#new-template-name').fill(options.name);
  if (options.targetType === 'project') {
    await createDialog.locator('#new-template-target').click();
    await workTemplateProjectTargetOption(page).click();
  }
  await createDialog.getByRole('button', { name: SHARED_COPY.action.create, exact: true }).click();
  await expect(createDialog).toHaveCount(0);

  const editor = workTemplateDraftEditor(page, 1);
  await expect(editor).toBeVisible();
  await workTemplateEditorAction(editor, 'addItem', { exact: true }).click();
  await workTemplateItemNames(editor).last().fill(options.firstItem);
  if (options.evidenceDescription) {
    await editor.getByRole('button', { name: 'Nachweis', exact: true }).click();
    await editor
      .getByLabel(INSTRUCTION_EDITOR_COPY.detailsField.evidenceDescription)
      .last()
      .fill(options.evidenceDescription);
  }
  if (options.secondItem) {
    await workTemplateEditorAction(editor, 'addItem', { exact: true }).click();
    const secondItem = confirmed(editor.getByTestId('work-template-item').nth(1));
    await workTemplateItemField(secondItem, 'name').fill(options.secondItem);
    await secondItem
      .getByRole('combobox', {
        name: `Verbindlichkeit für ${options.secondItem}`,
      })
      .click();
    await page.getByRole('option', { name: 'Optional', exact: true }).click();
    await toggleInSearchableMulti(
      page,
      secondItem.getByRole('combobox', {
        name: `Voraussetzungen für ${options.secondItem}`,
      }),
      [options.firstItem],
    );
  }
  await workTemplateEditorAction(editor, 'publish', { exact: true }).click();
  await expect(editor).toHaveCount(0);
}

const TEMPLATE_COPY = {
  search: 'Arbeitsvorlagen suchen',
  create: 'Vorlage',
  createDialog: 'Arbeitsvorlage erstellen',
  /** The create dialog's required field. */
  createName: 'Name',
  projectTarget: 'Projekte',
  editorAction: {
    newVersion: 'Neue Version',
    publish: 'Veröffentlichen',
    addItem: 'Arbeitsschritt',
    addMaterial: 'Material',
    addCapability: 'Qualifikation',
    save: SHARED_COPY.action.save,
    close: SHARED_COPY.action.close,
  },
  itemField: {
    name: SHARED_COPY.field.name,
    group: 'Gruppe',
    notes: 'Hinweise',
    documentCategory: 'Dokumentkategorie',
  },
  itemAction: { delete: 'Arbeitsschritt löschen', moveDown: 'Arbeitsschritt nach unten' },
  evidenceExpected: 'Nachweis erwartet',
} as const;

export function workTemplateSearch(page: Page): Locator {
  return page.getByRole('textbox', { name: TEMPLATE_COPY.search });
}

export function workTemplateOpenButton(page: Page, name: string): Locator {
  return page.getByRole('button', { name, exact: true });
}

/** The list's create button (not the empty state's „Erste Vorlage erstellen“). */
export function workTemplateCreateButton(page: Page): Locator {
  return page.getByRole('button', { name: TEMPLATE_COPY.create, exact: true });
}

export function workTemplateCreateDialog(page: Page): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: TEMPLATE_COPY.createDialog, exact: true }),
  });
}

/** The create dialog's required name field. */
export function workTemplateCreateNameField(dialog: Locator): Locator {
  return dialog.getByRole('textbox', { name: TEMPLATE_COPY.createName, exact: true });
}

/** The create dialog's description field or target picker. */
export function workTemplateCreateField(dialog: Locator, field: 'description' | 'target'): Locator {
  return dialog.locator(`#new-template-${field}`);
}

/** The create dialog's submit. */
export function workTemplateCreateSubmit(dialog: Locator): Locator {
  return dialog.getByRole('button', { name: SHARED_COPY.action.create, exact: true });
}

/** The target option „Projekte“ of the create dialog. */
export function workTemplateProjectTargetOption(page: Page): Locator {
  return page.getByRole('option', { name: TEMPLATE_COPY.projectTarget, exact: true });
}

function draftVersionHeading(version: number): RegExp {
  return new RegExp(`Entwurf · Version ${version}`);
}

/** The editor of a template's draft in this version. */
export function workTemplateDraftEditor(page: Page, version: number): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: draftVersionHeading(version) }),
  });
}

export function workTemplateDraftHeading(editor: Locator, version: number): Locator {
  return editor.getByRole('heading', { name: draftVersionHeading(version) });
}

/** The editor of a published template, named by template and version. */
export function workTemplateEditor(page: Page, name: string, version: number): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: `${name} · Version ${version}`, exact: true }),
  });
}

export function workTemplateEditorAction(
  editor: Locator,
  action: keyof typeof TEMPLATE_COPY.editorAction,
  options: { exact?: boolean } = {},
): Locator {
  return editor.getByRole('button', {
    name: TEMPLATE_COPY.editorAction[action],
    ...(options.exact ? { exact: true } : {}),
  });
}

/** Every item name field of the editor, in item order. */
export function workTemplateItemNames(editor: Locator): Locator {
  return editor.getByLabel(TEMPLATE_COPY.itemField.name);
}

export function workTemplateItemField(item: Locator, field: keyof typeof TEMPLATE_COPY.itemField): Locator {
  return item.getByLabel(TEMPLATE_COPY.itemField[field]);
}

export function workTemplateItemAction(
  item: Locator,
  action: keyof typeof TEMPLATE_COPY.itemAction,
): Locator {
  return item.getByRole('button', { name: TEMPLATE_COPY.itemAction[action] });
}

/** The kind select of the item with this name. */
export function workTemplateItemKind(scope: Locator, itemName: string): Locator {
  return scope.getByRole('combobox', { name: `Art für ${itemName}` });
}

const TEMPLATE_ITEM_KIND_LABELS = { task: 'Aufgabe', checklist: 'Checkliste' } as const;

/** An option of an open item kind select. */
export function workTemplateItemKindOption(
  page: Page,
  kind: keyof typeof TEMPLATE_ITEM_KIND_LABELS,
): Locator {
  return page.getByRole('option', { name: TEMPLATE_ITEM_KIND_LABELS[kind], exact: true });
}

/** The prerequisite multi-select of the item with this name. */
export function workTemplateItemPrerequisites(scope: Locator, itemName: string): Locator {
  return scope.getByRole('combobox', { name: `Voraussetzungen für ${itemName}` });
}

/** The evidence expectation a checklist point shows for this description. */
export function instructionEvidenceExpectation(page: Page, description: string): Locator {
  return visibleText(page, `${TEMPLATE_COPY.evidenceExpected}: ${description}`);
}
