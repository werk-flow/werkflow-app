import type { FileChooser, Locator } from '@playwright/test';
import { DOCUMENT_MAX_FILE_SIZE_BYTES } from '../../../../lib/documents/types';
import type { DialogOpenerId } from '../../../../lib/testing/selection/dialog-inventory';
import { seedStoredImageDocument } from '../../../golden/support/db/documents';
import {
  contextualDocumentActionItem,
  contextualDocumentActionsButton,
  documentAlertLayer,
  documentDialogLayer,
  documentFileActionItem,
  documentFileActionsButton,
  documentLibraryCreateMenu,
  documentLibraryNewFolderItem,
  documentLibraryUploadFilesItem,
  documentsRegion,
  documentsRegionAttachButton,
  documentViewerLayer,
  expectDocumentImageShown,
  expectOversizedUploadRefused,
} from '../../../golden/support/steps/documents';
import { pressKey } from '../../../golden/support/steps/interaction';
import type { TestWorld } from '../../../golden/support/world';
import type { DialogOpener } from '../dialog-opener';
import { prepareLayoutDetails } from '../layout-fixtures';
import { surfaceFixture, type SurfaceContext } from '../surface-fixtures';

type LibraryFileAction = Parameters<typeof documentFileActionItem>[1];

// The layer and focus lookups get no world, so the name is constant; each
// audit world is its own organization, which keeps it unique.
const AUDIT_DOCUMENT_NAME = 'Foto Heizungsraum Technikraum.png';

/**
 * One stored PNG at the library root, linked to the layout job: the library
 * lists it, the job's „Dokumente & Bilder“ frame lists it and the viewer
 * renders it as an image.
 */
async function seedAuditDocument(world: TestWorld): Promise<void> {
  const details = await prepareLayoutDetails(world);
  await surfaceFixture(world, 'documents.image', () =>
    seedStoredImageDocument({
      orgId: world.orgId,
      actorId: world.users.admin.id,
      displayName: AUDIT_DOCUMENT_NAME,
      jobId: details.jobId,
    }),
  );
}

/** Opens the file's action menu in the library and returns the item that opens the dialog. */
async function libraryFileAction(
  { page, world }: SurfaceContext,
  action: LibraryFileAction,
): Promise<Locator> {
  await seedAuditDocument(world);
  await page.reload();
  // The menu opens from the keyboard: a mouse click opens a Radix menu on
  // press, and an item that renders under the pointer is chosen on release
  // (the phone card's menu chose "Löschen", 2026-10-23).
  await pressKey(page, 'Enter', { into: documentFileActionsButton(page, AUDIT_DOCUMENT_NAME) });
  return documentFileActionItem(page, action);
}

function libraryFileActionsButton({ page }: SurfaceContext): Locator {
  return documentFileActionsButton(page, AUDIT_DOCUMENT_NAME);
}

/** Opens the document row's menu in the job's „Dokumente & Bilder“ frame. */
async function contextualRowAction(
  { page, world }: SurfaceContext,
  action: Parameters<typeof contextualDocumentActionItem>[1],
): Promise<Locator> {
  await seedAuditDocument(world);
  await page.reload();
  await contextualRowActionsButton({ page }).click();
  return contextualDocumentActionItem(page, action);
}

function contextualRowActionsButton({ page }: Pick<SurfaceContext, 'page'>): Locator {
  return contextualDocumentActionsButton(documentsRegion(page.getByRole('main')), AUDIT_DOCUMENT_NAME);
}

/**
 * Chooses a file one byte over the upload limit. The upload dialog refuses it
 * in the browser before any request, so the dialog stays open and nothing is
 * saved; a file within the limit would upload and close the dialog by itself.
 * The page builds the file: captures render in a remote browser, and sending it
 * 50 MiB took seconds of the time the dialog has to open.
 */
async function chooseOversizedFile(chooser: FileChooser, world: TestWorld): Promise<void> {
  await chooser.element().evaluate(
    (input, { name, size }) => {
      if (!(input instanceof HTMLInputElement)) throw new Error('The file chooser has no file input.');
      const chosen = new DataTransfer();
      chosen.items.add(new File([new Uint8Array(size)], name, { type: 'application/pdf' }));
      input.files = chosen.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    },
    { name: `Aufmass-Gesamtplan-${world.runId}.pdf`, size: DOCUMENT_MAX_FILE_SIZE_BYTES + 1 },
  );
}

export const DOCUMENTS_OPENERS = {
  'documents.attach': {
    trigger: async ({ page, world }) => {
      await seedAuditDocument(world);
      await page.reload();
      return documentsRegionAttachButton(documentsRegion(page.getByRole('main')));
    },
    layer: (page) => documentDialogLayer(page, 'attach'),
  },
  'documents.contextual-delete': {
    trigger: (context) => contextualRowAction(context, 'trash'),
    layer: (page) => documentAlertLayer(page, 'contextualTrash'),
    returnFocus: contextualRowActionsButton,
  },
  'documents.contextual-rename': {
    trigger: (context) => contextualRowAction(context, 'rename'),
    layer: (page) => documentDialogLayer(page, 'rename'),
    returnFocus: contextualRowActionsButton,
  },
  'documents.confirm': {
    // „Löschen“ asks before the file moves to the trash; the audit never confirms.
    trigger: (context) => libraryFileAction(context, 'delete'),
    layer: (page) => documentAlertLayer(page, 'trash'),
    returnFocus: libraryFileActionsButton,
  },
  'documents.create-folder': {
    trigger: async ({ page }) => {
      await documentLibraryCreateMenu(page).click();
      return documentLibraryNewFolderItem(page);
    },
    layer: (page) => documentDialogLayer(page, 'createFolder'),
    returnFocus: ({ page }) => documentLibraryCreateMenu(page),
  },
  'documents.details': {
    trigger: (context) => libraryFileAction(context, 'details'),
    layer: (page) => documentDialogLayer(page, 'details'),
    returnFocus: libraryFileActionsButton,
  },
  'documents.link': {
    trigger: (context) => libraryFileAction(context, 'manageLinks'),
    layer: (page) => documentDialogLayer(page, 'manageLinks'),
    returnFocus: libraryFileActionsButton,
  },
  'documents.move': {
    trigger: (context) => libraryFileAction(context, 'move'),
    layer: (page) => documentDialogLayer(page, 'move'),
    returnFocus: libraryFileActionsButton,
  },
  'documents.rename': {
    trigger: (context) => libraryFileAction(context, 'rename'),
    layer: (page) => documentDialogLayer(page, 'rename'),
    returnFocus: libraryFileActionsButton,
  },
  'documents.upload': {
    trigger: async ({ page, world }) => {
      // „Dateien hochladen“ clicks the hidden file input; the chooser receives the file.
      page.once('filechooser', (chooser) => void chooseOversizedFile(chooser, world));
      await documentLibraryCreateMenu(page).click();
      return documentLibraryUploadFilesItem(page);
    },
    layer: (page) => documentDialogLayer(page, 'upload'),
    prepareLayer: expectOversizedUploadRefused,
    returnFocus: ({ page }) => documentLibraryCreateMenu(page),
  },
  'documents.viewer': {
    trigger: (context) => libraryFileAction(context, 'open'),
    layer: (page) => documentViewerLayer(page, AUDIT_DOCUMENT_NAME),
    // The image loads after the viewer's skeleton is gone, with no busy signal.
    prepareLayer: (layer) => expectDocumentImageShown(layer, AUDIT_DOCUMENT_NAME),
    returnFocus: libraryFileActionsButton,
  },
} satisfies Partial<Record<DialogOpenerId, DialogOpener>>;
