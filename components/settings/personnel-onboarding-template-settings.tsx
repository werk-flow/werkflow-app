'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';

import { SettingsCheckboxRow } from '@/components/settings/settings-checkbox-row';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { FormPair } from '@/components/shared/form-layout';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { StatusPill } from '@/components/ui/badge';
import { useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { useFormDraft } from '@/hooks/use-form-draft';
import { useRealtimeRouterRefresh } from '@/hooks/use-realtime-router-refresh';
import { useServerAction } from '@/hooks/use-server-action';
import type { PersonnelRequirementType } from '@/lib/personnel/lifecycle';
import type { PersonnelOnboardingTemplateSummary } from '@/lib/personnel/lifecycle-rows';
import { publishPersonnelOnboardingTemplate } from '@/lib/personnel/onboarding-actions';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

const REQUIREMENT_OPTIONS: Array<{ value: PersonnelRequirementType; label: string }> = [
  { value: 'document', label: 'Dokument' },
  { value: 'qualification', label: 'Qualifikation' },
  { value: 'employment_condition', label: 'Beschäftigungsbedingung' },
  { value: 'work_schedule', label: 'Arbeitszeitmodell' },
  { value: 'team', label: 'Team' },
  { value: 'access', label: 'Zugang' },
  { value: 'acknowledgement', label: 'Bestätigung' },
  { value: 'manual', label: 'Manueller Punkt' },
];

type TemplateDraft = {
  name: string;
  itemTitle: string;
  requirementType: PersonnelRequirementType;
  required: boolean;
  blocksAccess: boolean;
};

const FIRST_TEMPLATE: TemplateDraft = {
  name: '',
  itemTitle: '',
  requirementType: 'manual',
  required: true,
  blocksAccess: false,
};

type TemplateFieldErrors = {
  name?: string | undefined;
  itemTitle?: string | undefined;
};

function templateFieldErrors(name: string, itemTitle: string): TemplateFieldErrors {
  return {
    name: name.trim() ? undefined : 'Bitte gib einen Namen an.',
    itemTitle: itemTitle.trim() ? undefined : 'Bitte gib den ersten Punkt an.',
  };
}

/** Form state and publish submit of the dialog. A dismissed draft stays; its errors do not. */
function useOnboardingTemplateForm(onOpenChange: (open: boolean) => void) {
  const { showBanner } = useBanner();
  const { draft, edit, saved } = useFormDraft<TemplateDraft>(() => FIRST_TEMPLATE);
  const { name, itemTitle, requirementType, required, blocksAccess } = draft;
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<TemplateFieldErrors>({});
  const { run, isPending } = useServerAction(publishPersonnelOnboardingTemplate);

  async function submit(): Promise<void> {
    setError(null);
    const errors = templateFieldErrors(name, itemTitle);
    setFieldErrors(errors);
    const templateErrors = { 'template-name': errors.name, 'template-item-title': errors.itemTitle };
    if (focusFirstInvalidField(templateErrors)) return;
    const sent = draft;
    try {
      const result = await run({
        templateId: null,
        expectedVersion: 0,
        name: sent.name,
        description: null,
        items: [
          {
            requirementType: sent.requirementType,
            title: sent.itemTitle,
            description: null,
            isRequired: sent.required,
            blocksAccess: sent.blocksAccess,
            dueOffsetDays: null,
          },
        ],
        operationId: crypto.randomUUID(),
      });
      if (!result.success) {
        setError(
          result.error === 'invalid_input'
            ? 'Bitte gib einen Namen und einen ersten Punkt an.'
            : 'Die Vorlage konnte nicht veröffentlicht werden.',
        );
        return;
      }
      onOpenChange(false);
      // The next template starts with this one's kind and flags; text typed while it was published stays.
      saved(sent, { ...sent, name: '', itemTitle: '' });
      showBanner({ variant: 'success', message: 'Onboardingvorlage wurde veröffentlicht.' });
    } catch {
      setError('Die Vorlage konnte nicht veröffentlicht werden.');
    }
  }

  function handleOpenChange(open: boolean): void {
    setError(null);
    setFieldErrors({});
    onOpenChange(open);
  }

  function changeRequirementType(value: string): void {
    const option = REQUIREMENT_OPTIONS.find((candidate) => candidate.value === value);
    if (option) edit({ requirementType: option.value });
  }

  return {
    handleOpenChange,
    name,
    setName: (next: string) => edit({ name: next }),
    itemTitle,
    setItemTitle: (next: string) => edit({ itemTitle: next }),
    requirementType,
    changeRequirementType,
    required,
    setRequired: (next: boolean) => edit({ required: next }),
    blocksAccess,
    setBlocksAccess: (next: boolean) => edit({ blocksAccess: next }),
    error,
    fieldErrors,
    isPending,
    submit,
  };
}

/** Publishes the first version of a template with its first point. It stays mounted, so a dismissed draft survives. */
function OnboardingTemplateDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const form = useOnboardingTemplateForm(onOpenChange);
  return (
    <DialogLayout
      open={open}
      onOpenChange={form.handleOpenChange}
      size="form"
      title="Onboardingvorlage veröffentlichen"
      description="Die erste Version enthält einen klaren Punkt. Weitere Anforderungen werden im erzeugten Plan bearbeitet."
      showDescriptionOnPhone
      state={{
        kind: 'form',
        form: {
          kind: 'ready',
          sections: [{ fields: <OnboardingTemplateFields form={form} /> }],
          onSubmit: () => void form.submit(),
          submit: { label: 'Veröffentlichen', pending: form.isPending },
          error: form.error,
        },
      }}
    />
  );
}

