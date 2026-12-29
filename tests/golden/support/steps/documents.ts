import { expect, type Locator, type Page } from '@playwright/test';
import {
  DOCUMENT_CATEGORY_LABELS,
  type DocumentCategory,
  type DocumentLibraryLinkFilter,
} from '../../../../lib/documents/types';
import {
  confirmed,
  escapeRegExp,
  expectVisibleAfterSave,
  listPager,
  SHARED_COPY,
  textInDom,
  visibleText,
} from './shared';
import { DOCUMENT_UPLOAD_TIMEOUT_MS } from '../timeouts';
import { pressKey } from './interaction';

/**
 * The documents area: the library under /dokumente, its dialogs and the
 * contextual „Dokumente & Bilder“ frame on job, project and request pages.
 * Category names come from DOCUMENT_CATEGORY_LABELS; the rest of the copy
 * lives in client components and is held once here.
 */
const LIBRARY = {
  title: 'Dokumente',
  createMenu: 'Hochladen oder Erstellen',
  uploadFiles: 'Dateien hochladen',
  newFolder: 'Neuer Ordner',
  searchLabel: 'Dokumente suchen',
  trash: 'Papierkorb',
  foldersView: 'Dokumente',
} as const;

/** Link filter options of the library (document-library-toolbar.tsx). */
const LINK_FILTER_LABELS: Record<DocumentLibraryLinkFilter, string> = {
  all: 'Alle Verknüpfungen',
  jobs: 'Aufträge',
  projects: 'Projekte',
  clients: 'Kunden',
  employees: 'Mitarbeiter',
  unlinked: 'Nicht verknüpft',
};

const FILE_ACTION_LABELS = {
  open: 'Öffnen',
  details: 'Details',
  rename: 'Umbenennen',
  manageLinks: 'Verknüpfungen verwalten',
  copy: 'Kopieren',
  move: 'Verschieben',
  delete: SHARED_COPY.action.delete,
  restore: 'Wiederherstellen',
  deletePermanently: 'Endgültig löschen',
} as const;

type DocumentFileAction = keyof typeof FILE_ACTION_LABELS;

const DIALOG_TITLES = {
  upload: 'Dateien hochladen',
  createFolder: 'Ordner erstellen',
  manageLinks: 'Verknüpfungen verwalten',
  copy: 'Kopieren nach',
  move: 'Verschieben nach',
  details: 'Dateidetails',
  rename: 'Datei umbenennen',
  attach: 'Vorhandenes Dokument verknüpfen',
} as const;

type DocumentDialog = keyof typeof DIALOG_TITLES;

/** The alert dialogs of the library and the contextual frame, by title. */
const ALERT_TITLES = {
  trash: 'Datei löschen?',
  contextualTrash: 'Datei in Papierkorb verschieben?',
} as const;

/** The contextual frame's attach button and row menu (contextual-documents-toolbar.tsx, -row-menu.tsx). */
const CONTEXTUAL_ACTIONS = {
  attach: 'Verknüpfen',
  rowMenu: 'Dateiaktionen öffnen',
  rename: 'Umbenennen',
  trash: 'In Papierkorb verschieben',
} as const;

const CONFIRM_LABELS = {
  delete: 'Datei löschen',
  deletePermanently: 'Endgültig löschen',
} as const;

const DESTINATION_SUBMIT_LABELS = {
  copy: 'Hierhin kopieren',
  move: 'Hierhin verschieben',
} as const;

/** Audit event labels of the details dialog (getAuditEventLabel). */
const AUDIT_EVENT_LABELS = {
  uploaded: 'Hochgeladen',
  category_changed: 'Kategorie geändert',
  version_uploaded: 'Neue Version hochgeladen',
} as const;

/** Success messages of document actions. */
const DOCUMENT_MESSAGES = {
  versionUploaded: 'Neue Version wurde hochgeladen.',
  restored: 'Datei wurde wiederhergestellt.',
  permanentlyDeleted: 'Datei wurde endgültig gelöscht.',
} as const;

