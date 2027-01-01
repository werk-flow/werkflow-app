'use client';

import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import type { ReadFailure } from '@/hooks/use-client-read';
import type { OrganizationDocument } from '@/lib/documents/types';
import type { WorkArtifactTimeSourceOption } from '@/lib/work-artifacts/types';
import type { WorkArtifactCustomerActions } from './use-work-artifact-customer-actions';
import type { WorkArtifactEditor } from './use-work-artifact-editor';
import type { WorkArtifactLinks } from './use-work-artifact-links';
import type { WorkArtifactReviewActions } from './use-work-artifact-review-actions';
import { WorkArtifactActionPanel } from './work-artifact-action-panel';
import type { WorkArtifactEvidenceRequirement } from './work-artifact-content';
import { ArtifactForm } from './work-artifact-form';

/** The hint that someone else saved a newer version while the dialog is open. */
export function WorkArtifactRemoteUpdateHint({
  editor,
  remoteVersions,
  onRemoteUpdateHandled,
}: {
  editor: WorkArtifactEditor;
  remoteVersions: Record<string, number>;
  onRemoteUpdateHandled: () => void;
}) {
  const { detail, anyBusy, load } = editor;
  const remoteVersion = detail ? remoteVersions[detail.id] : undefined;
  const hasRemoteUpdate = detail !== null && remoteVersion !== undefined && remoteVersion > detail.version;
  if (!hasRemoteUpdate || !detail) return null;
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border bg-panel p-3 text-sm">
      <p>Dieser Arbeitsnachweis wurde zwischenzeitlich geändert.</p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={anyBusy}
        onClick={() => {
          // The editor shows the reload until the current version arrives.
          void load(detail.id);
          onRemoteUpdateHandled();
        }}
      >
        Aktualisieren
      </Button>
    </div>
  );
}

export function WorkArtifactDialogSkeleton() {
  return (
    <div className="min-h-48 space-y-4" role="status" aria-busy="true">
      <span className="sr-only">Arbeitsnachweis wird geladen.</span>
      <div className="grid gap-4 sm:grid-cols-2">
        <Skeleton className="h-9 w-full" />
        <Skeleton className="h-9 w-full" />
      </div>
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/** The editable draft inside the dialog's form. */
export function WorkArtifactDraftForm({
  editor,
  instructionOptions,
  keeper,
}: {
  editor: WorkArtifactEditor;
  instructionOptions: Array<{ id: string; label: string }>;
  /** The draft keeper with the photos of a new job Arbeitsnachweis, once its code is loaded. */
  keeper: ReactNode;
}) {
  return (
    <div className="space-y-5">
      <ArtifactForm editor={editor} instructionOptions={instructionOptions} />
      {keeper}
    </div>
  );
}

/** The saved revision's action panel, the read failure with its retry, and the dialog's error. */
export function WorkArtifactDialogActions({
  editor,
  review,
  customer,
  links,
  readOnly,
  isManager,
  currentUserId,
  documents,
  documentsFailure = null,
  timeEntryOptions,
  evidenceRequirements,
}: {
  editor: WorkArtifactEditor;
  review: WorkArtifactReviewActions;
  customer: WorkArtifactCustomerActions;
  links: WorkArtifactLinks;
  readOnly: boolean;
  isManager: boolean;
  currentUserId: string;
  documents: OrganizationDocument[];
  documentsFailure?: ReadFailure | null;
  timeEntryOptions: WorkArtifactTimeSourceOption[];
  evidenceRequirements: WorkArtifactEvidenceRequirement[];
}) {
  const { detail, editing, currentRevision, error } = editor;
  return (
    <>
      {(!readOnly || detail?.leadReadOnly) &&
        !editing &&
        detail &&
        currentRevision &&
        detail.status !== 'voided' && (
          <WorkArtifactActionPanel
            detail={detail}
            currentRevision={currentRevision}
            editor={editor}
            review={review}
            customer={customer}
            links={links}
            isManager={isManager}
            currentUserId={currentUserId}
            documents={documents}
            documentsFailure={documentsFailure}
            timeEntryOptions={timeEntryOptions}
            evidenceRequirements={evidenceRequirements}
          />
        )}
      {/* A failed read offers its retry in place; the last-known detail stays visible. */}
      {editor.loadFailure && <SectionError failure={editor.loadFailure} />}
      <ErrorText>{error}</ErrorText>
    </>
  );
}
