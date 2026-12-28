import { useState } from 'react';
import {
  SupplierQuickCreateDialog,
  NEW_SUPPLIER_VALUE,
} from '@/components/inventar/supplier-quick-create-dialog';
import { DialogLayout } from '@/components/shared/dialog-layout';
import type { EmbeddedFormState } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { SelectWithCreate } from '@/components/ui/select-with-create';
import { useJobEntityOptions } from '@/hooks/use-job-entity-options';
import type { InvoiceRecord } from '@/lib/incoming-invoices/record-schema';

type Choice = { id: string; name: string };

export function InvoiceSupplierField({
  supplier,
  choose,
  disabled,
  error,
  initialName,
}: {
  supplier: Choice;
  choose: (value: Choice) => void;
  disabled: boolean;
  error: string | undefined;
  initialName: string;
}) {
  const { id, name } = supplier;
  const creating = id === NEW_SUPPLIER_VALUE;
  const [added, setAdded] = useState(creating ? supplier : null);
  const { options, ...paging } = useJobEntityOptions(
    { kind: 'inventory-suppliers' },
    id && !creating ? [id] : [],
    id && !creating ? [{ value: id, label: name }] : [],
  );
  const items = options.map(({ value, label }) => ({ id: value, name: label }));
  if (added) items.unshift(added);
  return (
    <Field
      label="Lieferant"
      density="form"
      required
      htmlFor="supplier"
      error={error}
      description={
        creating && 'WerkFlow legt ihn mit diesem Namen an. Gibt es ihn schon, wähle ihn aus der Liste.'
      }
    >
      <SelectWithCreate
        {...paging}
        disabled={disabled}
        items={items}
        value={id}
        getOption={(item) => ({
          value: item.id,
          label: item.name + (item.id === NEW_SUPPLIER_VALUE ? ' (neu)' : ''),
        })}
        onValueChange={(value) => {
          const selected = items.find((item) => item.id === value);
          if (selected) choose(selected);
        }}
        onCreated={(item) => {
          setAdded(item);
          choose(item);
        }}
        placeholder="Lieferant wählen"
        searchPlaceholder="Lieferant suchen …"
        emptyMessage="Kein Lieferant gefunden"
        createLabel="Neuen Lieferanten anlegen"
        renderCreateDialog={(props) =>
          props.open && (
            <SupplierQuickCreateDialog
              {...props}
              initialName={added?.name ?? initialName}
              description="Der Lieferant wird beim Speichern der Rechnung angelegt."
            />
          )
        }
      />
    </Field>
  );
}

export function InvoiceSupplierDialog({
  values,
  close,
  form,
}: {
  values: InvoiceRecord['values'];
  close: () => void;
  form: EmbeddedFormState;
}) {
  const seller = [values?.seller_name, values?.seller_vat_id && 'USt-IdNr. ' + values.seller_vat_id]
    .filter(Boolean)
    .join(', ');
  return (
    <DialogLayout
      open
      onOpenChange={(open) => !open && close()}
      size="form"
      title="Lieferant zuordnen"
      description={seller ? 'Auf der Rechnung steht ' + seller + '.' : 'Wähle den Lieferanten der Rechnung.'}
      showDescriptionOnPhone
      state={{ kind: 'form', form }}
    />
  );
}