const DETAILS = {
  category: 'Kategorie der Datei',
  newVersion: 'Neue Version',
  currentVersion: 'Aktuelle Version',
} as const;

const VIEWER = {
  newTab: 'Neuer Tab',
  download: 'Herunterladen',
} as const;

const UPLOAD = {
  totalProgress: 'Gesamtfortschritt des Uploads',
} as const;

/** Link targets of the „Verknüpfungen verwalten“ dialog; the job tab is open first. */
const LINK_TARGETS = {
  job: { tab: null, search: SHARED_COPY.picker.searchJob },
  project: { tab: /Projekte/, search: SHARED_COPY.picker.searchProject },
  client: { tab: /Kunden/, search: SHARED_COPY.picker.searchCustomer },
  employee: { tab: /Mitarbeiter/, search: SHARED_COPY.assignment.searchEmployee },
} as const;

type DocumentLinkTarget = keyof typeof LINK_TARGETS;

/** The folder the audit folder-upload fixture creates (tests/audit/fixtures/folder-upload). */
export const FOLDER_UPLOAD_FIXTURE_NAME = 'folder-upload';

/** The heading of the contextual frame, which a service case follows with its number of files. */
const DOCUMENTS_REGION_NAME = new RegExp(`^${SHARED_COPY.region.documents}(?: \\(\\d+\\))?$`);

/** The contextual „Dokumente & Bilder“ frame; its loading skeleton is a status, not this region. */
export function documentsRegion(scope: Page | Locator): Locator {
  return scope.getByRole('region', { name: DOCUMENTS_REGION_NAME });
}

/** The file input of the contextual frame's upload toolbar. */
export function documentsRegionUploadInput(region: Locator): Locator {
  return region.getByTestId('document-upload-input');
}

/** Every file input on the page, for the check that a role can upload nothing. */
export function documentFileInputs(page: Page): Locator {
  return page.locator('input[type="file"]');
}

/** The library's file picker; it is visually triggered and has no accessible label. */
export function documentUploadInput(page: Page): Locator {
  return page.locator('input[type="file"]:not([webkitdirectory])');
}

/** The library's folder picker; directory selection is identifiable only through webkitdirectory. */
export function documentFolderUploadInput(page: Page): Locator {
  return page.locator('input[webkitdirectory]');
}

/** The library's page title. */
export const DOCUMENT_LIBRARY_TITLE = LIBRARY.title;

/** The library's page heading. */
export function documentLibraryHeading(page: Page): Locator {
  return page.getByRole('heading', { level: 1, name: LIBRARY.title, exact: true });
}

/** The heading of the document viewer dialog for a file. */
export function documentViewerHeading(page: Page, fileName: string): Locator {
  return page.getByRole('dialog').getByRole('heading', {
    name: new RegExp(escapeRegExp(fileName)),
  });
}

/** The embedded preview frame of an open document viewer, titled by the file name. */
export function documentViewerFrame(viewer: Locator, fileName: string): Locator {
  return viewer.locator(`iframe[title*="${fileName}"]`);
}

/** The contextual documents frame inside a dialog, the box whose geometry the layout audits measure. */
export function contextualDocumentsFrame(dialog: Locator): Locator {
  return dialog.locator('[data-slot="contextual-documents-frame"]');
}

/** The contextual documents section inside a dialog. */
export function contextualDocumentsSection(dialog: Locator): Locator {
  return dialog.getByTestId('contextual-documents-section');
}

/**
 * Closes the upload progress dialog if it is still open. The dialog exposes
 * its footer action and the icon close both as „Schließen“; the footer action
 * is first in DOM order. A fully successful upload closes the dialog by itself
 * 650 ms after completion, so the click may lose its target; the dialog must be
 * gone either way.
 */
