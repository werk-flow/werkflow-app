'use client';

import { useState, type ComponentProps } from 'react';
import { Plus } from 'lucide-react';
import type { useBusyIds } from '@/hooks/use-busy-id';
import { useFormDraft } from '@/hooks/use-form-draft';
import { FormGroupBody, FormPair } from '@/components/shared/form-body';
import { useBanner } from '@/components/ui/banner';
import { EmptyState } from '@/components/ui/empty-state';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { ListRow } from '@/components/ui/list-row';
import { QuantityStepper } from '@/components/ui/quantity-stepper';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { createCapability, retireCapabilityDefinition } from '@/lib/qualifications/actions';
import {
  CAPABILITY_KINDS,
  getCapabilityKindLabel,
  type CapabilityKind,
  type QualificationWorkspace,
} from '@/lib/qualifications/types';
import { parseDecimalInput } from '@/lib/ui/decimal';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { describeFailure } from '@werkflow/copy/action-messages';

type DefinitionFieldErrors = {
  name?: string | undefined;
  warningDays?: string | undefined;
};

type DefinitionDraft = { kind: CapabilityKind; name: string; warningDays: string };

const FIRST_DEFINITION: DefinitionDraft = { kind: 'skill', name: '', warningDays: '30' };

type DefinitionCreation = {
  /** The form's values as the user pressed „Anlegen“. */
  sent: DefinitionDraft;
  saved: (sent: DefinitionDraft, next: DefinitionDraft) => void;
  setDefinitionError: (error: string | null) => void;
  setDefinitionFieldErrors: (errors: DefinitionFieldErrors) => void;
  runAction: ReturnType<typeof useBusyIds>['run'];
  refresh: () => void;
  showBanner: ReturnType<typeof useBanner>['showBanner'];
};

/** Validates the definition form and creates the capability. */
async function createDefinition({
  sent,
  saved,
  setDefinitionError,
  setDefinitionFieldErrors,
  runAction,
  refresh,
  showBanner,
}: DefinitionCreation) {
  const { kind, name: definitionName, warningDays } = sent;
  setDefinitionError(null);
  const expiryWarningDays = kind === 'certification' ? parseDecimalInput(warningDays) : 0;
  const nextFieldErrors = {
    name: definitionName.trim() ? undefined : 'Bitte gib einen Namen an.',
    warningDays:
      !Number.isInteger(expiryWarningDays) || expiryWarningDays < 0 || expiryWarningDays > 365
        ? 'Bitte gib eine ganze Zahl zwischen 0 und 365 Tagen ein.'
        : undefined,
  };
  setDefinitionFieldErrors(nextFieldErrors);
  const invalid = focusFirstInvalidField({
    'capability-name': nextFieldErrors.name,
    'capability-warning-days': nextFieldErrors.warningDays,
  });
  if (invalid) return;
  await runAction('create-definition', async () => {
    try {
      const result = await createCapability({
        kind,
        name: definitionName,
        expiryWarningDays,
      });
      if (!result.success) {
        setDefinitionError(
          describeFailure(
            result.error,
            { duplicate_name: 'Dieser Begriff ist bereits vorhanden.' },
            'Der Begriff konnte nicht angelegt werden.',
          ),
        );
        return;
      }
      // The next term keeps its kind; a name typed while this one was created stays.
      saved(sent, { ...sent, name: '' });
      showBanner({
        variant: 'success',
        message: 'Der Begriff wurde angelegt.',
      });
      refresh();
    } catch {
      setDefinitionError('Der Begriff konnte nicht angelegt werden.');
    }
  });
}

function CapabilityKindField({
  kind,
  setKind,
}: {
  kind: CapabilityKind;
  setKind: (kind: CapabilityKind) => void;
}) {
  return (
    <Field density="form" label="Art" htmlFor="capability-kind">
      <Select
        value={kind}
        onValueChange={(value) => {
          const match = CAPABILITY_KINDS.find((candidate) => candidate === value);
          if (match) setKind(match);
        }}
      >
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="skill">Fähigkeit</SelectItem>
          <SelectItem value="certification">Zertifizierung</SelectItem>
        </SelectContent>
      </Select>
    </Field>
  );
}

function WarningDaysField({
  error,
  ...stepper
}: Pick<ComponentProps<typeof QuantityStepper>, 'value' | 'onChange' | 'disabled'> & {
  error: string | undefined;
}) {
  return (
    <FormPair>
      <Field density="form" label="Hinweis vorher (Tage)" htmlFor="capability-warning-days" error={error}>
        <QuantityStepper min={0} {...stepper} />
      </Field>
      {/* A number keeps the width of one column. */}
      <></>
    </FormPair>
  );
}

