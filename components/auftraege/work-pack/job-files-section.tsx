'use client';

import { Camera, Upload } from 'lucide-react';
import { useRef, useState, type ReactElement } from 'react';

import { jobSectionHeading } from '@/components/auftraege/shared/job-section-heading';
import { PhotoGrid } from '@/components/shared/photo-grid';
import { EmptyState } from '@/components/ui/empty-state';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { JobInstructionItemWithDetails } from '@/lib/jobs/types';
import { cn } from '@/lib/utils';
import { ContextualDocumentsEmptyState } from '@/components/dokumente/contextual-documents-empty-state';
import {
  ContextualDocumentList,
  documentDialogIntent,
  documentFacts,
  documentFocus,
  DocumentReadDialogs,
  isPhoto,
  useDocumentDialogWaits,
} from '@/components/dokumente/contextual-documents-section';
import {
  useContextualDocumentsSectionState,
  type ContextualDocumentsSectionState,
} from '@/components/dokumente/contextual-documents-section-state';
import { DocumentFileInput } from '@/components/dokumente/contextual-documents-toolbar';

type FileListInput = {
  section: ContextualDocumentsSectionState;
  documents: OrganizationDocument[];
  canUpload: boolean;
  isRowBusy: (documentId: string) => boolean;
};

/** A phone's file ending says nothing on a tile. „Bad 1.01“ is no ending but a name the office gave. */
const PHOTO_ENDING = /(?<=.)\.(?:avif|bmp|gif|hei[cf]|jpe?g|png|webp)$/i;

function photoTiles({ section, documents, canUpload, isRowBusy }: FileListInput): ReactElement {
  if (documents.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Fotos vorhanden."
        reason="Hier hat noch niemand ein Foto abgelegt."
        nextStep={
          canUpload ? 'Nimm über „Foto“ das erste auf.' : 'Sobald Fotos vorhanden sind, erscheinen sie hier.'
        }
      />
    );
  const photos = documents.map((photo, index) => ({
    id: photo.id,
    label: photo.displayName.replace(PHOTO_ENDING, ''),
    name: `${photo.displayName}, ${documentFacts(photo)}`,
    pending: isRowBusy(photo.id),
    onOpen: () => section.setViewerDocument(photo),
    ...documentFocus(documents, index),
  }));
  return <PhotoGrid photos={photos} />;
}

function otherFiles({ section, documents, canUpload, isRowBusy }: FileListInput): ReactElement {
  return documents.length === 0 ? (
    <ContextualDocumentsEmptyState canUpload={canUpload} canAttach={false} context={section.context} />
  ) : (
    <ContextualDocumentList documents={documents} isBusy={isRowBusy} rowProps={section.rowProps} />
  );
}

type JobFilesSectionProps = {
  jobId: string;
  documents: OrganizationDocument[];
  /** What the steps of the job ask for, or null when they could not be read. */
  evidenceRequirements: JobInstructionItemWithDetails['evidenceRequirements'] | null;
  /** The work is closed: its files stay readable, and no new one is taken. */
  readOnly: boolean;
};

/**
 * How many of the photos the office asked for are there. A job that asks for none counts its photos,
 * and unread steps give no count: a plain number would say that none are asked for.
 */
function photoCount(requirements: JobFilesSectionProps['evidenceRequirements'], photos: number) {
  if (!requirements) return '';
  const asked = requirements.filter((requirement) => requirement.documentCategory === 'photo');
  if (asked.length === 0) return photos;
  return `${asked.filter((requirement) => requirement.fulfillment).length} von ${asked.length}`;
}

/**
 * The files of a job as the field worker needs them: the photos as tiles with the camera beside them,
 * then every other file. Both buttons lead to the same upload dialog.
 */
export function JobFilesSection({
  jobId,
  documents,
  evidenceRequirements,
  readOnly,
}: JobFilesSectionProps): ReactElement {
  const canUpload = !readOnly;
  const documentTarget = { kind: 'job', jobId } as const;
  const section = useContextualDocumentsSectionState({
    documents,
    jobDocumentGroups: [],
    documentTarget,
    canUpload,
    canManage: false,
    keepUploadedDocumentsVisible: true,
  });
  const { displayedDocuments, uploads } = section;
  const { uploadWaiting, isRowBusy } = useDocumentDialogWaits(section);
  const photos = displayedDocuments.filter(isPhoto);
  const others = displayedDocuments.filter((document) => !isPhoto(document));

  const { camera, picker } = useFileChoosers(uploads, uploadWaiting);

  return (
    <div
      role="region"
      aria-label="Dokumente & Bilder"
      data-testid="contextual-documents-section"
      className={cn('grid min-w-0 gap-6 rounded-lg transition-colors', section.isDragActive && 'bg-panel')}
      onDragOver={section.handleDragOver}
      onDragLeave={() => section.setIsDragActive(false)}
      onDrop={section.handleDrop}
      {...documentDialogIntent({ canUpload, canManage: false, canAttach: false })}
    >
      <section aria-label="Fotos" className="min-w-0" data-focus-return="job-photos">
        {jobSectionHeading({
          title: 'Fotos',
          focusKey: 'job-photos',
          count: photoCount(evidenceRequirements, photos.length),
          action: canUpload ? { label: 'Foto', icon: Camera, ...camera.step } : undefined,
        })}
        {photoTiles({ section, documents: photos, canUpload, isRowBusy })}
      </section>
      <section aria-label="Dokumente" className="min-w-0" data-focus-return="job-documents">
        {jobSectionHeading({
          title: 'Dokumente',
          focusKey: 'job-documents',
          count: others.length,
          action: canUpload ? { label: 'Hochladen', icon: Upload, ...picker.step } : undefined,
        })}
        {otherFiles({ section, documents: others, canUpload, isRowBusy })}
      </section>
      {canUpload && camera.input}
      {canUpload && picker.input}
      <DocumentReadDialogs
        section={section}
        documentTarget={documentTarget}
        canManage={false}
        retryStale={undefined}
      />
    </div>
  );
}

function useFileChoosers(uploads: ContextualDocumentsSectionState['uploads'], uploadWaiting: boolean) {
  const cameraRef = useRef<HTMLInputElement>(null);
  // The button that shows the wait while the upload dialog downloads.
  const [chosenWith, setChosenWith] = useState<'camera' | 'files'>('files');
  /** One heading's button and the unseen file control behind it. */
  const chooser = (source: 'camera' | 'files') => {
    const inputRef = source === 'camera' ? cameraRef : uploads.fileInputRef;
    return {
      step: { pending: uploadWaiting && chosenWith === source, onClick: () => inputRef.current?.click() },
      input: (
        <DocumentFileInput
          camera={source === 'camera'}
          inputRef={inputRef}
          onFilesSelected={(files) => {
            setChosenWith(source);
            uploads.handleUpload(files);
          }}
        />
      ),
    };
  };
  return { camera: chooser('camera'), picker: chooser('files') };
}