export async function closeDocumentUploadProgressDialog(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog').filter({
    has: page.getByRole('button', { name: SHARED_COPY.action.close }),
  });
  // best-effort: the dialog may close itself before the click lands; the count below asserts it is gone.
  await dialog
    .getByRole('button', { name: SHARED_COPY.action.close })
    .first()
    .click({ timeout: 2_000 })
    .catch(() => undefined);
  await expect(dialog).toHaveCount(0);
}

export function documentLibraryCreateMenu(page: Page): Locator {
  return page.getByRole('button', { name: LIBRARY.createMenu });
}

export function documentLibrarySelection(page: Page) {
  const library = page.getByRole('main');
  return {
    file: (name: string) => library.getByRole('checkbox', { name: `Datei ${name} auswählen`, exact: true }),
    folder: (name: string) =>
      library.getByRole('checkbox', { name: `Ordner ${name} auswählen`, exact: true }),
    count: (count: number) => library.getByText(`${count} ausgewählt`, { exact: true }),
    clear: library.getByRole('button', { name: 'Auswahl aufheben' }),
  };
}

export function documentLibraryUploadFilesItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: LIBRARY.uploadFiles });
}

export function documentLibraryNewFolderItem(page: Page): Locator {
  return page.getByRole('menuitem', { name: LIBRARY.newFolder });
}

/** The visible search field: a role query skips a hidden second input the page keeps after a navigation. */
export function documentLibrarySearch(page: Page): Locator {
  return page.getByRole('textbox', { name: LIBRARY.searchLabel, exact: true });
}

export function documentLibraryTrashButton(page: Page): Locator {
  return page.getByRole('button', { name: LIBRARY.trash });
}

/** The view tab that returns from „Alle Dateien“ to the folder view. */
/** The path of the opened folder; the top level has none. */
export function documentFolderPath(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Ordnerpfad' });
}

export function documentFolderPathTop(page: Page): Locator {
  return documentFolderPath(page).getByRole('link', { name: LIBRARY.foldersView, exact: true });
}

export function documentLibraryFoldersViewLink(page: Page): Locator {
  return page.getByRole('main').getByRole('link', { name: LIBRARY.foldersView, exact: true });
}

/** Opens one filter above the desktop list, chooses in it and closes it again. */
async function chooseDocumentFilter(page: Page, filter: 'Kategorie' | 'Verknüpfung', option: string) {
  // The chip of an active filter starts with the same words and ends with „entfernen“.
  const trigger = page.getByRole('button', { name: new RegExp(`^${filter}: (?!.* entfernen$)`) });
  const choice = page.getByRole('combobox', { name: `${filter} filtern` });
  await trigger.click();
  await choice.click();
  await page.getByRole('option', { name: option, exact: true }).click();
  await pressKey(page, 'Escape', { into: choice });
  await expect(choice).toHaveCount(0);
}

export async function chooseDocumentLinkFilter(page: Page, filter: DocumentLibraryLinkFilter): Promise<void> {
  await chooseDocumentFilter(page, 'Verknüpfung', LINK_FILTER_LABELS[filter]);
}

export async function chooseDocumentCategoryFilter(page: Page, category: DocumentCategory): Promise<void> {
  await chooseDocumentFilter(page, 'Kategorie', DOCUMENT_CATEGORY_LABELS[category]);
}

export function documentFileActionsButton(page: Page, fileName: string): Locator {
  return page.getByRole('button', { name: `Dateiaktionen für ${fileName} öffnen` });
}

/** One item of the open file action menu. */
export function documentFileActionItem(page: Page, action: DocumentFileAction): Locator {
  return page.getByRole('menuitem', { name: FILE_ACTION_LABELS[action], exact: true });
}

/** A document dialog as an open layer, named by its title. */
export function documentDialogLayer(page: Page, dialog: DocumentDialog): Locator {
  return page.getByRole('dialog', { name: DIALOG_TITLES[dialog], exact: true });
}

