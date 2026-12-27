import type { FormGroupProps } from '@/components/shared/form-body';
import { FieldRow, FieldTable } from '@/components/shared/field-table';
import { FormPair } from '@/components/shared/form-layout';
import { DatePicker } from '@/components/ui/date-picker';
import { Field } from '@/components/ui/field';
import { FormDisclosure, FormDisclosureSkeleton } from '@/components/ui/form-disclosure';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { invoiceCases, type AccountingDraft } from '@/lib/settings/accounting';
import { parseIsoLocalDate, toLocalDateString } from '@/lib/utils';

export const group = { id: 'steuerberatung', title: 'Angaben der Steuerberatung' };
export const prompt = 'Frag sie nach diesen Angaben.';
export const submit = { label: 'Speichern' };

/** The part of a group's description that only the read knows, at the description's place: two lines on the phone. */
export function DescriptionSkeleton() {
  return (
    <div className="-mt-2.5 space-y-1 pb-3.5">
      <Skeleton className="h-4 w-full md:hidden" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}

export const customerNumberGroup = { id: 'debitorennummern', title: 'Debitorennummern' };

/**
 * Here, not in customer-numbers.tsx: the app shell loads every settings skeleton, and that
 * group's dialog and live view would split the shell's scripts on every cold start.
 */
export const customerNumberSkeleton: FormGroupProps = {
  ...customerNumberGroup,
  state: {
    kind: 'loading',
    sections: [
      {
        fields: (
          // The gap between title and description: here no part of the description stands above the placeholder.
          <div className="pt-1">
            <DescriptionSkeleton />
            <Skeleton className="h-9" />
          </div>
        ),
      },
    ],
  },
};

type Editor = {
  draft: AccountingDraft;
  edit: (change: Partial<AccountingDraft>) => void;
  disclosureKey: number;
  errors: Record<string, string>;
  rows: ReturnType<typeof accountRows>;
};
const months = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
];
const labels = {
  adviser: 'Beraternummer',
  client: 'Mandantennummer',
  chart: 'Kontenrahmen',
  reversal: 'Stornorechnungen buchen als',
  length: 'Stellen der Sachkonten',
  month: 'Wirtschaftsjahr beginnt im',
  from: 'Rechnungen übergeben ab',
};

function control(name: keyof typeof labels, { draft, edit }: Editor) {
  switch (name) {
    case 'chart':
      return (
        <RadioGroup<string>
          value={draft.chart}
          options={[
            { value: 'SKR03', label: 'SKR03' },
            { value: 'SKR04', label: 'SKR04' },
          ]}
          onChange={(chart) => edit({ chart })}
        />
      );
    case 'reversal':
      return (
        <RadioGroup<string>
          value={draft.reversal}
          options={[
            { value: 'general_reversal', label: 'Generalumkehr' },
            { value: 'reversed_booking', label: 'Gegenbuchung' },
          ]}
          onChange={(reversal) => edit({ reversal })}
        />
      );
    case 'month':
      return (
        <SearchableSelect
          value={draft.month}
          onChange={(month) => edit({ month })}
          placeholder="Monat wählen"
          options={months.map((label, i) => ({ label, value: String(i + 1) }))}
        />
      );
    case 'from':
      return (
        <DatePicker
          id={name}
          ariaLabel={labels.from}
          value={parseIsoLocalDate(draft.from)}
          onChange={(day) => edit({ from: day ? toLocalDateString(day) : '' })}
        />
      );
    case 'adviser':
    case 'client':
    case 'length':
      return (
        <Input
          inputMode="numeric"
          value={draft[name]}
          onChange={(event) => edit({ [name]: event.target.value })}
        />
      );
  }
}

function settings(editor: Editor | null) {
  const field = (name: keyof typeof labels, description?: string) => (
    <Field
      density="form"
      label={labels[name]}
      description={description}
      required
      htmlFor={name}
      error={editor?.errors[name]}
    >
      {editor ? control(name, editor) : <Skeleton className="h-11 md:h-9" />}
    </Field>
  );
  return (
    <>
      <div>
        {!editor && <DescriptionSkeleton />}
        <FormPair>
          {field('adviser')}
          {field('client')}
        </FormPair>
      </div>
      <FormPair>
        {field('chart')}
        {field('reversal')}
      </FormPair>
      <FormPair>
        {field('length', 'Debitorennummern haben eine Stelle mehr.')}
        {field('month')}
      </FormPair>
      <FormPair>
        {field('from', 'Ältere Rechnungen übergibt WerkFlow nicht.')}
        <></>
      </FormPair>
    </>
  );
}

const columns = [
  { key: 'number', label: 'Konto' },
  { key: 'key', label: 'Steuerschlüssel' },
] as const;
const heads = [{ label: 'Wofür' }, ...columns.map(({ label }) => ({ label, className: 'w-40' }))];
function accountTable(rows: number[], editor: Editor | null) {
  return (
    <FieldTable
      heads={heads}
      renderRows={(layout) =>
        rows.map((i) => {
          const entry = invoiceCases[i];
          if (!entry) return null;
          return (
            <FieldRow
              key={i}
              name={entry.label}
              layout={layout}
              cells={columns.map(({ key, label }) => {
                const field = `${key}-${i}`;
                const content = editor ? (
                  <Input
                    inputMode="numeric"
                    value={editor.draft.accounts[i]?.[key] ?? ''}
                    onChange={(event) =>
                      editor.edit({
                        accounts: editor.draft.accounts.map((row, index) =>
                          index === i ? { ...row, [key]: event.target.value } : row,
                        ),
                      })
                    }
                  />
                ) : (
                  <Skeleton className="h-11 md:h-9" />
                );
                return {
                  key,
                  short: true,
                  content,
                  field: { label, htmlFor: `${layout}-${field}`, error: editor?.errors[field] },
                };
              })}
            />
          );
        })
      }
    />
  );
}

// Keep the initial grouping for this visit, even after a save refreshes the mapping.
export function accountRows(used: number[]) {
  const all = invoiceCases.map((_, i) => i);
  const open = used.length ? used : all;
  return { open, folded: all.filter((i) => !open.includes(i)) };
}

function accounts(editor: Editor | null) {
  const { open, folded } = editor?.rows ?? accountRows([0, 1, 2, 3, 4, 6]);
  return (
    <>
      <p className="text-action text-muted-foreground">
        Den Steuerschlüssel brauchst du nur, wenn das Konto ihn nicht schon enthält.
      </p>
      {accountTable(open, editor)}
      {!editor ? (
        <FormDisclosureSkeleton className="w-56" />
      ) : (
        folded.length > 0 && (
          <FormDisclosure
            key={editor.disclosureKey}
            defaultOpen={editor.disclosureKey > 0}
            label={
              folded.length === 1
                ? '1 Fall, den es bei euch noch nicht gab'
                : `${folded.length} Fälle, die es bei euch noch nicht gab`
            }
          >
            {accountTable(folded, editor)}
          </FormDisclosure>
        )
      )}
    </>
  );
}

export function accountingSections(editor: Editor | null) {
  return [{ fields: settings(editor) }, { title: 'Konten', fields: accounts(editor) }];
}
