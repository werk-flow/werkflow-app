'use client';

import { oversizedMessage } from '@/lib/documents/format';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';

import { ErrorText } from '@/components/ui/error-text';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { createDocumentFolder } from '@/lib/documents/folder-actions';
import { usePendingTask } from '@/hooks/use-server-action';
import { uploadDocumentDirect } from '@/lib/documents/upload-client';
import {
  DOCUMENT_MAX_FILE_SIZE_BYTES,
  type DocumentUploadTarget,
  type OrganizationDocument,
} from '@/lib/documents/types';
import {
  DocumentUploadFooter,
  DocumentUploadProgress,
  DocumentUploadRowList,
  failedUploadRow,
  isRetryableUploadRow,
  summarizeUploadProgress,
  useLeavePageWarning,
  type DocumentUploadItem,
  type DocumentUploadRow,
} from './document-upload-rows';
import { useStaleRecordGuard, type RetryStale } from './stale-record-guard';

function getFolderSegments(relativePath?: string): string[] {
  if (!relativePath) return [];
  const parts = relativePath.split('/').filter(Boolean);
  return parts.length > 1 ? parts.slice(0, -1) : [];
}

async function ensureUploadTargetFolder(
  allowFolderCreation: boolean,
  target: DocumentUploadTarget,
  folderCache: Map<string, string | null>,
  relativePath?: string,
): Promise<string | null> {
  if (!allowFolderCreation || target.kind !== 'library') return target.folderId ?? null;

  const segments = getFolderSegments(relativePath);
  if (segments.length === 0) return target.folderId ?? null;

  let parentFolderId = target.folderId ?? null;
  let currentKey = '';

  for (const segment of segments) {
    currentKey = currentKey ? `${currentKey}/${segment}` : segment;
    if (folderCache.has(currentKey)) {
      parentFolderId = folderCache.get(currentKey) ?? null;
      continue;
    }

    const result = await createDocumentFolder({
      name: segment,
      expectedOrganizationId: target.expectedOrganizationId,
      parentFolderId,
    });

    if (!result.success) {
      throw new Error(result.error);
    }

    parentFolderId = result.folder.id;
    folderCache.set(currentKey, parentFolderId);
  }

  return parentFolderId;
}

type DocumentUploadDialogProps = {
  open: boolean;
  title: string;
  description: string;
  rows: DocumentUploadRow[];
  /** True while a file of the list is on its way. */
  isRunning: boolean;
  notice?: ReactNode;
  /** False while the record must be read again first: the notice offers that one step. */
  canRetry?: boolean;
  /** Sends the failed files again; the files that arrived stay as they are. */
  onRetry: () => void;
  /** Stops the running upload after the user confirmed that unfinished files are lost. */
  onCancel: () => void;
  onClose: () => void;
};

/**
 * The listed files of an upload with their progress. A failed file stays
 * listed with its reason until the user retries or closes. Closing or leaving
 * the page while files are on their way asks first.
 */
export function DocumentUploadDialog({
  open,
  title,
  description,
  rows,
  isRunning,
  notice,
  canRetry = true,
  onRetry,
  onCancel,
  onClose,
}: DocumentUploadDialogProps): ReactElement {
  const needsDecision = rows.some((row) => row.status === 'decision');
  const unfinished = isRunning ? (needsDecision ? 'mixed' : 'upload') : needsDecision ? 'decision' : null;
  const [confirming, setConfirming] = useState<typeof unfinished>(null);
  // An answer to the upload warning must never also discard a newly arrived decision.
  if (confirming && confirming !== unfinished) setConfirming(null);
  function requestClose() {
    if (unfinished) setConfirming(unfinished);
    else onClose();
  }
  const { completedCount, progressPercentage } = summarizeUploadProgress(rows);
  useLeavePageWarning(open && !!unfinished);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) requestClose();
      }}
      pending={isRunning}
    >
      <DialogContent size="2xl" dismissal={unfinished ? 'asks-itself' : undefined}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <DocumentUploadProgress
            completedCount={completedCount}
            totalCount={rows.length}
            progressPercentage={progressPercentage}
          />
          {notice}
          <DocumentUploadRowList rows={rows} />
          {confirming && (
            <ErrorText className="rounded-md border border-destructive-line bg-destructive-soft px-3 py-2">
              {isRunning && 'Dateien, die noch nicht hochgeladen sind, gehen verloren. '}
              {needsDecision &&
                'Rechnungen, über die du noch nicht entschieden hast, musst du erneut hochladen.'}
            </ErrorText>
          )}
        </div>

        <DocumentUploadFooter
          isRunning={isRunning}
          confirmingCancel={!!confirming}
          canRetry={canRetry && rows.some(isRetryableUploadRow)}
          onContinue={() => setConfirming(null)}
          onCancel={() => {
            setConfirming(null);
            if (isRunning) onCancel();
            else onClose();
          }}
          onRetry={onRetry}
          onClose={requestClose}
        />
      </DialogContent>
    </Dialog>
  );
}