type QualificationManagementDefinitionFormProps = {
  saving: boolean;
  anyBusy: boolean;
  runAction: ReturnType<typeof useBusyIds>['run'];
  refresh: () => void;
};

export function QualificationManagementDefinitionForm({
  saving,
  anyBusy,
  runAction,
  refresh,
}: QualificationManagementDefinitionFormProps) {
  const { showBanner } = useBanner();
  const definition = useFormDraft(() => FIRST_DEFINITION);
  const { kind, name: definitionName, warningDays } = definition.draft;
  const [definitionError, setDefinitionError] = useState<string | null>(null);
  const [definitionFieldErrors, setDefinitionFieldErrors] = useState<DefinitionFieldErrors>({});

  const create = () =>
    createDefinition({
      sent: definition.draft,
      saved: definition.saved,
      setDefinitionError,
      setDefinitionFieldErrors,
      runAction,
      refresh,
      showBanner,
    });
  // A field that changes drops the error it was marked with.
  const edit = (change: Partial<DefinitionDraft>) => {
    definition.edit(change);
    setDefinitionFieldErrors((errors) => ({
      name: change.name === undefined ? errors.name : undefined,
      warningDays:
        change.warningDays === undefined && change.kind === undefined ? errors.warningDays : undefined,
    }));
  };

  return (
    <FormGroupBody
      id="qualification-vocabulary"
      title="Organisationsvokabular"
      description="Lege nur Begriffe an, die ihr in der täglichen Planung verwendet. WerkFlow liefert keine rechtliche Bewertung."
      // The page's own action is the filled one.
      primary={false}
      state={{
        kind: 'ready',
        sections: [
          {
            fields: (
              <>
                <FormPair>
                  <CapabilityKindField kind={kind} setKind={(next) => edit({ kind: next })} />
                  <Field
                    density="form"
                    label="Name"
                    htmlFor="capability-name"
                    required
                    error={definitionFieldErrors.name}
                  >
                    <Input
                      value={definitionName}
                      onChange={(event) => edit({ name: event.target.value })}
                      placeholder="z. B. Wärmepumpen-Inbetriebnahme"
                      maxLength={160}
                    />
                  </Field>
                </FormPair>
                <WarningDaysField
                  value={kind === 'skill' ? '0' : warningDays}
                  onChange={(next) => edit({ warningDays: next })}
                  disabled={kind === 'skill'}
                  error={definitionFieldErrors.warningDays}
                />
              </>
            ),
          },
        ],
        onSubmit: () => void create(),
        // One change of the tab runs at a time, so any other one only disables the button.
        submit: { label: 'Anlegen', icon: Plus, pending: saving, disabled: anyBusy },
        error: definitionError,
      }}
    />
  );
}

type QualificationManagementDefinitionListProps = Omit<
  QualificationManagementDefinitionFormProps,
  'saving'
> & {
  activeCapabilities: QualificationWorkspace['capabilities'];
};

export function QualificationManagementDefinitionList({
  activeCapabilities,
  anyBusy,
  runAction,
  refresh,
}: QualificationManagementDefinitionListProps) {
  const { showBanner } = useBanner();

  if (activeCapabilities.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Noch keine Fähigkeiten oder Zertifizierungen angelegt."
        reason="Mit ihnen planst du, wer welche Arbeit machen darf."
        nextStep="Lege oben die erste an."
      />
    );
  return (
    <div className="divide-y border-t">
      {activeCapabilities.map((capability) => (
        <ListRow
          key={capability.id}
          variant="result"
          data-testid="capability-definition-row"
          data-capability-name={capability.name}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 wrap-anywhere">
              <p className="text-sm font-semibold">{capability.name}</p>
              <p className="text-xs text-muted-foreground">
                {getCapabilityKindLabel(capability.kind)}
                {capability.kind === 'certification'
                  ? ' · Hinweis ' + capability.defaultExpiryWarningDays + ' Tage vorher'
                  : ''}
              </p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              disabled={anyBusy}
              onClick={async () => {
                await runAction(`retire:${capability.id}`, async () => {
                  try {
                    const result = await retireCapabilityDefinition(capability.id);
                    if (!result.success) {
                      showBanner({
                        variant: 'error',
                        message: 'Der Begriff konnte nicht archiviert werden.',
                      });
                      return;
                    }
                    showBanner({
                      variant: 'success',
                      message: 'Der Begriff wurde archiviert.',
                    });
                    refresh();
                  } catch {
                    showBanner({
                      variant: 'error',
                      message: 'Der Begriff konnte nicht archiviert werden.',
                    });
                  }
                });
              }}
            >
              Archivieren
            </Button>
          </div>
        </ListRow>
      ))}
    </div>
  );
}
