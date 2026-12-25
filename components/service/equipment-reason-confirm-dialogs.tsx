'use client';

import type { ReactElement } from 'react';

import { DialogLayout } from '@/components/shared/dialog-layout';
import {
  correctInstalledEquipmentTerminalAction,
  setInstalledEquipmentArchived,
} from '@/lib/installed-equipment/actions';
import type { EquipmentDetail } from '@/lib/installed-equipment/types';
import { equipmentActionForm, EquipmentActionReasonField } from './equipment-action-form';
import type { EquipmentActionDialogProps } from './use-equipment-detail-actions';

type EquipmentCorrectionDialogProps = EquipmentActionDialogProps & {
  terminalEvent: EquipmentDetail['events'][number] | undefined;
};

export function EquipmentCorrectionDialog({
  open,
  onOpenChange,
  actions,
  terminalEvent,
}: EquipmentCorrectionDialogProps): ReactElement {
  const { item, reason, reasonError, perform, rejectInvalid } = actions;
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title="Abschlussaktion korrigieren?"
      size="form"
      description="Die ursprüngliche Aktion bleibt sichtbar. Bei einer Ersetzung wird der irrtümliche Nachfolger als korrigierter Datensatz erhalten."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: equipmentActionForm({
          actions,
          scope: 'correction',
          fields: (
            <EquipmentActionReasonField
              actions={actions}
              scope="correction"
              id="equipment-correction-reason"
              label="Korrekturgrund"
            />
          ),
          focusField: 'equipment-correction-reason',
          submitLabel: 'Korrektur festhalten',
          onSubmit: () => {
            if (!terminalEvent) return;
            if (rejectInvalid('correction', { 'equipment-correction-reason': reasonError })) return;
            perform(
              'correction',
              () =>
                correctInstalledEquipmentTerminalAction({
                  equipmentId: item.id,
                  expectedVersion: item.version,
                  correctsEventId: terminalEvent.id,
                  effectiveAt: new Date().toISOString(),
                  reason,
                  idempotencyKey: crypto.randomUUID(),
                }),
              () => onOpenChange(false),
            );
          },
        }),
      }}
    />
  );
}

export function EquipmentArchiveDialog({
  open,
  onOpenChange,
  actions,
}: EquipmentActionDialogProps): ReactElement {
  const { item, reason, reasonError, perform, rejectInvalid } = actions;
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      title={item.archivedAt ? 'Anlage wiederherstellen?' : 'Anlage archivieren?'}
      size="form"
      description="Die Identität, Dokumente, Arbeitsbezüge und Historie bleiben erhalten."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: equipmentActionForm({
          actions,
          scope: 'archive',
          fields: (
            <EquipmentActionReasonField actions={actions} scope="archive" id="equipment-archive-reason" />
          ),
          focusField: 'equipment-archive-reason',
          submitLabel: item.archivedAt ? 'Wiederherstellen' : 'Archivieren',
          onSubmit: () => {
            if (rejectInvalid('archive', { 'equipment-archive-reason': reasonError })) return;
            perform(
              'archive',
              () =>
                setInstalledEquipmentArchived({
                  equipmentId: item.id,
                  expectedVersion: item.version,
                  archived: !item.archivedAt,
                  reason,
                  idempotencyKey: crypto.randomUUID(),
                }),
              () => onOpenChange(false),
            );
          },
        }),
      }}
    />
  );
}