function uploadItemsKey(items: DocumentUploadItem[]): string {
  return items
    .map((item) => `${item.id}:${item.file.name}:${item.file.size}:${item.file.lastModified}`)
    .join('|');
}

function initialUploadRows(items: DocumentUploadItem[]): DocumentUploadRow[] {
  return items.map((item) =>
    item.file.size > DOCUMENT_MAX_FILE_SIZE_BYTES
      ? { ...item, status: 'error', failure: 'too_large', transferred: null }
      : { ...item, status: 'queued', transferred: null },
  );
}

type UploadQueueOptions = {
  allowFolderCreation: boolean;
  target: DocumentUploadTarget;
  folderCache: Map<string, string | null>;
  signal: AbortSignal;
  updateRow: (id: string, update: Partial<DocumentUploadRow>) => void;
};

/**
 * Uploads the queued rows one after another and reports each row's state
 * through `updateRow`. A cancelled queue starts no further row and counts
 * each one it skipped as failed.
 */
async function uploadQueuedRows(
  queuedRows: DocumentUploadRow[],
  { allowFolderCreation, target, folderCache, signal, updateRow }: UploadQueueOptions,
) {
  let failures = 0;
  let organizationChanged = false;
  const uploadedDocuments: OrganizationDocument[] = [];

  function failRow(
    row: DocumentUploadRow,
    reason: NonNullable<DocumentUploadRow['failure']>,
    transferred = row.transferred,
  ) {
    failures++;
    organizationChanged = reason === 'organization_changed';
    const update = failedUploadRow(reason, transferred);
    // A previous registration may have committed even though its answer never arrived.
    if (organizationChanged && row.transferred) {
      update.failureText =
        'Die Organisation hat gewechselt. Prüfe in der ursprünglichen Organisation, ob die Datei schon gespeichert ist.';
    }
    updateRow(row.id, update);
  }

  for (const row of queuedRows) {
    if (row.status === 'error' || signal.aborted) {
      failures++;
      continue;
    }

    if (organizationChanged) {
      failRow(row, 'organization_changed');
      continue;
    }
    updateRow(row.id, { status: 'uploading', progress: 0 });

    let folderId: string | null;
    try {
      folderId = await ensureUploadTargetFolder(allowFolderCreation, target, folderCache, row.relativePath);
    } catch (error) {
      failRow(
        row,
        error instanceof Error && error.message === 'organization_changed'
          ? 'organization_changed'
          : 'folder_failed',
      );
      continue;
    }
    const outcome = await uploadDocumentDirect({
      file: row.file,
      target: { ...target, folderId },
      ...(row.category ? { category: row.category } : {}),
      transferred: row.transferred,
      onProgress: (fraction) => updateRow(row.id, { progress: fraction }),
      signal,
    });
    if (outcome.status === 'failed') {
      failRow(row, outcome.reason, outcome.transferred);
      continue;
    }

    if (outcome.saved) uploadedDocuments.push(outcome.saved);
    updateRow(row.id, { status: 'done', transferred: null });
  }

  return { failures, uploadedDocuments };
}

type DocumentBatchUploadDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  description?: string;
  /** Who else can open the files, for the office. */
  accessHint?: string | null;
  items: DocumentUploadItem[];
  target: DocumentUploadTarget;
  allowFolderCreation?: boolean;
  /** Set while the last read of the record failed: no failed file is sent again until this refresh lands. */
  retryStale?: RetryStale;
  /** Called after each run, also a retry or a cancelled one, with the files that are still missing. */
  onComplete: (failedCount: number, uploadedDocuments: OrganizationDocument[]) => void;
};

/** The rows a retry sends again, queued, and the listed failures it leaves alone. */
function planRetry(rows: DocumentUploadRow[]) {
  const nextRows = rows.map(
    (row): DocumentUploadRow =>
      isRetryableUploadRow(row) ? { ...row, status: 'queued', failure: undefined } : row,
  );
  const retryRows = nextRows.filter((row, index) => row !== rows[index]);
  return {
    nextRows,
    retryRows,
    settledFailures: nextRows.filter((row) => row.status === 'error').length,
  };
}

/** Closes the dialog shortly after a run saved every file, so the per-file success marks are seen. */
function useSuccessClose() {
  const closeTimeoutRef = useRef<number | null>(null);

  const clear = useCallback(() => {
    if (closeTimeoutRef.current === null) return;

    window.clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = null;
  }, []);

  useEffect(() => () => clear(), [clear]);

  function schedule(onClose: () => void) {
    clear();
    closeTimeoutRef.current = window.setTimeout(() => {
      closeTimeoutRef.current = null;
      onClose();
    }, 650);
  }

  return { clear, schedule };
}

