'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useServerAction } from '@/hooks/use-server-action';
import { Pencil } from 'lucide-react';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorText } from '@/components/ui/error-text';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { SectionTitle } from '@/components/shared/section-title';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { DatePicker } from '@/components/ui/date-picker';
import { DurationHoursInput } from '@/components/ui/duration-hours-input';
import { toLocalDateString } from '@/lib/utils';
import { focusOnMount } from '@/lib/ui/focus-on-mount';
import {
  MetadataFieldActions,
  MetadataTimeControl,
  type MetadataFieldConfig,
  type MetadataFieldEditorProps,
} from '@/components/shared/metadata-field-editor';
import { createFieldNavigationHandlers } from '@/components/shared/metadata-field-navigation';

export class MetadataSaveError extends Error {
  override name = 'MetadataSaveError';
}

export interface MetadataField {
  label: string;
  value: React.ReactNode;
  editableConfig?:
    | {
        type: 'text' | 'textarea' | 'select' | 'date' | 'time' | 'duration';
        currentValue: string;
        onSave: (newValue: string) => Promise<void>;
        options?: { value: string; label: string }[] | undefined;
        placeholder?: string | undefined;
        nullable?: boolean | undefined;
        confirmBeforeSave?: {
          shouldConfirm: (newValue: string, currentValue: string) => boolean;
          title: string;
          description: ReactNode;
          confirmLabel?: string;
          loadingLabel?: string;
        };
      }
    | undefined;
}

type MetadataSectionProps = {
  title?: string;
  fields: MetadataField[];
  isEditable: boolean;
} & ({ variant?: 'card'; loading?: never } | { variant: 'compact'; loading?: boolean });

type PendingSaveConfirmation = {
  title: string;
  description: ReactNode;
  confirmLabel: string;
  loadingLabel: string;
  newValue: string;
  onSave: (newValue: string) => Promise<void>;
};

