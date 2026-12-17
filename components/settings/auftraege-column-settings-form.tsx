'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';

import { SettingsCardHeading } from '@/components/settings/settings-card-heading';
import { SETTINGS_CARDS } from '@/components/settings/settings-card-texts';
import { VisibleColumnsBody } from '@/components/settings/jobs-projects-parts';
import { useSaveChangesSubmit } from '@/components/settings/use-save-changes-submit';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { ErrorText } from '@/components/ui/error-text';
import { Form, FormField } from '@/components/ui/form';
import { InlinePending } from '@/components/ui/inline-pending';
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

type AuftraegeColumnSettingsFormProps = {
  initialVisibleColumns: AuftraegeColumnId[];
  organizationName: string;
};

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

export function AuftraegeColumnSettingsForm({
  initialVisibleColumns,
  organizationName,
}: AuftraegeColumnSettingsFormProps) {
  const { showBanner } = useBanner();
  const { run: runSave, isPending: isSaving } = useServerAction(saveAuftraegeColumnPreferences);

  const form = useColumnsForm(initialVisibleColumns);

  const toggleColumn = (columnId: AuftraegeColumnId, checked: boolean) => {
    const currentColumns = form.getValues('visibleColumns');
    const nextColumns = checked
      ? [...currentColumns, columnId]
      : currentColumns.filter((column) => column !== columnId);

    form.setValue('visibleColumns', nextColumns, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const onSubmit = useSaveChangesSubmit(form, async (values) => {
    try {
      const result = await runSave(values);

      if (!result.success) {
        showBanner({
          message: describeFailure(result.error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed),
          variant: 'error',
        });
        return;
      }

      // The action's response renders the route with the saved columns.
      form.reset({ visibleColumns: result.visibleColumns });
      showBanner({
        message: 'Deine Aufträge-Spalten wurden gespeichert.',
        variant: 'success',
      });
    } catch {
      showBanner({ message: ERROR_MESSAGES.update_failed, variant: 'error' });
    }
  });

  return (
    <div className="space-y-6">
      <Card>
        <SettingsCardHeading
          {...SETTINGS_CARDS.jobColumns}
          pending={<InlinePending active={isSaving} label="Spaltenansicht wird gespeichert" />}
        />
        <Form {...form}>
          <form onSubmit={onSubmit}>
            <FormField
              control={form.control}
              name="visibleColumns"
              render={({ field, fieldState }) => (
                <VisibleColumnsBody
                  organizationName={organizationName}
                  checkboxOf={(columnId) => (
                    <Checkbox
                      checked={field.value.includes(columnId)}
                      disabled={isSaving}
                      onCheckedChange={(checked) => toggleColumn(columnId, checked === true)}
                    />
                  )}
                  submit={
                    <Button type="submit" disabled={isSaving}>
                      {isSaving ? 'Speichert…' : 'Ansicht speichern'}
                    </Button>
                  }
                >
                  <ErrorText>{fieldState.error?.message}</ErrorText>
                </VisibleColumnsBody>
              )}
            />
          </form>
        </Form>
      </Card>
    </div>
  );
}