function useDocumentUploadQueue(
  input: Required<
    Omit<DocumentBatchUploadDialogProps, 'title' | 'description' | 'accessHint' | 'retryStale'>
  >,
) {
  const { open, onOpenChange, items, target, allowFolderCreation, onComplete } = input;
  const { run: runUploadTask, isPending } = usePendingTask();
  const [rows, setRows] = useState<DocumentUploadRow[]>([]);
  const successClose = useSuccessClose();
  // The page can refresh under the open dialog. A retry belongs to the original batch.
  const [batch, setBatch] = useState<{ key: string; target: DocumentUploadTarget } | null>(null);
  const hasStarted = batch !== null;
  const abortRef = useRef<AbortController | null>(null);
  // Folders a dropped folder created, kept for a retry of the same batch.
  const folderCacheRef = useRef(new Map<string, string | null>());
  const itemsKey = useMemo(() => uploadItemsKey(items), [items]);

  function updateRow(id: string, update: Partial<DocumentUploadRow>) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...update } : row)));
  }

  /** Uploads `queuedRows`; `settledFailures` are the listed failures this run does not retry. */
  function runQueue(queuedRows: DocumentUploadRow[], settledFailures: number) {
    const controller = new AbortController();
    abortRef.current = controller;
    successClose.clear();

    void runUploadTask(async () => {
      const { failures, uploadedDocuments } = await uploadQueuedRows(queuedRows, {
        allowFolderCreation,
        target: batch?.target ?? target,
        folderCache: folderCacheRef.current,
        signal: controller.signal,
        updateRow,
      });

      onComplete(settledFailures + failures, uploadedDocuments);
      if (settledFailures + failures === 0 && !controller.signal.aborted) {
        successClose.schedule(() => handleOpenChange(false));
      }
    });
  }

  function handleStartUpload() {
    const initialRows = initialUploadRows(items);

    setRows(initialRows);
    setBatch({ key: itemsKey, target });
    folderCacheRef.current = new Map();
    runQueue(initialRows, 0);
  }

  function handleRetry() {
    const { retryRows, settledFailures, nextRows } = planRetry(rows);
    setRows(nextRows);
    runQueue(retryRows, settledFailures);
  }

  useEffect(() => {
    if (!open || hasStarted || isPending || items.length === 0) return;
    handleStartUpload();
    // handleStartUpload intentionally owns the mutable upload queue for this dialog.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rerunning on handleStartUpload's identity would restart the upload queue it owns
  }, [open, hasStarted, isPending, items.length, itemsKey]);

  const clearSuccessClose = successClose.clear;
  useEffect(() => {
    if (!open || isPending || items.length === 0) return;
    if (!batch || batch.key === itemsKey) return;

    setRows([]);
    setBatch(null);
    clearSuccessClose();
  }, [clearSuccessClose, batch, isPending, items.length, itemsKey, open]);

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      successClose.clear();
      setRows([]);
      setBatch(null);
    }
    onOpenChange(nextOpen);
  }

  const isComplete = hasStarted && rows.every((row) => row.status === 'done' || row.status === 'error');
  return {
    rows: hasStarted ? rows : initialUploadRows(items),
    isRunning: isPending && !isComplete,
    hasStarted,
    handleRetry,
    handleCancel: () => {
      abortRef.current?.abort();
      handleOpenChange(false);
    },
    handleOpenChange,
  };
}

/** The upload of chosen or dropped files into the library or onto a record. */
export function DocumentBatchUploadDialog({
  title = 'Dateien hochladen',
  description = 'Die Dateien werden automatisch hochgeladen.',
  accessHint,
  allowFolderCreation = false,
  retryStale,
  ...props
}: DocumentBatchUploadDialogProps): ReactElement {
  const queue = useDocumentUploadQueue({ ...props, allowFolderCreation });
  const guard = useStaleRecordGuard(retryStale, queue.handleRetry, 'Deine Auswahl bleibt erhalten.');
  const oversizedCount = props.items.filter((item) => item.file.size > DOCUMENT_MAX_FILE_SIZE_BYTES).length;

  return (
    <DocumentUploadDialog
      open={props.open}
      title={title}
      description={accessHint ? `${description} ${accessHint}` : description}
      rows={queue.rows}
      isRunning={queue.isRunning}
      notice={
        <>
          {oversizedCount > 0 && !queue.hasStarted && (
            <ErrorText className="rounded-md border border-destructive-line bg-destructive-soft px-3 py-2">
              {oversizedMessage(oversizedCount)}
            </ErrorText>
          )}
          {!queue.isRunning && queue.rows.some(isRetryableUploadRow) && guard.feedback}
        </>
      }
      canRetry={!retryStale}
      onRetry={guard.onWrite}
      onCancel={queue.handleCancel}
      onClose={() => queue.handleOpenChange(false)}
    />
  );
}