/** Edit, discard and save-confirmation state of a metadata section. */
function useMetadataSectionState(fields: MetadataField[]) {
  const [editingFieldLabel, setEditingFieldLabel] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [pendingFieldLabel, setPendingFieldLabel] = useState<string | null>(null);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const [pendingSaveConfirmation, setPendingSaveConfirmation] = useState<PendingSaveConfirmation | null>(
    null,
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const titleId = useId();
  // Pending state binds to the awaited server call and nothing else
  // (docs/technical/realtime-and-caching.md#add-a-mutation; the P1-16 defect this section fixed).
  const { run: runSave, isPending } = useServerAction(
    async (value: string, onSave: (newValue: string) => Promise<void>) => {
      await onSave(value);
    },
  );

  const currentEditingField = useMemo(
    () => fields.find((field) => field.label === editingFieldLabel) ?? null,
    [editingFieldLabel, fields],
  );
  const currentConfig = currentEditingField?.editableConfig;
  const hasUnsavedChanges = currentConfig ? editValue !== currentConfig.currentValue : false;

  return {
    editingFieldLabel,
    setEditingFieldLabel,
    editValue,
    setEditValue,
    pendingFieldLabel,
    setPendingFieldLabel,
    showDiscardDialog,
    setShowDiscardDialog,
    pendingSaveConfirmation,
    setPendingSaveConfirmation,
    saveError,
    setSaveError,
    titleId,
    runSave,
    isPending,
    currentConfig,
    hasUnsavedChanges,
  };
}

export type MetadataSectionState = ReturnType<typeof useMetadataSectionState>;

/** Saving the edited value, behind the field's confirmation question when it asks for one. */
function createFieldSaveHandlers(state: MetadataSectionState) {
  const { editValue, currentConfig, pendingSaveConfirmation, runSave } = state;
  const { setEditingFieldLabel, setEditValue, setPendingSaveConfirmation, setSaveError } = state;

  /** Answers the failure to show, or null once the value is saved and the editor closed. */
  const persistFieldValue = async (
    value: string,
    onSave: (newValue: string) => Promise<void>,
  ): Promise<string | null> => {
    try {
      await runSave(value, onSave);
      setEditingFieldLabel(null);
      setEditValue('');
      return null;
    } catch (error) {
      return error instanceof MetadataSaveError
        ? error.message
        : 'Die Änderung konnte nicht gespeichert werden.';
    }
  };

  const handleSave = () => {
    if (!currentConfig) return;

    const confirmation = currentConfig.confirmBeforeSave;
    if (confirmation?.shouldConfirm(editValue, currentConfig.currentValue)) {
      setPendingSaveConfirmation({
        title: confirmation.title,
        description: confirmation.description,
        confirmLabel: confirmation.confirmLabel ?? 'Speichern',
        loadingLabel: confirmation.loadingLabel ?? 'Wird gespeichert…',
        newValue: editValue,
        onSave: currentConfig.onSave,
      });
      return;
    }

    setSaveError(null);
    void persistFieldValue(editValue, currentConfig.onSave).then(setSaveError);
  };

  // The confirmation stays open with the failure; on success it closes and the editor with it.
  const handleConfirmSave = (): Promise<string | null> =>
    pendingSaveConfirmation
      ? persistFieldValue(pendingSaveConfirmation.newValue, pendingSaveConfirmation.onSave)
      : Promise.resolve(null);

  return { handleSave, handleConfirmSave };
}

function useCompactEditorFocus() {
  const section = useRef<HTMLDivElement>(null);
  function focusEditor(event: Event) {
    // The next input mounts while the discard question still traps focus.
    const control = section.current?.querySelector<HTMLElement>(
      '[data-field-editor] :is(input, textarea, button)',
    );
    if (control) {
      event.preventDefault();
      control.focus();
    }
  }
  return { section, focusEditor };
}

export function MetadataSection({ title, fields, isEditable, variant, loading }: MetadataSectionProps) {
  const { section, focusEditor } = useCompactEditorFocus();
  const compact = variant === 'compact';
  const Fields = compact ? 'dl' : 'div';
  const state = useMetadataSectionState(fields);
  const { editingFieldLabel, editValue, saveError, isPending, titleId } = state;
  const { showDiscardDialog, pendingSaveConfirmation, setPendingSaveConfirmation } = state;
  const navigation = createFieldNavigationHandlers(fields, state);
  const { handleSave, handleConfirmSave } = createFieldSaveHandlers(state);

  return (
    <>
      <div
        ref={section}
        className={compact ? undefined : 'rounded-lg border bg-card p-4 sm:p-5'}
        role={title ? 'region' : undefined}
        aria-labelledby={title ? titleId : undefined}
      >
        {title && (
          <SectionTitle as="h2" id={titleId} fact={compact} className="mb-3">
            {title}
          </SectionTitle>
        )}
        <Fields className={compact ? 'grid gap-1.5 text-action leading-normal wrap-anywhere' : 'grid gap-3'}>
          {fields.map((field) => (
            <MetadataFieldRow
              key={field.label}
              field={field}
              compact={compact}
              loading={!!loading}
              isEditable={isEditable}
              isEditing={editingFieldLabel === field.label}
              editValue={editingFieldLabel === field.label ? editValue : ''}
              saveError={editingFieldLabel === field.label ? saveError : null}
              isPending={isPending}
              onStartEditing={() => navigation.requestStartEditing(field.label)}
              onEditValueChange={navigation.handleEditValueChange}
              onSave={handleSave}
              onCancel={navigation.handleCancelEditing}
            />
          ))}
        </Fields>
      </div>
      <AlertDialog open={showDiscardDialog} onOpenChange={navigation.handleDiscardDialogChange}>
        <AlertDialogContent onCloseAutoFocus={compact ? focusEditor : undefined}>
          <AlertDialogHeader>
            <AlertDialogTitle>Ungespeicherte Änderungen verwerfen?</AlertDialogTitle>
            <AlertDialogDescription>
              Deine aktuellen Änderungen wurden noch nicht gespeichert. Wenn du ein anderes Feld bearbeitest,
              gehen diese Änderungen verloren.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Zurück</AlertDialogCancel>
            {/* eslint-disable-next-line ui/confirm-action-stays-open -- discarding the draft only changes local state and cannot fail */}
            <AlertDialogAction onClick={navigation.handleDiscardAndContinue}>
              Verwerfen und wechseln
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ConfirmActionDialog
        open={pendingSaveConfirmation !== null}
        onOpenChange={(open) => !open && setPendingSaveConfirmation(null)}
        title={pendingSaveConfirmation?.title}
        description={pendingSaveConfirmation?.description}
        confirmLabel={
          isPending ? pendingSaveConfirmation?.loadingLabel : pendingSaveConfirmation?.confirmLabel
        }
        onConfirm={handleConfirmSave}
      />
    </>
  );
}

type FieldRowProps = {
  field: MetadataField;
  compact: boolean;
  loading: boolean;
  isEditable: boolean;
  isEditing: boolean;
  editValue: string;
  saveError: string | null;
  isPending: boolean;
  onStartEditing: () => void;
  onEditValueChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
};

function MetadataFieldRow(props: FieldRowProps) {
  const {
    field,
    compact,
    loading,
    isEditing,
    editValue,
    saveError,
    isPending,
    onEditValueChange,
    onSave,
    onCancel,
  } = props;
  const Term = compact ? 'dt' : 'span';
  if (!loading && isEditing && field.editableConfig) {
    const config = field.editableConfig;
    const hasChanges = editValue !== config.currentValue;
    const supportsInlineActions = !compact && config.type !== 'textarea';
    const canClear = config.nullable;
    const editorProps = { hasChanges, isPending, onEditValueChange, onSave, onCancel };
    const editor = (
      <>
        <div
          className={supportsInlineActions ? 'flex flex-col gap-2 sm:flex-row sm:items-start' : 'grid gap-2'}
        >
          <div className="min-w-0 flex-1" data-field-editor={compact ? '' : undefined}>
            <MetadataFieldControl config={config} editValue={editValue} {...editorProps} />
          </div>
          <MetadataFieldActions
            compact={compact}
            supportsInlineActions={supportsInlineActions}
            canClear={canClear}
            editValue={editValue}
            {...editorProps}
          />
        </div>
        <ErrorText>{saveError}</ErrorText>
      </>
    );
    return (
      <div className="grid gap-1.5" role="group" aria-label={field.label}>
        <Term className="text-xs font-medium text-muted-foreground">{field.label}</Term>
        {compact ? <dd className="grid min-w-0 gap-1.5">{editor}</dd> : editor}
      </div>
    );
  }

  return <MetadataValue {...props} />;
}

function MetadataValue({ field, compact, loading, isEditable, isPending, onStartEditing }: FieldRowProps) {
  const canEdit = isEditable && !!field.editableConfig;
  const Term = compact ? 'dt' : 'span';
  const Value = compact ? 'dd' : 'div';
  return (
    <div
      className={compact ? 'grid min-w-0 gap-3' : 'group grid min-w-0 gap-0.5'}
      style={compact ? { gridTemplateColumns: '96px minmax(0, 1fr)' } : undefined}
      role={compact ? undefined : 'group'}
      aria-label={compact ? undefined : field.label}
    >
      <Term className={compact ? 'text-muted-foreground' : 'text-xs font-medium text-muted-foreground'}>
        {field.label}
      </Term>
      <Value className={compact ? 'flex min-w-0 items-start gap-1.5' : 'flex min-w-0 items-center gap-1.5'}>
        {loading ? (
          <Skeleton className="h-3 w-3/4 self-center" />
        ) : (
          <span className={compact ? 'min-w-0 flex-1' : 'min-w-0 break-words text-sm'}>
            {compact && field.value === '' ? '—' : (field.value ?? '—')}
          </span>
        )}
        {!loading && canEdit && (
          <PlainButton
            type="button"
            onClick={onStartEditing}
            aria-label={`${field.label} bearbeiten`}
            disabled={isPending}
            className={
              compact
                ? '-my-px flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground'
                : 'shrink-0 rounded-sm p-0.5 text-muted-foreground opacity-100 transition-opacity hover:text-foreground focus-control disabled:pointer-events-none disabled:opacity-40 sm:[@media(hover:hover)_and_(pointer:fine)]:opacity-0 group-hover:opacity-100'
            }
          >
            <Pencil className={compact ? 'size-3.5' : 'size-3'} />
          </PlainButton>
        )}
      </Value>
    </div>
  );
}

function MetadataSelectControl({
  config,
  editValue,
  isPending,
  onEditValueChange,
}: { config: MetadataFieldConfig } & Pick<
  MetadataFieldEditorProps,
  'editValue' | 'isPending' | 'onEditValueChange'
>) {
  // Registry rule: entity-sized lists get search; short fixed
  // enums keep the plain select, which itself throws in
  // development at ten or more options.
  return (config.options?.length ?? 0) > 8 ? (
    <SearchableSelect
      options={config.options ?? []}
      value={editValue}
      onChange={onEditValueChange}
      disabled={isPending}
    />
  ) : (
    <Select value={editValue} onValueChange={onEditValueChange} disabled={isPending}>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {config.options?.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The input control of a field in edit mode, chosen by its configured type. */
function MetadataFieldControl({
  config,
  editValue,
  hasChanges,
  isPending,
  onEditValueChange,
  onSave,
  onCancel,
}: { config: MetadataFieldConfig } & MetadataFieldEditorProps) {
  return (
    <>
      {config.type === 'text' && (
        <Input
          ref={focusOnMount}
          value={editValue}
          onChange={(e) => onEditValueChange(e.target.value)}
          placeholder={config.placeholder}
          disabled={isPending}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hasChanges) onSave();
            if (e.key === 'Escape') onCancel();
          }}
        />
      )}
      {config.type === 'duration' && (
        <DurationHoursInput
          ref={focusOnMount}
          value={editValue}
          onChange={onEditValueChange}
          placeholder={config.placeholder}
          disabled={isPending}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && hasChanges) onSave();
            if (e.key === 'Escape') onCancel();
          }}
        />
      )}
      {config.type === 'textarea' && (
        <Textarea
          ref={focusOnMount}
          value={editValue}
          onChange={(e) => onEditValueChange(e.target.value)}
          placeholder={config.placeholder}
          disabled={isPending}
        />
      )}
      {config.type === 'select' && (
        <MetadataSelectControl
          config={config}
          editValue={editValue}
          isPending={isPending}
          onEditValueChange={onEditValueChange}
        />
      )}
      {config.type === 'date' && (
        <DatePicker
          value={editValue ? new Date(editValue) : undefined}
          onChange={(date) => onEditValueChange(date ? toLocalDateString(date) : '')}
          disabled={isPending}
        />
      )}
      {config.type === 'time' && (
        <MetadataTimeControl
          editValue={editValue}
          hasChanges={hasChanges}
          isPending={isPending}
          onEditValueChange={onEditValueChange}
          onSave={onSave}
          onCancel={onCancel}
        />
      )}
    </>
  );
}
