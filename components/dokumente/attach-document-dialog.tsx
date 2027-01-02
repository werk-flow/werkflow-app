'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { formatFileSize } from '@/lib/documents/format';
import { useState } from 'react';
import { Check, FileText } from 'lucide-react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { ListRow } from '@/components/ui/list-row';
import { Skeleton } from '@/components/ui/skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { SectionError } from '@/components/ui/section-error';
import { SearchInput } from '@/components/ui/search-input';
import { readInBackground } from '@/lib/data/background-read-client';
import { linkDocumentsToTarget } from '@/lib/documents/actions';
import type { OrganizationDocument } from '@/lib/documents/types';
import { cn } from '@/lib/utils';
import { useClientRead } from '@/hooks/use-client-read';
import { useServerAction } from '@/hooks/use-server-action';
import { useStaleRecordGuard, type RetryStale } from './stale-record-guard';
import { technicianAccessHint } from './technician-access-hint';

type AttachDocumentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetType:
    | 'job'
    | 'project'
    | 'client'
    | 'employee'
    | 'equipment'
    | 'service_case'
    | 'maintenance_coverage';
  targetId: string;
  targetLabel?: string | undefined;
  retryStale?: RetryStale;
  onAttached: (variant: 'success' | 'error', message: string) => void;
};

const TARGET_TYPE_LABELS: Record<AttachDocumentDialogProps['targetType'], string> = {
  job: 'Auftrag',
  project: 'Projekt',
  client: 'Kunde',
  employee: 'Mitarbeiter',
  equipment: 'Anlage',
  service_case: 'Servicefall',
  maintenance_coverage: 'Wartungsvertrag',
};

type AttachTargetType = AttachDocumentDialogProps['targetType'];

function linkTargetInput(targetType: AttachTargetType, targetId: string) {
  return {
    ...(targetType === 'job' ? { jobId: targetId } : {}),
    ...(targetType === 'project' ? { projectId: targetId } : {}),
    ...(targetType === 'client' ? { clientId: targetId } : {}),
    ...(targetType === 'employee' ? { employeeId: targetId } : {}),
    ...(targetType === 'equipment' ? { equipmentId: targetId } : {}),
    ...(targetType === 'service_case' ? { serviceCaseId: targetId } : {}),
    ...(targetType === 'maintenance_coverage' ? { maintenanceCoverageId: targetId } : {}),
  };
}

function attachedMessage(linkedCount: number) {
  return linkedCount === 1 ? 'Dokument wurde verknüpft.' : `${linkedCount} Dokumente wurden verknüpft.`;
}

function attachFailureMessage(linkedCount: number, failedCount: number) {
  return linkedCount > 0
    ? `${linkedCount} Dokument(e) verknüpft, ${failedCount} fehlgeschlagen.`
    : 'Die Dokumente konnten nicht verknüpft werden.';
}

type AttachableDocumentsInput = {
  open: boolean;
  targetType: AttachTargetType;
  targetId: string;
  searchQuery: string;
};

function useAttachableDocuments({ open, targetType, targetId, searchQuery }: AttachableDocumentsInput) {
  // The previous results stay listed while the next search runs.
  return useClientRead({
    read: (signal) =>
      readInBackground(
        'attachable-documents',
        { targetType, targetId, searchQuery, category: 'all' },
        signal,
      ),
    deps: [searchQuery, targetId, targetType],
    enabled: open,
    failureMessage: 'Dokumente konnten nicht geladen werden.',
    keepPreviousData: true,
  });
}

type AttachDocumentDialogStateInput = Omit<AttachDocumentDialogProps, 'targetLabel'>;

function useAttachDocumentDialogState({
  open,
  onOpenChange,
  targetType,
  targetId,
  onAttached,
}: AttachDocumentDialogStateInput) {
  const { run: runLinkDocuments, isPending } = useServerAction(linkDocumentsToTarget);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<Set<string>>(new Set());
  // Both failures render inside the dialog (feedback canon: the error sits at
  // the point of action and the dialog never closes on failure).
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachable = useAttachableDocuments({ open, targetType, targetId, searchQuery });
  const documents: OrganizationDocument[] = attachable.data?.documents ?? [];
  const hasMore = attachable.data?.hasMore ?? false;
  const listFailure = attachable.failure;

  function handleDialogOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setSearchQuery('');
      setSelectedDocumentIds(new Set());
      setAttachError(null);
    }
    onOpenChange(nextOpen);
  }

  function toggleDocument(documentId: string) {
    setAttachError(null);
    setSelectedDocumentIds((current) => {
      const next = new Set(current);
      if (next.has(documentId)) next.delete(documentId);
      else next.add(documentId);
      return next;
    });
  }

  function handleAttach() {
    if (selectedDocumentIds.size === 0) {
      setAttachError('Bitte wähle mindestens ein Dokument aus.');
      return;
    }
    setAttachError(null);

    void (async () => {
      const documentIds = [...selectedDocumentIds];
      let result: Awaited<ReturnType<typeof linkDocumentsToTarget>>;
      try {
        result = await runLinkDocuments({
          documentIds,
          ...linkTargetInput(targetType, targetId),
        });
      } catch {
        setAttachError('Die Dokumente konnten nicht verknüpft werden.');
        return;
      }

      if (result.success) {
        onAttached('success', attachedMessage(result.linkedCount));
        handleDialogOpenChange(false);
        return;
      }

      // Partial success stays open too: the linked documents are persisted
      // and reach the page through the Realtime refresh; the failed ones stay
      // selected so the user can retry or cancel.
      setAttachError(attachFailureMessage(result.linkedCount, result.failedCount));
    })();
  }

  return {
    isPending,
    searchQuery,
    setSearchQuery,
    selectedDocumentIds,
    attachError,
    documents,
    hasMore,
    loading: attachable.loading && !attachable.data,
    listFailure,
    handleDialogOpenChange,
    toggleDocument,
    handleAttach,
  };
}

