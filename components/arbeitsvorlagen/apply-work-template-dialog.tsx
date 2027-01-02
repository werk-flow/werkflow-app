'use client';

import { type ReactElement } from 'react';

import { lazyQualificationWarningDialog } from '@/components/auftraege/shared/qualification-warning-dialog-lazy';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { Field } from '@/components/ui/field';
import { InlinePending } from '@/components/ui/inline-pending';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import type { WorkTemplateApplicationPreview, WorkTemplateTargetType } from '@/lib/work-templates/types';

import { useApplyWorkTemplate } from './use-apply-work-template';

type ApplyWorkTemplateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targetType: WorkTemplateTargetType;
  targetId: string;
  onApplied?: () => void;
};

/** Chooses a published template, shows what it adds and copies it onto the job or project. */
export function ApplyWorkTemplateDialog(props: ApplyWorkTemplateDialogProps): ReactElement {
  const { open, onOpenChange, targetType } = props;
  const {
    options,
    optionsFailure,
    versionId,
    preview,
    previewFailure,
    allowAdditional,
    setAllowAdditional,
    versionError,
    additionalError,
    error,
    qualificationWarning,
    setQualificationWarning,
    isPending,
    previewPending,
    selectVersion,
    submit,
  } = useApplyWorkTemplate(props);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange} pending={isPending}>
        <DialogContent size="xl">
          <DialogHeader>
            <DialogTitle>Arbeitsvorlage anwenden</DialogTitle>
            <DialogDescription>
              Die Inhalte werden in diesen {targetType === 'job' ? 'Auftrag' : 'Projekt'} kopiert und bleiben
              danach unabhängig von der Vorlage bearbeitbar.
            </DialogDescription>
          </DialogHeader>
          <DialogBody className="space-y-4 py-1">
            <WorkTemplateVersionField
              options={options}
              optionsFailure={optionsFailure}
              versionId={versionId}
              versionError={versionError}
              onSelect={selectVersion}
            />
            <WorkTemplatePreviewRegion
              previewPending={previewPending}
              preview={preview}
              previewFailure={previewFailure}
              allowAdditional={allowAdditional}
              additionalError={additionalError}
              onAllowAdditionalChange={setAllowAdditional}
            />
            <ErrorText>{error}</ErrorText>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isPending}>
              Abbrechen
            </Button>
            <Button
              pending={isPending}
              type="button"
              onClick={() => submit()}
              disabled={isPending || previewPending}
            >
              Anwenden
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {qualificationWarning && (
        <lazyQualificationWarningDialog.Dialog
          open
          onOpenChange={(next) => !next && setQualificationWarning(null)}
          evaluation={qualificationWarning}
          isSubmitting={isPending}
          onCancel={() => setQualificationWarning(null)}
          onConfirm={(approval) => submit(approval)}
        />
      )}
    </>
  );
}

function WorkTemplateVersionField({
  options,
  optionsFailure,
  versionId,
  versionError,
  onSelect,
}: Pick<
  ReturnType<typeof useApplyWorkTemplate>,
  'options' | 'optionsFailure' | 'versionId' | 'versionError'
> & { onSelect: (versionId: string) => void }) {
  return (
    <Field label="Arbeitsvorlage" htmlFor="apply-work-template-version" required error={versionError}>
      {optionsFailure ? (
        // A failed read must not read as „no template published“.
        <SectionError failure={optionsFailure} />
      ) : options === null ? (
        <Skeleton className="h-9" />
      ) : (
        <SearchableSelect
          options={options.map((option) => ({
            value: option.versionId,
            label: option.name,
            description: `Version ${option.versionNumber}`,
          }))}
          value={versionId}
          onChange={onSelect}
          placeholder="Arbeitsvorlage wählen"
          searchPlaceholder="Arbeitsvorlagen suchen…"
          emptyMessage="Keine passende Arbeitsvorlage veröffentlicht"
        />
      )}
    </Field>
  );
}

/** The preview of the chosen version: loading, its summary, or its failed read. */
function WorkTemplatePreviewRegion({
  previewPending,
  preview,
  previewFailure,
  allowAdditional,
  additionalError,
  onAllowAdditionalChange,
}: Pick<
  ReturnType<typeof useApplyWorkTemplate>,
  'previewPending' | 'preview' | 'previewFailure' | 'allowAdditional' | 'additionalError'
> & { onAllowAdditionalChange: (allowAdditional: boolean) => void }) {
  return (
    <>
      {previewPending && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <InlinePending active label="Vorschau wird geladen" />
          Vorschau wird geladen…
        </p>
      )}
      {preview && (
        <WorkTemplatePreviewSummary
          preview={preview}
          allowAdditional={allowAdditional}
          additionalError={additionalError}
          onAllowAdditionalChange={onAllowAdditionalChange}
        />
      )}
      {previewFailure && <SectionError failure={previewFailure} />}
    </>
  );
}

function WorkTemplatePreviewSummary({
  preview,
  allowAdditional,
  additionalError,
  onAllowAdditionalChange,
}: {
  preview: WorkTemplateApplicationPreview;
  allowAdditional: boolean;
  additionalError: string | undefined;
  onAllowAdditionalChange: (allowAdditional: boolean) => void;
}) {
  return (
    <div className="rounded-lg bg-panel p-4 text-sm">
      <p className="font-medium">
        {preview.name} · Version {preview.versionNumber}
      </p>
      <p className="mt-1 text-muted-foreground">
        {preview.itemCount} {preview.itemCount === 1 ? 'Arbeitsschritt' : 'Arbeitsschritte'} ·{' '}
        {preview.evidenceCount} Nachweise · {preview.materialCount} Materialpositionen ·{' '}
        {preview.capabilityCount} Qualifikationen · {preview.dependencyCount} Abhängigkeiten
      </p>
      {preview.hasSameVersionApplication && (
        <ErrorText className="mt-3">Diese Version wurde bereits angewendet.</ErrorText>
      )}
      {preview.hasExistingApplication && !preview.hasSameVersionApplication && (
        <Field
          label="Weitere Vorlage"
          hideLabel
          htmlFor="apply-work-template-additional"
          error={additionalError}
          className="mt-3"
        >
          <label className="flex items-start gap-2">
            <Checkbox
              id="apply-work-template-additional"
              aria-invalid={Boolean(additionalError)}
              aria-describedby={additionalError ? 'apply-work-template-additional-error' : undefined}
              checked={allowAdditional}
              onCheckedChange={(checked) => onAllowAdditionalChange(checked === true)}
            />
            <span>Weitere Vorlage ergänzen. Vorhandene Planung bleibt bestehen.</span>
          </label>
        </Field>
      )}
    </div>
  );
}
