'use client';

import { PlainButton } from '@/components/ui/plain-button';
import { useRef, type ReactNode } from 'react';
import { Pencil, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorText } from '@/components/ui/error-text';
import { DiscardQuestion } from '@/components/shared/metadata-discard-question';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { SectionTitle } from '@/components/shared/section-title';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import type { MetadataFieldEditor } from '@/components/shared/metadata-field-editor';
import { earlyDateError } from '@/lib/ui/date-segments';
import { parseIsoLocalDate } from '@/lib/utils';
import { focusLateArrival, focusOnMount } from '@/lib/ui/focus-on-mount';
import { FORM_LOAD_FAILED, moduleDownload } from '@/lib/ui/module-download';
import { FIELD_WORKER_TARGET_CLASS } from '@/components/ui/field-worker-targets';
import {
  createFieldNavigationHandlers,
  useMetadataSectionState,
  type MetadataSectionState,
} from '@/components/shared/metadata-field-navigation';

// The date picker, the select and the other controls weigh more than the section and its text inputs.
const fieldEditor = moduleDownload(() => import('@/components/shared/metadata-field-editor'));

export class MetadataSaveError extends Error {
  override name = 'MetadataSaveError';
}

export interface MetadataField {
  label: string;
  /** What the narrow label column of a compact section shows; `label` stays the accessible name. */
  shortLabel?: string;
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

export type MetadataFieldConfig = NonNullable<MetadataField['editableConfig']>;

export interface MetadataFieldEditorProps {
  editValue: string;
  hasChanges: boolean;
  isPending: boolean;
  onEditValueChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

const isTextInput = (config: MetadataFieldConfig): boolean =>
  config.type === 'text' || config.type === 'textarea';

/** Starts the download on the pencil's intent, and again after a failed one. */
function preloadFieldEditor(config: MetadataFieldConfig | undefined): void {
  if (config && !isTextInput(config)) fieldEditor.preload();
}

type MetadataSectionProps = {
  title?: string;
  fields: MetadataField[];
  isEditable: boolean;
  /**
   * Pages download the editor on demand. One that fetches a form with the same controls as soon as it opens
   * passes `MetadataFieldEditor`, or that form has to bring them itself (`lab.field.job-open`).
   */
  editor?: typeof MetadataFieldEditor;
} & ({ variant?: 'card'; loading?: never } | { variant: 'compact'; loading?: boolean });

/** Saving the edited value, behind the field's confirmation question when it asks for one. */
function createFieldSaveHandlers(state: MetadataSectionState, focusEditor: () => void) {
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
    // Without a form the date field cannot refuse such a year itself.
    const dateError = currentConfig.type === 'date' && earlyDateError(parseIsoLocalDate(editValue));
    if (dateError) {
      focusEditor();
      return setSaveError(dateError);
    }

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

/** The tab stop of an editor: a date or time is a group, and its calendar button is no stop. */
const fieldControl = (editor: Element | null | undefined): HTMLElement | null =>
  editor?.querySelector<HTMLElement>(':is(input, textarea, button, [tabindex="0"]):not([tabindex="-1"])') ??
  null;

/** The section of the row opened last: several can wait for the one download, and only this one takes the focus. */
let openedLast: Element | null = null;

function focusArrivedControl(editor: Element | null) {
  if (openedLast?.contains(editor)) focusLateArrival(fieldControl(editor));
}

function useEditorFocus() {
  const section = useRef<HTMLDivElement>(null);
  /** After a refused date, and after a discard: the next editor mounts while the question still traps focus. */
  function focusEditor(event?: Event) {
    event?.preventDefault();
    focusOnMount(fieldControl(section.current?.querySelector('[data-field-editor]')));
  }
  return { section, focusEditor };
}

export function MetadataSection({
  title,
  fields,
  isEditable,
  editor,
  variant,
  loading,
}: MetadataSectionProps) {
  const { section, focusEditor } = useEditorFocus();
  const compact = variant === 'compact';
  const Fields = compact ? 'dl' : 'div';
  const state = useMetadataSectionState(fields);
  const { editingFieldLabel, editValue, saveError, isPending, titleId, pendingSaveConfirmation } = state;
  const navigation = createFieldNavigationHandlers(fields, state);
  const { handleSave, handleConfirmSave } = createFieldSaveHandlers(state, focusEditor);
  const row = { compact, isPending };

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
          {fields.map((field) => {
            // Picked here, not in a row component: that would render a second component for every fact.
            return !loading && editingFieldLabel === field.label && field.editableConfig ? (
              <MetadataFieldEditorRow
                key={field.label}
                label={field.label}
                config={field.editableConfig}
                editorComponent={editor}
                {...row}
                editValue={editValue}
                saveError={saveError}
                onEditValueChange={navigation.handleEditValueChange}
                onSave={handleSave}
                onCancel={navigation.handleCancelEditing}
              />
            ) : (
              <MetadataValueRow
                key={field.label}
                field={field}
                {...row}
                loading={!!loading}
                downloadsEditor={!editor}
                isEditable={isEditable}
                onStartEditing={() => {
                  openedLast = section.current;
                  navigation.requestStartEditing(field.label);
                }}
              />
            );
          })}
        </Fields>
      </div>
      <DiscardQuestion
        open={state.showDiscardDialog}
        onOpenChange={navigation.handleDiscardDialogChange}
        onDiscard={navigation.handleDiscardAndContinue}
        onCloseAutoFocus={compact && !state.hasUnsavedChanges ? focusEditor : undefined}
      />
      <ConfirmActionDialog
        open={pendingSaveConfirmation !== null}
        onOpenChange={(open) => !open && state.setPendingSaveConfirmation(null)}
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

function MetadataFieldEditorRow({
  label,
  config,
  editorComponent,
  compact,
  editValue,
  saveError,
  isPending,
  onEditValueChange,
  onSave,
  onCancel,
}: {
  label: string;
  config: MetadataFieldConfig;
  editorComponent: typeof MetadataFieldEditor | undefined;
  compact: boolean;
  saveError: string | null;
} & Omit<MetadataFieldEditorProps, 'hasChanges'>) {
  const Term = compact ? 'dt' : 'span';
  const hasChanges = editValue !== config.currentValue;
  const supportsInlineActions = !compact && config.type !== 'textarea';
  const editorProps = { editValue, hasChanges, isPending, onEditValueChange, onSave, onCancel };
  const editor = (
    <>
      <div
        className={supportsInlineActions ? 'flex flex-col gap-2 sm:flex-row sm:items-start' : 'grid gap-2'}
      >
        <MetadataFieldControl config={config} editorComponent={editorComponent} {...editorProps} />
        <MetadataFieldActions
          compact={compact}
          supportsInlineActions={supportsInlineActions}
          canClear={config.nullable}
          {...editorProps}
        />
      </div>
      <ErrorText>{saveError}</ErrorText>
    </>
  );
  return (
    <div className="grid gap-1.5" role="group" aria-label={label}>
      <Term className="text-xs font-medium text-muted-foreground">{label}</Term>
      {compact ? <dd className="grid min-w-0 gap-1.5">{editor}</dd> : editor}
    </div>
  );
}

/** A label the narrow column shortens. Assistive technology reads the full word. */
function ShortFieldLabel({ label, short }: { label: string; short: string }) {
  return (
    <>
      <span aria-hidden>{short}</span>
      <span className="sr-only">{label}</span>
    </>
  );
}

function MetadataValueRow({
  field,
  compact,
  loading,
  downloadsEditor,
  isEditable,
  isPending,
  onStartEditing,
}: {
  field: MetadataField;
  compact: boolean;
  loading: boolean;
  downloadsEditor: boolean;
  isEditable: boolean;
  isPending: boolean;
  onStartEditing: () => void;
}) {
  const canEdit = isEditable && !!field.editableConfig;
  const Term = compact ? 'dt' : 'span';
  const Value = compact ? 'dd' : 'div';
  const preload = () => {
    if (downloadsEditor) preloadFieldEditor(field.editableConfig);
  };
  return (
    <div
      className={compact ? 'grid min-w-0 gap-3' : 'group grid min-w-0 gap-0.5'}
      style={compact ? { gridTemplateColumns: '96px minmax(0, 1fr)' } : undefined}
      role={compact ? undefined : 'group'}
      aria-label={compact ? undefined : field.label}
    >
      <Term className={compact ? 'text-muted-foreground' : 'text-xs font-medium text-muted-foreground'}>
        {compact && field.shortLabel ? <ShortFieldLabel {...field} short={field.shortLabel} /> : field.label}
      </Term>
      <Value className={compact ? 'flex min-w-0 items-start gap-1.5' : 'flex min-w-0 items-center gap-1.5'}>
        {loading ? (
          <Skeleton className="h-3 w-3/4 self-center" />
        ) : (
          <span className={compact ? 'min-w-0 flex-1' : 'min-w-0 break-words text-sm'}>
            {compact && field.value === '' ? '—' : (field.value ?? '—')}
          </span>
        )}
        {loading && canEdit && <span className={`${FIELD_WORKER_TARGET_CLASS} -my-px size-5 shrink-0`} />}
        {!loading && canEdit && (
          <PlainButton
            type="button"
            onPointerEnter={preload}
            onPointerDown={preload}
            onFocus={preload}
            onClick={() => {
              preload();
              onStartEditing();
            }}
            aria-label={`${field.label} bearbeiten`}
            disabled={isPending}
            className={
              compact
                ? '-my-px flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground'
                : 'shrink-0 rounded-sm p-0.5 text-muted-foreground opacity-100 transition-opacity hover:text-foreground focus-control disabled:pointer-events-none disabled:opacity-40 sm:[@media(hover:hover)_and_(pointer:fine)]:opacity-0 sm:group-hover:opacity-100'
            }
          >
            <Pencil className={compact ? 'size-3.5' : 'size-3'} />
          </PlainButton>
        )}
      </Value>
    </div>
  );
}

/**
 * The input control of a field in edit mode, chosen by its configured type. A control
 * still on its way holds its height, so the row and its buttons stand from the first frame.
 */
function MetadataFieldControl({
  config,
  editorComponent,
  ...editor
}: {
  config: MetadataFieldConfig;
  editorComponent: typeof MetadataFieldEditor | undefined;
} & MetadataFieldEditorProps) {
  const { editValue, hasChanges, isPending, onEditValueChange, onSave, onCancel } = editor;
  const download = fieldEditor.useDownload();
  const Editor =
    editorComponent ?? (download.status === 'loaded' ? download.module.MetadataFieldEditor : undefined);
  const stage = isTextInput(config) || Editor ? 'ready' : download.status;
  return (
    <div
      // A new element per stage, so the focus moves on to the control or the retry that arrived.
      key={stage}
      ref={focusArrivedControl}
      className="min-w-0 flex-1"
      data-field-editor=""
      aria-busy={stage === 'loading' || undefined}
    >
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
      {config.type === 'textarea' && (
        <Textarea
          ref={focusOnMount}
          value={editValue}
          onChange={(e) => onEditValueChange(e.target.value)}
          placeholder={config.placeholder}
          disabled={isPending}
        />
      )}
      {!isTextInput(config) && Editor && <Editor config={config} {...editor} />}
      {stage === 'loading' && <Skeleton className="h-9 w-full" />}
      {stage === 'failed' && (
        <div className="grid justify-items-start gap-2">
          <ErrorText>{FORM_LOAD_FAILED}</ErrorText>
          <Button type="button" variant="outline" onClick={fieldEditor.preload}>
            Erneut versuchen
          </Button>
        </div>
      )}
    </div>
  );
}

/** Clear, save and cancel of a field in edit mode. */
function MetadataFieldActions({
  compact,
  supportsInlineActions,
  canClear,
  editValue,
  hasChanges,
  isPending,
  onEditValueChange,
  onSave,
  onCancel,
}: {
  compact: boolean;
  supportsInlineActions: boolean;
  canClear: boolean | undefined;
} & MetadataFieldEditorProps) {
  const clearDisabled = !editValue.trim() || isPending;
  return (
    <div
      className={
        supportsInlineActions
          ? 'flex shrink-0 flex-wrap items-center gap-2 sm:pt-0.5'
          : 'flex flex-wrap items-center justify-end gap-2'
      }
    >
      {canClear && (
        <Button
          type="button"
          variant="ghost"
          className="gap-1.5"
          onClick={() => onEditValueChange('')}
          // eslint-disable-next-line ui/action-disabled-only-while-pending -- nothing to clear: the field is already empty
          disabled={clearDisabled}
        >
          <RotateCcw className="size-3.5" />
          Leeren
        </Button>
      )}
      <Button
        pending={isPending}
        type="button"
        variant={compact ? 'outline' : 'default'}
        onClick={onSave}
        disabled={isPending || !hasChanges}
      >
        Speichern
      </Button>
      <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
        Abbrechen
      </Button>
    </div>
  );
}