type AttachableDocumentRowsProps = {
  documents: OrganizationDocument[];
  selectedDocumentIds: Set<string>;
  onToggle: (documentId: string) => void;
};

function AttachableDocumentRows({ documents, selectedDocumentIds, onToggle }: AttachableDocumentRowsProps) {
  return (
    <div className="divide-y">
      {documents.map((document) => {
        const isSelected = selectedDocumentIds.has(document.id);

        return (
          <PlainButton
            key={document.id}
            aria-pressed={isSelected}
            type="button"
            onClick={() => onToggle(document.id)}
            className={cn(
              'flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-hover',
              isSelected && 'bg-accent',
            )}
          >
            <FileText className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium wrap-anywhere">{document.displayName}</span>
              <span className="block text-xs text-muted-foreground">
                {formatFileSize(document.sizeBytes)}
                {document.links.length > 0 ? ` · ${document.links.length} Verknüpfung(en)` : ''}
              </span>
            </span>
            {isSelected && (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-control text-control-mark">
                <Check className="size-3.5" />
              </span>
            )}
          </PlainButton>
        );
      })}
    </div>
  );
}

function NoAttachableDocuments({
  searched,
  onClearSearch,
}: {
  searched: boolean;
  onClearSearch: () => void;
}) {
  const title = 'Keine verknüpfbaren Dokumente gefunden';
  return searched ? (
    <EmptyState
      className="px-3"
      title={title}
      reason="Zu deiner Suche passt kein Dokument, das hier noch nicht verknüpft ist."
      resetLabel="Suche leeren"
      onReset={onClearSearch}
    />
  ) : (
    <EmptyState
      className="px-3"
      title={title}
      reason="Jedes Dokument der Ablage ist hier schon verknüpft, oder die Ablage ist leer."
      nextStep="Lade die Datei stattdessen direkt hoch."
    />
  );
}

export function AttachDocumentDialog({
  open,
  onOpenChange,
  targetType,
  targetId,
  targetLabel,
  retryStale,
  onAttached,
}: AttachDocumentDialogProps) {
  const dialog = useAttachDocumentDialogState({ open, onOpenChange, targetType, targetId, onAttached });

  const targetTypeLabel = TARGET_TYPE_LABELS[targetType];
  const guard = useStaleRecordGuard(retryStale, dialog.handleAttach, 'Deine Auswahl bleibt erhalten.');

  const target = targetLabel ? ` für ${targetTypeLabel} „${targetLabel}“` : '';
  return (
    <DialogLayout
      open={open}
      onOpenChange={dialog.handleDialogOpenChange}
      size="2xl"
      title="Vorhandenes Dokument verknüpfen"
      description={
        <>
          Wähle ein oder mehrere Dokumente aus der Dokumentenablage{target}.{' '}
          {technicianAccessHint(targetType, 'Dokumente')}
          <span className="mt-1 block" role="status">
            {dialog.selectedDocumentIds.size} ausgewählt
          </span>
        </>
      }
      state={{
        kind: 'ready',
        action: { label: 'Verknüpfen', cancel: true, pending: dialog.isPending, onClick: guard.onWrite },
        content: (
          <div className="grid gap-3">
            <SearchInput
              value={dialog.searchQuery}
              onValueChange={dialog.setSearchQuery}
              placeholder="Dokument suchen…"
              aria-label="Dokument suchen"
            />
            {dialog.hasMore && !dialog.listFailure && dialog.documents.length > 0 && (
              <p className="text-xs text-muted-foreground" role="status">
                Es werden die 50 neuesten Dokumente angezeigt. Suche nach dem Namen, um weitere zu finden.
              </p>
            )}
            {guard.feedback}
            <ErrorText className="sticky top-0 bg-background">{dialog.attachError}</ErrorText>
            {dialog.listFailure ? (
              <SectionError failure={dialog.listFailure} />
            ) : dialog.loading ? (
              <div aria-busy>
                {[0, 1, 2].map((row) => (
                  <ListRow key={row} variant="record" skeleton>
                    <Skeleton className="h-10 w-full" />
                  </ListRow>
                ))}
              </div>
            ) : dialog.documents.length === 0 ? (
              <NoAttachableDocuments
                searched={dialog.searchQuery !== ''}
                onClearSearch={() => dialog.setSearchQuery('')}
              />
            ) : (
              <AttachableDocumentRows
                documents={dialog.documents}
                selectedDocumentIds={dialog.selectedDocumentIds}
                onToggle={dialog.toggleDocument}
              />
            )}
          </div>
        ),
      }}
    />
  );
}
