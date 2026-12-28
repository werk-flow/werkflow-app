'use client';

import { useState } from 'react';

import { useServerAction } from '@/hooks/use-server-action';
import { createDocumentFolder } from '@/lib/documents/folder-actions';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

export const FOLDER_NAME_INPUT_ID = 'document-folder-name';
const FOLDER_NAME_REQUIRED_MESSAGE = 'Bitte gib einen Ordnernamen ein.';

export type DocumentFolderCreation = ReturnType<typeof useDocumentFolderCreation>;

/**
 * State and submit of the „Ordner erstellen" dialog. The parent folder is the
 * current folder unless the dialog was opened for another one (the move/copy
 * dialog creates folders where the user is browsing).
 */
export function useDocumentFolderCreation({
  organizationId,
  currentFolderId,
  isTrashView,
}: {
  organizationId: string;
  currentFolderId: string | null;
  isTrashView: boolean;
}) {
  const createFolder = useServerAction(createDocumentFolder);
  const [target, setTarget] = useState<{
    parentFolderId: string | null;
    expectedOrganizationId: string;
  } | null>(null);
  const [folderName, setFolderName] = useState('');
  const [folderError, setFolderError] = useState<string | null>(null);

  function handleCreateFolder() {
    if (isTrashView || !target) return;
    const name = folderName.trim();
    if (!name) {
      setFolderError(FOLDER_NAME_REQUIRED_MESSAGE);
      focusFirstInvalidField({ [FOLDER_NAME_INPUT_ID]: FOLDER_NAME_REQUIRED_MESSAGE });
      return;
    }
    const folderFailure = 'Der Ordner konnte nicht erstellt werden.';
    setFolderError(null);
    void createFolder
      .run({ name, ...target })
      .then((result) => {
        if (!result.success) {
          setFolderError(
            result.error === 'organization_changed'
              ? 'Inzwischen ist eine andere Organisation aktiv. Lade die Seite neu.'
              : folderFailure,
          );
          return;
        }
        setFolderName('');
        setTarget(null);
      })
      .catch(() => setFolderError(folderFailure));
  }

  function openCreateFolderDialog(parentFolderId: string | null = currentFolderId) {
    setTarget({ parentFolderId, expectedOrganizationId: organizationId });
    setFolderName('');
    setFolderError(null);
  }

  function handleFolderDialogOpenChange(open: boolean) {
    if (open) return;
    setTarget(null);
    setFolderName('');
    setFolderError(null);
  }

  function cancelFolderDialog() {
    handleFolderDialogOpenChange(false);
  }

  return {
    folderDialogOpen: target !== null,
    folderName,
    setFolderName,
    folderError,
    isCreatePending: createFolder.isPending,
    handleCreateFolder,
    openCreateFolderDialog,
    handleFolderDialogOpenChange,
    cancelFolderDialog,
  };
}