/** A document confirmation as an open layer, named by its title. */
export function documentAlertLayer(page: Page, alert: keyof typeof ALERT_TITLES): Locator {
  return page.getByRole('alertdialog', { name: ALERT_TITLES[alert], exact: true });
}

/** The viewer dialog of one file as an open layer; its title is the file name. */
export function documentViewerLayer(page: Page, fileName: string): Locator {
  return page.getByRole('dialog', { name: fileName, exact: true });
}

/** The contextual frame's „Verknüpfen“ button. */
export function documentsRegionAttachButton(region: Locator): Locator {
  return region.getByRole('button', { name: CONTEXTUAL_ACTIONS.attach, exact: true });
}

/** The action menu button of the document row that shows this file in the contextual frame. */
export function contextualDocumentActionsButton(region: Locator, fileName: string): Locator {
  return confirmed(region.locator('[data-row-id]').filter({ hasText: fileName })).getByRole('button', {
    name: CONTEXTUAL_ACTIONS.rowMenu,
    exact: true,
  });
}

/** One item of the open contextual row menu. */
export function contextualDocumentActionItem(page: Page, action: 'rename' | 'trash'): Locator {
  return page.getByRole('menuitem', { name: CONTEXTUAL_ACTIONS[action], exact: true });
}

/** Opens the file's action menu and chooses the action. */
export async function chooseDocumentFileAction(
  page: Page,
  fileName: string,
  action: DocumentFileAction,
): Promise<void> {
  await documentFileActionsButton(page, fileName).click();
  await page.getByRole('menuitem', { name: FILE_ACTION_LABELS[action] }).click();
}

/** Confirms the delete or permanent-delete alert dialog. */
export async function confirmDocumentDeletion(page: Page, kind: keyof typeof CONFIRM_LABELS): Promise<void> {
  await page.getByRole('alertdialog').getByRole('button', { name: CONFIRM_LABELS[kind] }).click();
}

export function documentDialog(page: Page, dialog: DocumentDialog): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: DIALOG_TITLES[dialog] }),
  });
}

/** The viewer dialog of one file; its heading is the file name. */
export function documentViewer(page: Page, fileName: string): Locator {
  return page.getByRole('dialog').filter({
    has: page.getByRole('heading', { name: fileName }),
  });
}

export function documentViewerImage(viewer: Locator, fileName: string): Locator {
  return viewer.getByRole('img', { name: fileName });
}

/** The viewer shows the file's image decoded: a broken image is visible too, but has no width. */
export async function expectDocumentImageShown(viewer: Locator, fileName: string): Promise<void> {
  const image = confirmed(documentViewerImage(viewer, fileName));
  await expect(image).toBeVisible();
  await expect
    .poll(
      () => image.evaluate((element) => element instanceof HTMLImageElement && element.naturalWidth > 0),
      {
        message: `The viewer decoded the image of ${fileName}`,
      },
    )
    .toBe(true);
}

/** The upload dialog lists a file over the size limit as refused for its size. */
export async function expectOversizedUploadRefused(dialog: Locator): Promise<void> {
  await expect(dialog.getByRole('list', { name: 'Dateien', exact: true })).toContainText(
    'Die Datei ist größer als 50 MB.',
  );
}

/** The embedded PDF frame; its title is the file name. */
export function documentViewerPdfFrame(viewer: Locator, fileName: string): Locator {
  return viewer.getByTitle(fileName);
}

/** The first visible occurrence of a file or folder name; responsive views render names twice. */
export function visibleDocumentName(scope: Page | Locator, name: string): Locator {
  return visibleText(scope, name);
}

/** Every DOM occurrence of a file name, hidden responsive copies included; for absence checks. */
export function documentNameInDom(page: Page, name: string): Locator {
  return textInDom(page, name);
}

const WORK_FOLDER_COPY = {
  openJob: 'Zum Auftrag',
  expandJob: 'Auftrag aufklappen',
} as const;

