'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';

import {
  COLUMNS_GROUP,
  COLUMNS_SUBMIT,
  VisibleColumnsField,
} from '@/components/settings/jobs-projects-parts';
import { useGroupRead } from '@/components/settings/use-group-read';
import { useSaveChangesSubmit } from '@/components/settings/use-save-changes-submit';
import type { FormGroupProps } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { FormField } from '@/components/ui/form';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { useServerAction } from '@/hooks/use-server-action';
import { saveAuftraegeColumnPreferences } from '@/lib/jobs/auftraege-column-preferences-actions';
import {
  auftraegeColumnPreferencesSchema,
  type AuftraegeColumnId,
  type AuftraegeColumnPreferencesValues,
} from '@/lib/jobs/auftraege-table-columns';

const ERROR_MESSAGES = {
  invalid_input: 'Bitte wähle mindestens eine sichtbare Spalte aus.',
  update_failed: 'Die Spalteneinstellungen konnten nicht gespeichert werden.',
} satisfies Record<string, string>;

const NO_COLUMNS: AuftraegeColumnId[] = [];

/** The form with the saved columns; a newly saved choice from the server replaces its values. */
function useColumnsForm(initialVisibleColumns: AuftraegeColumnId[]) {
  const form = useForm<AuftraegeColumnPreferencesValues>({
    resolver: zodResolver(auftraegeColumnPreferencesSchema),
    defaultValues: { visibleColumns: initialVisibleColumns },
  });

  const savedColumns = useRef(initialVisibleColumns);
  useEffect(() => {
    if (
      savedColumns.current.length === initialVisibleColumns.length &&
      savedColumns.current.every((column, index) => column === initialVisibleColumns[index])
    )
      return;
    savedColumns.current = initialVisibleColumns;
    form.reset({ visibleColumns: initialVisibleColumns });
  }, [form, initialVisibleColumns]);

  return form;
}

/** The person's own choice of columns. `savedColumns` is null when the read failed: no choice is offered then. */
export function useColumnsGroup(
  savedColumns: AuftraegeColumnId[] | null,
  organizationName: string,
): FormGroupProps<typeof COLUMNS_GROUP.id> {
  const { showBanner } = useBanner();
  const { run: runSave, isPending } = useServerAction(saveAuftraegeColumnPreferences);
  const { shown, stale } = useGroupRead(savedColumns);
  const form = useColumnsForm(shown ?? NO_COLUMNS);
  const [saveError, setSaveError] = useState<string | null>(null);

  const onSubmit = useSaveChangesSubmit(form, async (values) => {
    try {
      const result = await runSave(values);
      if (!result.success) {
        setSaveError(describeFailure(result.error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed));
        return;
      }
      // The action's response renders the route with the saved columns.
      form.reset({ visibleColumns: result.visibleColumns });
      showBanner({ message: 'Deine Aufträge-Spalten wurden gespeichert.', variant: 'success' });
    } catch {
      setSaveError(ERROR_MESSAGES.update_failed);
    }
  });

  if (!shown)
    return { ...COLUMNS_GROUP, state: { kind: 'failed', message: 'Spalten konnten nicht geladen werden' } };
  const fields = (
    <FormField
      control={form.control}
      name="visibleColumns"
      render={({ field, fieldState }) => (
        <VisibleColumnsField
          organizationName={organizationName}
          error={fieldState.error?.message}
          groupRef={field.ref}
          checkboxOf={(columnId) => (
            <ListCheckbox
              checked={field.value.includes(columnId)}
              disabled={isPending}
              onCheckedChange={(checked) =>
                form.setValue(
                  'visibleColumns',
                  checked === true
                    ? [...field.value, columnId]
                    : field.value.filter((column) => column !== columnId),
                  { shouldDirty: true, shouldValidate: true },
                )
              }
            />
          )}
        />
      )}
    />
  );
  return {
    ...COLUMNS_GROUP,
    stale,
    state: {
      kind: 'ready',
      sections: [{ fields }],
      submit: { ...COLUMNS_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: saveError,
      onSubmit: (event) => {
        setSaveError(null);
        void onSubmit(event);
      },
    },
  };
}
