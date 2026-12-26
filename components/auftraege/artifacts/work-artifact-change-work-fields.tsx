'use client';

import { Field } from '@/components/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Constants } from '@werkflow/database-types';
import { EXTRA_AUTHORIZATION_CHANNEL_LABELS, EXTRA_PRICE_BASIS_LABELS } from '@/lib/orders/extra-types';
import { AUTHORIZATION_STATE_LABELS } from '@werkflow/copy/work-artifacts';
import { DateField, TextField, type WorkArtifactContentFieldsProps } from './work-artifact-form-fields';

export function WorkArtifactChangeWorkFields({
  content,
  patchContent,
  fieldState,
}: WorkArtifactContentFieldsProps) {
  return (
    <div className="space-y-4">
      <TextField
        {...fieldState('changeDescription')}
        label="Änderungs-/Regiearbeit"
        value={content.changeDescription}
        onChange={(value) => patchContent({ changeDescription: value })}
        textarea
      />
      <TextField
        {...fieldState('changeReason')}
        label="Grund"
        value={content.changeReason}
        onChange={(value) => patchContent({ changeReason: value })}
        textarea
      />
      <TextField
        {...fieldState('requestedByContext')}
        label="Angefordert durch"
        value={content.requestedByContext}
        onChange={(value) => patchContent({ requestedByContext: value })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Erwartete Arbeitsminuten"
          value={content.expectedLaborMinutes}
          onChange={(value) => patchContent({ expectedLaborMinutes: value })}
        />
        <TextField
          label="Tatsächliche Arbeitsminuten"
          value={content.actualLaborMinutes}
          onChange={(value) => patchContent({ actualLaborMinutes: value })}
        />
      </div>
      <TextField
        label="Erwartetes Material"
        value={content.expectedMaterialSummary}
        onChange={(value) => patchContent({ expectedMaterialSummary: value })}
        textarea
      />
      <TextField
        label="Tatsächliches Material"
        value={content.actualMaterialSummary}
        onChange={(value) => patchContent({ actualMaterialSummary: value })}
        textarea
      />
      <AuthorizationStateField content={content} patchContent={patchContent} />
      {(content.authorizationState === 'authorized' || content.authorizationState === 'rejected') && (
        <AuthorizationFacts content={content} patchContent={patchContent} fieldState={fieldState} />
      )}
      <PriceBasisField content={content} patchContent={patchContent} />
      <TextField
        label="Terminauswirkung"
        value={content.scheduleImpact}
        onChange={(value) => patchContent({ scheduleImpact: value })}
        textarea
      />
    </div>
  );
}

function AuthorizationStateField({
  content,
  patchContent,
}: Pick<WorkArtifactContentFieldsProps, 'content' | 'patchContent'>) {
  return (
    <Field label="Autorisierungsstand" htmlFor="artifact-authorization-state">
      <Select
        value={content.authorizationState ?? 'not_requested'}
        onValueChange={(value) => {
          const authorizationState = Constants.public.Enums.work_artifact_change_authorization_state.find(
            (candidate) => candidate === value,
          );
          if (!authorizationState) return;
          // Who, how and when belong to a recorded answer only.
          const answered = authorizationState === 'authorized' || authorizationState === 'rejected';
          patchContent(
            answered
              ? { authorizationState }
              : {
                  authorizationState,
                  authorizedBy: undefined,
                  authorizationChannel: undefined,
                  authorizedOn: undefined,
                },
          );
        }}
      >
        <SelectTrigger aria-label="Autorisierungsstand">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {Object.entries(AUTHORIZATION_STATE_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** The customer's answer as recorded on site: who gave it, how and on which day. */
function AuthorizationFacts({ content, patchContent, fieldState }: WorkArtifactContentFieldsProps) {
  // Shown only for a recorded answer, whose submit needs all three.
  const channel = fieldState('authorizationChannel');
  const day = fieldState('authorizedOn');
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <TextField
        {...fieldState('authorizedBy')}
        required
        label="Von wem"
        value={content.authorizedBy}
        onChange={(value) => patchContent({ authorizedBy: value })}
      />
      <Field label="Wie" htmlFor={channel.id} required error={channel.error}>
        <Select
          value={content.authorizationChannel ?? ''}
          onValueChange={(value) => {
            const authorizationChannel =
              Constants.public.Enums.work_artifact_change_authorization_channel.find(
                (candidate) => candidate === value,
              );
            if (authorizationChannel) patchContent({ authorizationChannel });
          }}
        >
          <SelectTrigger id={channel.id} aria-label="Wie">
            <SelectValue placeholder="Auswählen" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(EXTRA_AUTHORIZATION_CHANNEL_LABELS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <DateField
        id={day.id}
        required
        error={day.error}
        label="Am"
        value={content.authorizedOn}
        onChange={(value) => patchContent({ authorizedOn: value || undefined })}
      />
    </div>
  );
}

/** How the extra will be charged. The field never enters an amount; the office does. */
function PriceBasisField({
  content,
  patchContent,
}: Pick<WorkArtifactContentFieldsProps, 'content' | 'patchContent'>) {
  return (
    <Field label="Abrechnung" htmlFor="artifact-price-basis" description="Den Betrag trägt das Büro ein.">
      <Select
        value={content.priceBasis ?? 'open'}
        onValueChange={(value) => {
          const priceBasis = Constants.public.Enums.work_artifact_change_price_basis.find(
            (candidate) => candidate === value,
          );
          patchContent({ priceBasis });
        }}
      >
        <SelectTrigger id="artifact-price-basis" aria-label="Abrechnung">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="open">Noch offen</SelectItem>
          {Object.entries(EXTRA_PRICE_BASIS_LABELS).map(([value, label]) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}