/** The pagination of the library's work folders; the pager is named „Dokumente“. */
export function documentLibraryPager(page: Page): Locator {
  return listPager(page, LIBRARY.title);
}

/** The library's folder row of one job, by its exact title. */
export function documentWorkRow(page: Page, jobTitle: string): Locator {
  return confirmed(
    page
      .getByRole('main')
      .getByRole('row')
      .filter({ has: page.getByText(jobTitle, { exact: true }) }),
  );
}

export function documentWorkRowJobLink(row: Locator): Locator {
  return row.getByRole('link', { name: WORK_FOLDER_COPY.openJob, exact: true });
}

export function documentWorkRowExpandButton(row: Locator): Locator {
  return row.getByRole('button', { name: WORK_FOLDER_COPY.expandJob, exact: true });
}

/** The table rows of the library's „Alle Dateien“ view that show the file. */
export function documentTableRows(page: Page, fileName: string): Locator {
  return confirmed(page.getByRole('row').filter({ hasText: fileName }));
}

/** The button that opens a file in the contextual frame; its name starts with the file name. */
export function documentOpenButton(scope: Page | Locator, fileName: string): Locator {
  return scope.getByRole('button', { name: new RegExp(escapeRegExp(fileName)) });
}

/** Waits for the file name within the live envelope, then once after a reload. */
export async function expectDocumentVisibleAfterSave(page: Page, fileName: string): Promise<void> {
  await expectVisibleAfterSave(page, fileName);
}

export function documentViewerNewTabLink(viewer: Locator): Locator {
  return viewer.getByRole('link', { name: VIEWER.newTab });
}

export function documentViewerDownloadButton(viewer: Locator): Locator {
  return viewer.getByRole('button', { name: VIEWER.download });
}

/** Creates a folder through the open „Ordner erstellen“ dialog. */
export async function createDocumentFolder(page: Page, folderName: string): Promise<void> {
  const dialog = documentDialog(page, 'createFolder');
  await dialog.getByPlaceholder('Ordnername').fill(folderName);
  await dialog.getByRole('button', { name: SHARED_COPY.action.create }).click();
  await expect(dialog).toHaveCount(0);
}

/** Picks one record in the link dialog: switches to the target's tab, searches, chooses the match. */
export async function pickDocumentLinkTarget(
  linkDialog: Locator,
  target: DocumentLinkTarget,
  query: string,
  optionText: string,
): Promise<void> {
  const { tab, search } = LINK_TARGETS[target];
  if (tab) await linkDialog.getByRole('button', { name: tab }).click();
  await linkDialog.getByPlaceholder(search).fill(query);
  await linkDialog.getByRole('button').filter({ hasText: optionText }).click();
}

/** Chooses the destination folder in the copy or move dialog and submits it. */
export async function submitDocumentDestination(
  page: Page,
  mode: 'copy' | 'move',
  folderName: string,
): Promise<void> {
  const dialog = documentDialog(page, mode);
  await dialog.getByRole('button', { name: folderName }).click();
  await dialog.getByRole('button', { name: DESTINATION_SUBMIT_LABELS[mode] }).click();
  await expect(dialog).toHaveCount(0);
}

export function documentCategorySelect(details: Locator): Locator {
  return details.getByRole('combobox', { name: DETAILS.category });
}

export function documentNewVersionButton(details: Locator): Locator {
  return details.getByRole('button', { name: DETAILS.newVersion });
}

/** The hidden file input behind „Neue Version“ in the details dialog. */
export function documentNewVersionInput(details: Locator): Locator {
  return details.locator('input[type="file"]');
}

export function documentCurrentVersion(details: Locator, versionNumber: number): Locator {
  return details.getByText(`${DETAILS.currentVersion} ${versionNumber}`);
}

