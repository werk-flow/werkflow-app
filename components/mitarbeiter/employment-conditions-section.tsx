'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';

import { useServerAction } from '@/hooks/use-server-action';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { describeFailure } from '@werkflow/copy/action-messages';
import { deleteEmploymentCondition } from '@/lib/personnel/actions';
import { getBusinessTodayIso } from '@werkflow/domain/berlin';
import { getEffectiveCondition, type EmploymentCondition } from '@/lib/personnel/types';
import { useSavedVersion } from './use-saved-version';
import { VersionDeleteDialog } from './version-delete-dialog';
import { EmploymentConditionDialog } from './employment-condition-dialog';
import { CONDITION_ERROR_MESSAGES } from './employment-condition-format';
import { EmploymentConditionListItem } from './employment-condition-list-item';
import { SectionTitle } from '@/components/shared/section-title';

type DialogState = { mode: 'closed' } | { mode: 'add' } | { mode: 'edit'; condition: EmploymentCondition };

function NoConditionsYet({ canEdit }: { canEdit: boolean }) {
  return (
    <EmptyState
      size="compact"
      className="py-3"
      title="Noch keine Angaben zur Beschäftigung."
      reason="Konditionen gelten ab ihrem Datum und ändern rückwirkend nichts an früheren Zeiträumen."
      nextStep={
        canEdit ? 'Trag die erste Kondition über „Hinzufügen“ ein.' : 'Konditionen trägt das Büro ein.'
      }
    />
  );
}

/** The delete confirmation of one condition: its target, the delete and its failure. */
function useEmploymentConditionDelete(
  router: ReturnType<typeof useRouter>,
  showBanner: ReturnType<typeof useBanner>['showBanner'],
) {
  const [deleteTarget, setDeleteTarget] = useState<EmploymentCondition | null>(null);
  const { run: runDelete, isPending: isDeleting } = useServerAction(deleteEmploymentCondition);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const handleDelete = async () => {
    if (!deleteTarget || isDeleting) return;
    setDeleteError(null);
    const result = await runDelete(deleteTarget.id).catch(() => ({
      success: false as const,
      error: undefined,
    }));
    if (result.success) {
      setDeleteTarget(null);
      showBanner({
        variant: 'success',
        message: 'Die Kondition wurde gelöscht.',
      });
      router.refresh();
    } else {
      setDeleteError(
        describeFailure(
          result.error ?? '',
          CONDITION_ERROR_MESSAGES,
          'Die Kondition konnte nicht gelöscht werden.',
        ),
      );
    }
  };

  return { deleteTarget, setDeleteTarget, isDeleting, deleteError, setDeleteError, handleDelete };
}

interface EmploymentConditionsSectionProps {
  recordId: string;
  conditions: EmploymentCondition[];
  canEdit: boolean;
}

export function EmploymentConditionsSection({
  recordId,
  conditions,
  canEdit,
}: EmploymentConditionsSectionProps) {
  const router = useRouter();
  const { showBanner } = useBanner();
  const [dialogState, setDialogState] = useState<DialogState>({ mode: 'closed' });
  const [shown, keepSaved] = useSavedVersion(conditions);
  const { deleteTarget, setDeleteTarget, isDeleting, deleteError, setDeleteError, handleDelete } =
    useEmploymentConditionDelete(router, showBanner);

  const current = getEffectiveCondition(shown);
  const sorted = [...shown].sort((a, b) => b.validFrom.localeCompare(a.validFrom));
  const todayIso = getBusinessTodayIso();

  return (
    <div className="min-w-0">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <SectionTitle className="text-foreground">Beschäftigung</SectionTitle>
        {canEdit && (
          <Button
            variant="ghost"
            size="sm"
            aria-label="Kondition hinzufügen"
            onClick={() => setDialogState({ mode: 'add' })}
          >
            <Plus className="size-4" />
            <span className="hidden sm:inline">Kondition hinzufügen</span>
            <span className="sm:hidden">Hinzufügen</span>
          </Button>
        )}
      </div>

      {sorted.length === 0 ? (
        <NoConditionsYet canEdit={canEdit} />
      ) : (
        <ul className="divide-y">
          {sorted.map((condition) => (
            <EmploymentConditionListItem
              key={condition.id}
              condition={condition}
              isCurrent={current?.id === condition.id}
              isScheduled={condition.validFrom > todayIso}
              canEdit={canEdit}
              onEdit={() => setDialogState({ mode: 'edit', condition })}
              onDelete={() => {
                setDeleteError(null);
                setDeleteTarget(condition);
              }}
            />
          ))}
        </ul>
      )}

      {dialogState.mode !== 'closed' && (
        <EmploymentConditionDialog
          recordId={recordId}
          condition={dialogState.mode === 'edit' ? dialogState.condition : null}
          onCorrected={keepSaved}
          onClose={(saved) => {
            setDialogState({ mode: 'closed' });
            if (saved) router.refresh();
          }}
        />
      )}

      <VersionDeleteDialog
        title="Kondition löschen?"
        subject="Die Kondition"
        deleteTarget={deleteTarget}
        deleteError={deleteError}
        isDeleting={isDeleting}
        onClose={() => {
          setDeleteTarget(null);
          setDeleteError(null);
        }}
        onDelete={handleDelete}
      />
    </div>
  );
}