function OnboardingTemplateFields({ form }: { form: ReturnType<typeof useOnboardingTemplateForm> }) {
  const { fieldErrors } = form;
  return (
    <>
      <Field density="form" label="Name" htmlFor="template-name" required error={fieldErrors.name}>
        <Input value={form.name} onChange={(event) => form.setName(event.target.value)} />
      </Field>
      <FormPair>
        <Field density="form" label="Art des ersten Punkts" htmlFor="template-requirement-type">
          <SearchableSelect
            options={REQUIREMENT_OPTIONS}
            value={form.requirementType}
            onChange={form.changeRequirementType}
            searchPlaceholder="Art suchen…"
          />
        </Field>
        <Field
          density="form"
          label="Erster Punkt"
          htmlFor="template-item-title"
          required
          error={fieldErrors.itemTitle}
        >
          <Input value={form.itemTitle} onChange={(event) => form.setItemTitle(event.target.value)} />
        </Field>
      </FormPair>
      <div>
        <SettingsCheckboxRow
          label="Erforderlich"
          checkbox={
            <ListCheckbox
              checked={form.required}
              onCheckedChange={(value) => form.setRequired(value === true)}
            />
          }
        />
        <SettingsCheckboxRow
          label="Blockiert die Zugangsaktivierung"
          checkbox={
            <ListCheckbox
              checked={form.blocksAccess}
              onCheckedChange={(value) => form.setBlocksAccess(value === true)}
            />
          }
        />
      </div>
    </>
  );
}

function OnboardingTemplateList({
  templates,
  isAdmin,
}: {
  templates: PersonnelOnboardingTemplateSummary[] | null;
  isAdmin: boolean;
}) {
  if (templates === null) {
    return <RegionLoadError title="Die Onboardingvorlagen konnten nicht geladen werden" />;
  }
  if (templates.length === 0) {
    return (
      <EmptyState
        size="compact"
        title="Noch keine Vorlage eingerichtet."
        reason="WerkFlow legt keine Standardvorlage an."
        nextStep={
          isAdmin
            ? 'Richte über „Vorlage“ die erste für neue Mitarbeiter ein.'
            : 'Ein Admin richtet die erste für neue Mitarbeiter ein.'
        }
      />
    );
  }
  return (
    <ul className="divide-y rounded-md border">
      {templates.map((template) => (
        <li key={template.id} className="flex items-center justify-between gap-3 p-3">
          <div>
            <p className="text-sm font-medium">{template.name}</p>
            <p className="text-xs text-muted-foreground">
              Version {template.currentVersionNumber}
              {template.description ? ` · ${template.description}` : ''}
            </p>
          </div>
          <StatusPill domain="onboardingTemplate" state={template.state}>
            {template.state === 'published'
              ? 'Veröffentlicht'
              : template.state === 'draft'
                ? 'Entwurf'
                : 'Archiviert'}
          </StatusPill>
        </li>
      ))}
    </ul>
  );
}

/** Only Admin publishes a template, so only Admin gets „Vorlage“. */
function OnboardingTemplatesHeader({
  isAdmin,
  canAdd,
  onAdd,
}: {
  isAdmin: boolean;
  canAdd: boolean;
  onAdd: () => void;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="onboarding-template-settings-title" className="text-base font-semibold">
          Onboardingvorlagen
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Wiederverwendbare Ausgangspunkte. Es gibt keine automatisch angelegte Standardvorlage.
        </p>
      </div>
      {isAdmin ? (
        <Button size="sm" onClick={onAdd} disabled={!canAdd}>
          <Plus className="size-4" /> Vorlage
        </Button>
      ) : null}
    </div>
  );
}

export function PersonnelOnboardingTemplateSettings({
  templates,
  isAdmin,
}: {
  templates: PersonnelOnboardingTemplateSummary[] | null;
  /** Whether the caller administers the organization (`canAdminister`), the server's rule for publishing. */
  isAdmin: boolean;
}) {
  const [open, setOpen] = useState(false);

  useRealtimeRouterRefresh({ tables: ['personnel_onboarding_templates'] });

  return (
    <section
      className="space-y-4 border-b px-4 py-5 sm:px-6"
      aria-labelledby="onboarding-template-settings-title"
    >
      <OnboardingTemplatesHeader isAdmin={isAdmin} canAdd={templates !== null} onAdd={() => setOpen(true)} />
      <OnboardingTemplateList templates={templates} isAdmin={isAdmin} />

      <OnboardingTemplateDialog open={open} onOpenChange={setOpen} />
    </section>
  );
}
