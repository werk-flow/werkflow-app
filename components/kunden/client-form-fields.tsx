'use client';

import { useState } from 'react';
import { describeFailure } from '@werkflow/copy/action-messages';
import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import type { InvoiceDelivery } from '@/lib/clients/types';
import { CLIENT_TYPE_LABELS, type ClientType } from '@/lib/jobs/types';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';

const CLIENT_TYPE_OPTIONS = [
  { value: 'privat', label: CLIENT_TYPE_LABELS.privat },
  { value: 'gewerblich', label: CLIENT_TYPE_LABELS.gewerblich },
] as const;

const DELIVERY_OPTIONS = [
  { value: 'email', label: 'Per E-Mail' },
  { value: 'post', label: 'Per Post' },
] as const;

export const CUSTOMER_NUMBER_TAKEN = 'Diese Kundennummer ist bereits vergeben.';

export function useClientFormError(messages: Record<string, string>) {
  const [failure, setFailure] = useState<string | null>(null);
  const numberConflict = failure === 'customer_number_taken' ? { clear: () => setFailure(null) } : null;
  return {
    setFailure,
    numberConflict,
    error: failure && !numberConflict ? describeFailure(failure, messages, 'Unbekannter Fehler') : null,
  };
}

// The input is disabled during the write. Focus it once React attaches the ref after the refusal.
function focusRejectedNumber(input: HTMLInputElement | null) {
  input?.focus();
}

export interface ClientFormValues {
  name: string;
  customerNumber: string;
  clientType: ClientType;
  email: string;
  phone: string;
  address: string;
  notes: string;
  invoiceEmail: string;
  invoiceDelivery: InvoiceDelivery;
}

interface ClientFormFieldsProps {
  idPrefix: string;
  values: ClientFormValues;
  nameError: string | undefined;
  numberConflict: { clear: () => void } | null;
  invoiceEmailError: string | undefined;
  disabled: boolean;
  change: <Key extends keyof ClientFormValues>(key: Key, value: ClientFormValues[Key]) => void;
}

export function clientFormSections(props: ClientFormFieldsProps) {
  return [
    { title: 'Kundendetails', fields: <ClientDetails {...props} /> },
    { title: 'Rechnungsversand', fields: <ClientInvoiceDeliveryFields {...props} /> },
  ];
}

function ClientIdentity({
  idPrefix,
  values,
  nameError,
  numberConflict,
  disabled,
  change,
}: ClientFormFieldsProps) {
  return (
    <FormPair>
      <Field density="form" label="Name" htmlFor={`${idPrefix}-name`} required error={nameError}>
        <Input
          placeholder="Kundenname"
          value={values.name}
          onChange={(event) => change('name', event.target.value)}
          disabled={disabled}
        />
      </Field>
      <Field density="form" label="Kundennummer" error={numberConflict && CUSTOMER_NUMBER_TAKEN}>
        <Input
          ref={numberConflict && !disabled ? focusRejectedNumber : undefined}
          maxLength={100}
          value={values.customerNumber}
          onChange={(event) => {
            numberConflict?.clear();
            change('customerNumber', event.target.value);
          }}
          disabled={disabled}
        />
      </Field>
    </FormPair>
  );
}

function ClientDetails(props: ClientFormFieldsProps) {
  const { idPrefix, values, disabled, change } = props;
  return (
    <>
      <ClientIdentity {...props} />
      <FormPair>
        <Field density="form" label="Typ" htmlFor={`${idPrefix}-type`}>
          <RadioGroup
            options={CLIENT_TYPE_OPTIONS}
            value={values.clientType}
            onChange={(type) => change('clientType', type)}
            disabled={disabled}
          />
        </Field>
        <Field density="form" label="Telefon" htmlFor={`${idPrefix}-phone`}>
          <Input
            kind={PHONE_KIND}
            placeholder="+49 123 456789"
            value={values.phone}
            onChange={(event) => change('phone', event.target.value)}
            disabled={disabled}
          />
        </Field>
      </FormPair>
      <FormPair>
        <Field density="form" label="E-Mail" htmlFor={`${idPrefix}-email`}>
          <Input
            inputMode="email"
            placeholder="kunde@beispiel.de"
            value={values.email}
            onChange={(event) => change('email', event.target.value)}
            disabled={disabled}
          />
        </Field>
        <Field density="form" label="Adresse" htmlFor={`${idPrefix}-address`}>
          <Input
            placeholder="Straße, PLZ Ort"
            value={values.address}
            onChange={(event) => change('address', event.target.value)}
            disabled={disabled}
          />
        </Field>
      </FormPair>
      <Field density="form" label="Notizen" htmlFor={`${idPrefix}-notes`}>
        <Textarea
          placeholder="Optionale Notizen zum Kunden…"
          value={values.notes}
          onChange={(event) => change('notes', event.target.value)}
          disabled={disabled}
        />
      </Field>
    </>
  );
}

function ClientInvoiceDeliveryFields({
  idPrefix,
  values,
  invoiceEmailError,
  disabled,
  change,
}: ClientFormFieldsProps) {
  return (
    <FormPair>
      <Field
        density="form"
        label="Rechnungs-E-Mail"
        htmlFor={`${idPrefix}-invoice-email`}
        error={invoiceEmailError}
      >
        <Input
          inputMode="email"
          maxLength={254}
          value={values.invoiceEmail}
          onChange={(event) => change('invoiceEmail', event.target.value)}
          disabled={disabled}
        />
      </Field>
      <Field density="form" label="Rechnungen" htmlFor={`${idPrefix}-invoice-delivery`}>
        <RadioGroup
          options={DELIVERY_OPTIONS}
          value={values.invoiceDelivery}
          onChange={(delivery) => change('invoiceDelivery', delivery)}
          disabled={disabled}
        />
      </Field>
    </FormPair>
  );
}