export function documentAuditEvent(details: Locator, event: keyof typeof AUDIT_EVENT_LABELS): Locator {
  return confirmed(details.getByText(AUDIT_EVENT_LABELS[event], { exact: true }));
}

export function documentCategoryLabel(category: DocumentCategory): string {
  return DOCUMENT_CATEGORY_LABELS[category];
}

/** Chooses a category in the details dialog's category select. */
export async function chooseDocumentCategory(details: Locator, category: DocumentCategory): Promise<void> {
  await documentCategorySelect(details).click();
  await details.page().getByRole('option', { name: DOCUMENT_CATEGORY_LABELS[category], exact: true }).click();
}

export function documentUploadTotalProgress(page: Page): Locator {
  return page.getByRole('progressbar', { name: UPLOAD.totalProgress });
}

function uploadCompletedCopy(done: number, total: number): string {
  return `${done} von ${total} abgeschlossen`;
}

/** The upload dialog's completion counter, e.g. „1 von 1 abgeschlossen“. */
export function documentUploadCompleted(page: Page, done: number, total: number): Locator {
  return visibleText(page, uploadCompletedCopy(done, total));
}

/** A visible success message of a document action. */
export function documentMessage(page: Page, message: keyof typeof DOCUMENT_MESSAGES): Locator {
  return visibleText(page, DOCUMENT_MESSAGES[message]);
}

// Uploads into the "Dokumente & Bilder" section of the page currently open.
// Shared by the job-page and request-page upload steps.
export async function uploadIntoDocumentsSection(
  page: Page,
  filePath: string,
  expectedFileName: string,
  options?: { enclosingDialog?: Locator },
): Promise<void> {
  const documentsContainer = options?.enclosingDialog ?? page.getByRole('main');
  const section = documentsRegion(documentsContainer);
  await expect(section).toHaveCount(1);
  await expect(section).toBeVisible();
  const upload = documentsRegionUploadInput(section);
  // Handing over files asks for no enabled input, unlike the upload button a person presses.
  await expect(upload).toBeEnabled();
  await upload.setInputFiles(filePath);
  const uploadDialog = documentDialog(page, 'upload');

  // Direct-to-R2 upload dialog: the dialog closes itself 650 ms after a fully
  // successful upload, so the completion counter is a transient flash on a
  // fast backend under load (missed once in the Stage B campaign, incident
  // 2026-08-28T184856310Z-a28019). Completion is either the counter or the
  // self-close; a failed upload keeps the dialog open, and the error check
  // plus the persisted file-name assertion below stay strict.
  let uploadDialogSeen = false;
  await expect
    .poll(
      async () => {
        if (await uploadDialog.getByText(uploadCompletedCopy(1, 1)).isVisible()) {
          return 'complete';
        }
        const dialogOpen = (await uploadDialog.count()) > 0;
        if (dialogOpen) {
          uploadDialogSeen = true;
          return 'uploading';
        }
        return uploadDialogSeen ? 'closed' : 'starting';
      },
      { timeout: DOCUMENT_UPLOAD_TIMEOUT_MS },
    )
    .toMatch(/^(complete|closed)$/);
  await expect(page.getByText(SHARED_COPY.upload.failed)).toHaveCount(0);

  // The complete dialog closes itself. It must be gone before asserting, so the
  // file name match can only come from the documents section itself, not from
  // the dialog's row list.
  await expect(uploadDialog).toHaveCount(0, { timeout: 10_000 });

  const persistedFile = options?.enclosingDialog
    ? options.enclosingDialog.getByText(expectedFileName).filter({ visible: true }).first()
    : visibleText(page, expectedFileName);
  await expect(persistedFile).toBeVisible();
}

export async function uploadDocumentOnJobPage(
  page: Page,
  jobNumber: string,
  filePath: string,
  expectedFileName: string,
): Promise<void> {
  await page.goto(`/auftraege/${jobNumber}`);
  await uploadIntoDocumentsSection(page, filePath, expectedFileName);
}
