'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { useRef, useState, type ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { Field } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { useServerAction } from '@/hooks/use-server-action';
import { setMaintenancePlanArchived, transitionMaintenancePlan } from '@/lib/maintenance/actions';
import type { MaintenancePlanItem, MaintenancePlanStatus } from '@/lib/maintenance/types';
import { focusFirstInvalidField, REASON_MIN_3_MESSAGE } from '@/lib/ui/field-validation';

const PLAN_ACTION_ERROR_MESSAGES: Record<string, string> = {
  maintenance_stale_version: 'Der Wartungsplan wurde inzwischen geändert. Bitte lade die Seite neu.',
  maintenance_reason_required: 'Gib eine kurze Begründung ein.',
  maintenance_plan_archive_requires_terminated:
    'Der Wartungsplan muss zuerst beendet werden, bevor du ihn archivieren kannst.',
  maintenance_plan_transition_not_allowed: 'Dieser Statuswechsel ist im aktuellen Zustand nicht möglich.',
};

type PlanTargetStatus = Exclude<MaintenancePlanStatus, 'draft'>;

function planActionTitle(toStatus: PlanTargetStatus | undefined, archived: boolean | undefined): string {
  return toStatus === 'active'
    ? 'Wartungsplan aktivieren'
    : toStatus === 'suspended'
      ? 'Wartungsplan pausieren'
      : toStatus === 'terminated'
        ? 'Wartungsplan beenden'
        : archived
          ? 'Wartungsplan archivieren'
          : 'Wartungsplan wiederherstellen';
}

type PlanActionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: MaintenancePlanItem;
  toStatus?: PlanTargetStatus;
  archived?: boolean;
  /** Settled by the caller (a live-view refresh); without it the action's response renders the route. */
  onSaved?: () => void;
};

function usePlanAction({ onOpenChange, plan, toStatus, archived, onSaved }: PlanActionDialogProps) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const idempotencyKey = useRef(crypto.randomUUID());
  const { run, isPending } = useServerAction(async () => {
    setError(null);
    const input = {
      planId: plan.id,
      expectedVersion: plan.version,
      reason,
      idempotencyKey: idempotencyKey.current,
    };
    const result = await (
      toStatus
        ? transitionMaintenancePlan({ ...input, toStatus })
        : setMaintenancePlanArchived({ ...input, archived: archived ?? true })
    ).catch(() => ({ success: false as const, error: 'unexpected_error' }));
    if (!result.success) {
      setError(
        describeFailure(result.error, PLAN_ACTION_ERROR_MESSAGES, 'Der Status konnte nicht geändert werden.'),
      );
      return;
    }
    onOpenChange(false);
    onSaved?.();
  });
  return { reason, setReason, error, isPending, run };
}

export function MaintenancePlanActionDialog(props: PlanActionDialogProps): ReactElement {
  const { open, onOpenChange, plan, toStatus, archived } = props;
  const reasonInput = useRef<HTMLTextAreaElement>(null);
  const { reason, setReason, error, isPending, run } = usePlanAction(props);
  const [attempted, setAttempted] = useState(false);
  const reasonError = reason.trim().length < 3 ? REASON_MIN_3_MESSAGE : undefined;
  const title = planActionTitle(toStatus, archived);
  const fields = (
    <Field
      density="form"
      label="Begründung"
      htmlFor="maintenance-action-reason"
      required
      error={attempted ? reasonError : undefined}
    >
      <Textarea
        ref={reasonInput}
        maxLength={1000}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
      />
    </Field>
  );
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={`${plan.planNumber}. Bestehende Fälligkeiten und Revisionen bleiben als Verlauf erhalten.`}
      showDescriptionOnPhone
      size="form"
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [{ fields }],
          onSubmit() {
            setAttempted(true);
            if (focusFirstInvalidField({ 'maintenance-action-reason': reasonError })) return;
            reasonInput.current?.focus();
            void run();
          },
          submit: {
            label: title,
            ...(toStatus === 'terminated' && { variant: 'destructive' }),
            pending: isPending,
          },
          error,
        },
      }}
    />
  );
}
