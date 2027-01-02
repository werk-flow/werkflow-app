import type { ReactElement } from 'react';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { cn, formatGermanDate as formatDate } from '@/lib/utils';
import { formatFileSize } from '@/lib/documents/format';
import { DOCUMENT_CATEGORY_LABELS, type OrganizationDocument } from '@/lib/documents/types';
import { getUploaderName } from './document-library-file-labels';

// The web signature ticket enforces this original name and the phone sends it too. Display names can be numbered.
function isSignature(document: OrganizationDocument): boolean {
  return document.category === 'photo' && document.originalFileName === 'Unterschrift.png';
}

/** Apart from signatures, an image counts as a photo whatever category it was filed under. */
export function isPhoto(document: OrganizationDocument): boolean {
  return !isSignature(document) && (document.mimeType?.startsWith('image/') ?? false);
}

/** Category, size, date and links of a file, as its row and its photo tile's name say them. */
export function documentFacts(document: OrganizationDocument): string {
  const kind = isSignature(document) ? 'Unterschrift' : DOCUMENT_CATEGORY_LABELS[document.category];
  const links = document.links.length > 1 ? ` · ${document.links.length} Verknüpfungen` : '';
  return `${kind} · ${formatFileSize(document.sizeBytes)} · ${formatDate(document.updatedAt)}${links}`;
}

/**
 * A file's own focus key, and the key that takes the focus of its dialogs when the file is gone: the
 * next file's, or the one before the last. An only file has none, so its section's heading takes it.
 * A project can show one file twice, itself and under a job, so a job's group names its job.
 */
export function documentFocus(
  documents: OrganizationDocument[],
  index: number,
  jobId = '',
): Record<'focusKey' | 'focusReturn', string | undefined> {
  const keyOf = (document: OrganizationDocument | undefined) => document && `file:${jobId}:${document.id}`;
  return {
    focusKey: keyOf(documents[index]),
    focusReturn: keyOf(documents[index + 1] ?? documents[index - 1]),
  };
}

/**
 * The files of one job, or a project's own, with their photos together. Only files already visible there.
 * A single picture keeps its ordinary row. `indented` sets the whole group in instead of each row.
 */
export function filesWithPhotoGroup(
  documents: OrganizationDocument[],
  rows: (files: OrganizationDocument[], grouped?: boolean) => ReactElement,
  indented = false,
): ReactElement {
  const photos = documents.filter(isPhoto);
  const first = photos[0];
  if (!first || photos.length < 2) return rows(documents);
  const other = documents.filter((file) => !isPhoto(file));
  const date = formatDate(first.createdAt);
  const uploader = getUploaderName(first);
  const commonDate = photos.every((file) => formatDate(file.createdAt) === date);
  const commonUploader =
    uploader !== 'Unbekannt' &&
    photos.every((file) => file.uploadedBy === first.uploadedBy && getUploaderName(file) === uploader);
  const label = [photos.length + ' Fotos', commonDate && date, commonUploader && uploader]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className={cn('space-y-3', indented && 'py-3 pr-3 pl-8')}>
      <FormDisclosure label={label} defaultOpen>
        {rows(photos, true)}
      </FormDisclosure>
      {other.length > 0 && rows(other, true)}
    </div>
  );
}
