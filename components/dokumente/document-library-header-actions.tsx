'use client';

import type { ReactElement } from 'react';
import { Folder, FolderPlus, Upload } from 'lucide-react';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { DocumentLibrary } from './use-document-library';

/** What „Hochladen oder Erstellen“ offers, in the header and above the phone's clock. */
export function DocumentLibraryCreateMenu({
  trigger,
  library: { navigation, folderCreation, upload },
  currentFolderId,
}: {
  trigger: ReactElement;
  library: DocumentLibrary;
  currentFolderId: string | null;
}): ReactElement {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {navigation.visibleView === 'folders' && (
          <>
            <DropdownMenuItem onClick={() => folderCreation.openCreateFolderDialog(currentFolderId)}>
              <FolderPlus className="size-4" />
              Neuer Ordner
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onClick={() => upload.fileInputRef.current?.click()}>
          <Upload className="size-4" />
          Dateien hochladen
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => upload.folderInputRef.current?.click()}>
          <Folder className="size-4" />
          Ordner hochladen
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The file and folder choice the menu opens. It is mounted once, whichever trigger shows. */
export function DocumentLibraryPickers({
  fileInputRef,
  folderInputRef,
  handleUpload,
  handleFolderInput,
}: Pick<
  DocumentLibrary['upload'],
  'fileInputRef' | 'folderInputRef' | 'handleUpload' | 'handleFolderInput'
>): ReactElement {
  return (
    <>
      <input
        ref={folderInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => handleFolderInput(event.target.files)}
        {...{ webkitdirectory: '', directory: '' }}
      />
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(event) => handleUpload(event.target.files)}
      />
    </>
  );
}
