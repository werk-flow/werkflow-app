'use client';

import { useState, type FormEvent } from 'react';

import { AreaFieldRow, AreaFormGroup } from '@/components/shared/area-form';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { useBanner } from '@/components/ui/banner';
import { Input } from '@/components/ui/input';
import { useServerAction } from '@/hooks/use-server-action';
import { savePayrollMapping } from '@/lib/time-accounts/actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';
import {
  followMappingVersion,
  invalidPayrollCodeKeys,
  PAYROLL_CODE_MAX_LENGTH,
  PAYROLL_CODE_ROWS,
  recordMappingSave,
  type PayrollMappingDraft,
} from '@/lib/time-accounts/payroll-mapping';
import type { TimeAccountSettingsData } from '@/lib/time-accounts/queries';
import { formatBerlin } from '@/lib/utils';

const CODE_ERROR = `Gib einen Lohnart-Code mit höchstens ${PAYROLL_CODE_MAX_LENGTH} Zeichen an.`;

const codeInputId = (key: string) => `payroll-code-${key}`;

/** Saving creates a version. Earlier exports keep the version they were built from. */
function usePayrollMapping(settings: TimeAccountSettingsData) {
  const { showBanner } = useBanner();
  const current = settings.payrollMapping;
  const read = { version: current?.version ?? null, codes: settings.payrollCodes };
  const [draft, setDraft] = useState<PayrollMappingDraft>(() => ({
    basedOnVersion: read.version,
    readCodes: read.codes,
    codes: read.codes,
    saving: false,
  }));
  // A refresh that brings a newer version replaces the codes unless it holds unsaved edits or a save runs.
  const followed = followMappingVersion(draft, read);
  if (followed !== draft) setDraft(followed);
  const { codes } = followed;
  const [invalidKeys, setInvalidKeys] = useState<readonly string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(savePayrollMapping);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    const invalid = invalidPayrollCodeKeys(codes);
    setInvalidKeys(invalid);
    if (invalid.length > 0) {
      focusFirstInvalidField(Object.fromEntries(invalid.map((key) => [codeInputId(key), CODE_ERROR])));
      return;
    }
    const endSave = () => setDraft((previous) => ({ ...previous, saving: false }));
    // The form stays editable while the save runs; only these codes become saved.
    const submitted = codes;
    setDraft((previous) => ({ ...previous, saving: true }));
    try {
      const result = await run({ codes: submitted, basedOnVersion: followed.basedOnVersion });
      if (!result.success) {
        endSave();
        setError(getTimeAccountFailureMessage('createMapping', result.error));
        return;
      }
      // The saved codes are no edits; codes typed meanwhile stay, based on the version this save made.
      setDraft((previous) => recordMappingSave(previous, { version: result.version, codes: submitted }));
      showBanner({ variant: 'success', message: 'Die Lohnarten-Zuordnung ist gespeichert.' });
    } catch {
      endSave();
      setError(getTimeAccountFailureMessage('createMapping', 'mapping_failed'));
    }
  };

  const changeCode = (key: string, code: string) => {
    setDraft((previous) => ({ ...previous, codes: { ...previous.codes, [key]: code } }));
    setInvalidKeys((previous) => previous.filter((invalidKey) => invalidKey !== key));
  };

  return { current, handleSubmit, error, isPending, codes, invalidKeys, changeCode };
}

export function PayrollMapping({ settings }: { settings: TimeAccountSettingsData }) {
  const { current, handleSubmit, error, isPending, codes, invalidKeys, changeCode } =
    usePayrollMapping(settings);
  return (
    <AreaFormGroup
      title="Lohnarten-Zuordnung"
      description={
        <>
          {current
            ? `Aktuell: Version ${current.version}, bestätigt am ${formatBerlin(current.confirmedAt, 'date')}. Eine Änderung speichert eine neue Version, frühere Lohnexporte behalten ihre.`
            : 'Noch nicht bestätigt. Prüfe die vorgeschlagenen Codes, passe sie an deine Lohnabrechnung an und bestätige sie. Ohne Zuordnung gibt es keinen Lohnexport.'}{' '}
          Jede Version übernimmt die Personalnummern aus den Personalien.
        </>
      }
      state={{
        kind: 'ready',
        onSubmit: handleSubmit,
        error,
        submit: {
          label: current ? 'Als neue Version speichern' : 'Zuordnung bestätigen',
          pending: isPending,
          pendingLabel: 'Lohnarten-Zuordnung wird gespeichert',
        },
        sections: [
          {
            fields: (
              <div className="divide-y">
                {PAYROLL_CODE_ROWS.map(({ key, label }) => (
                  <AreaFieldRow
                    key={key}
                    id={codeInputId(key)}
                    label={label}
                    error={invalidKeys.includes(key) && CODE_ERROR}
                  >
                    <Input
                      value={codes[key] ?? ''}
                      autoComplete="off"
                      aria-label={`Lohnart-Code für ${label}`}
                      onChange={(event) => changeCode(key, event.target.value)}
                    />
                  </AreaFieldRow>
                ))}
              </div>
            ),
          },
        ],
      }}
    />
  );
}
