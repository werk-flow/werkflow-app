'use client';
import { useState } from 'react';
import { describeFailure } from '@werkflow/copy/action-messages';
import { useOrganization } from '@/components/organization/organization-context';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import { useCustomerNumbers } from './customer-numbers';
import type { Header, FormGroupProps } from '@/components/shared/form-body';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { focusFirstVisibleInvalid } from '@/components/shared/field-table';
import { useBanner } from '@/components/ui/banner';
import { useServerAction } from '@/hooks/use-server-action';
import { useFormDraft } from '@/hooks/use-form-draft';
import { usePayloadAttemptKey } from '@/hooks/use-payload-attempt-key';
import { accountingFieldErrors, type AccountingForm } from '@/lib/settings/accounting';
import { saveAccounting } from '@/lib/settings/accounting-actions';
import { formatGermanDate } from '@/lib/utils';
import { useSettingsHeader } from './use-settings-header';
import { accountingSections, accountRows, group, prompt, submit } from './accounting-fields';

const stale = 'Jemand hat die Angaben inzwischen geändert. Lade die Seite neu.';
const failed = 'Die Angaben konnten nicht gespeichert werden. Versuche es erneut.';

export function AccountingSettings({
  organizationId,
  mapping,
}: {
  organizationId: string;
  mapping: AccountingForm | null;
}) {
  const header = useSettingsHeader('buchhaltung');
  const { activeOrg } = useOrganization();
  const [first, setFirst] = useState(mapping);
  const allowed = activeOrg?.orgId === organizationId && canDoOfficeWork(activeOrg.role);
  const numbers = useCustomerNumbers(organizationId, mapping ? Number(mapping.draft.length) : null, allowed);
  if (!allowed) return null;
  // The page is keyed by organization. Once opened, keep this editor through a failed refresh.
  if (!first && mapping) setFirst(mapping);
  return first ? (
    <Editor
      numbers={numbers}
      header={header}
      organizationId={organizationId}
      initial={first}
      mapping={mapping}
    />
  ) : (
    <ReadFailure numbers={numbers} header={header} />
  );
}

function ReadFailure({ header, numbers }: { header: Header; numbers: FormGroupProps }) {
  return (
    <FormGroupsLayout
      header={header}
      groups={[
        { ...group, state: { kind: 'failed', message: 'Die Angaben konnten nicht geladen werden' } },
        numbers,
      ]}
    />
  );
}

type EditorProps = {
  numbers: FormGroupProps;
  header: Header;
  organizationId: string;
  initial: AccountingForm;
  mapping: AccountingForm | null;
};

function Editor({ numbers, header, organizationId, initial, mapping }: EditorProps) {
  const { showBanner } = useBanner();
  const { run, isPending } = useServerAction(saveAccounting);
  const attempt = usePayloadAttemptKey();
  const form = useFormDraft(() => initial.draft);
  const [rows] = useState(() => accountRows(initial.open));
  const [version, setVersion] = useState(initial.version);
  const [last, setLast] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [disclosureKey, setDisclosureKey] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!mapping) return <ReadFailure numbers={numbers} header={header} />;
  // A refresh never advances the base of an unsaved draft. An accepted write alone can
  // advance that base while the person is already typing the next change.
  if (mapping !== last) {
    setLast(mapping);
    if (!form.edited && !isPending && mapping.version >= version) {
      setVersion(mapping.version);
      form.saved(form.draft, mapping.draft);
    }
  }
  async function save() {
    const draft = form.draft;
    const invalid = accountingFieldErrors(draft, rows.folded);
    setErrors(invalid);
    setError(null);
    const fields = Object.keys(invalid);
    if (fields.length) {
      if (rows.folded.some((i) => invalid[`number-${i}`] || invalid[`key-${i}`]))
        setDisclosureKey((current) => current + 1);
      requestAnimationFrame(() =>
        focusFirstVisibleInvalid(fields.flatMap((field) => [field, `row-${field}`, `card-${field}`])),
      );
      return;
    }
    try {
      const payload = { organizationId, version, draft };
      const result = await run({ ...payload, attemptKey: attempt.keyFor(JSON.stringify(payload)) });
      if (!result.success) {
        setError(describeFailure(result.error, { stale_version: stale }, failed));
        return;
      }
      attempt.settle();
      setVersion(result.version);
      form.saved(draft, draft);
      showBanner({ message: 'Die Angaben wurden gespeichert.', variant: 'success' });
    } catch {
      setError(failed);
    }
  }
  const sections = accountingSections({
    draft: form.draft,
    edit: form.edit,
    errors,
    disclosureKey,
    rows,
  });
  return (
    <FormGroupsLayout
      header={header}
      primary={group.id}
      groups={[
        {
          ...group,
          description: descriptionOf(mapping),
          state: {
            kind: 'ready',
            sections,
            error,
            onSubmit: () => void save(),
            submit: { ...submit, pending: isPending, pendingLabel: 'Speichert…' },
          },
        },
        numbers,
      ]}
    />
  );
}

function descriptionOf(mapping: AccountingForm) {
  const author = mapping.author ? ` von ${mapping.author}` : '';
  return mapping.savedAt
    ? `${prompt} Zuletzt gespeichert am ${formatGermanDate(mapping.savedAt)}${author}. Eine Änderung gilt für neue Übergaben, frühere bleiben gleich.`
    : prompt;
}
