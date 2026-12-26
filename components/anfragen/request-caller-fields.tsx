'use client';

import { FormPair } from '@/components/shared/form-layout';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';
import type { CreateRequestForm } from './use-create-request-form';

interface RequestCallerFieldsProps {
  /** `request` in the create dialog, `edit-request` in the edit dialog. */
  idPrefix: 'request' | 'edit-request';
  form: Pick<
    CreateRequestForm,
    | 'callerName'
    | 'setCallerName'
    | 'callerPhone'
    | 'setCallerPhone'
    | 'callerEmail'
    | 'setCallerEmail'
    | 'callerAddress'
    | 'setCallerAddress'
    | 'isLoading'
  >;
}

/** The caller's data while the request has no customer yet. */
export function RequestCallerFields({ idPrefix, form }: RequestCallerFieldsProps) {
  const {
    callerName,
    setCallerName,
    callerPhone,
    setCallerPhone,
    callerEmail,
    setCallerEmail,
    callerAddress,
    setCallerAddress,
    isLoading,
  } = form;

  return (
    <>
      <FormPair>
        <Field density="form" label="Name" htmlFor={`${idPrefix}-caller-name`}>
          <Input
            placeholder="Name der Anruferin / des Anrufers"
            value={callerName}
            onChange={(e) => setCallerName(e.target.value)}
            disabled={isLoading}
          />
        </Field>
        <Field density="form" label="Telefon" htmlFor={`${idPrefix}-caller-phone`}>
          <Input
            kind={PHONE_KIND}
            placeholder="+49 123 456789"
            value={callerPhone}
            onChange={(e) => setCallerPhone(e.target.value)}
            disabled={isLoading}
          />
        </Field>
      </FormPair>
      <FormPair>
        <Field density="form" label="E-Mail" htmlFor={`${idPrefix}-caller-email`}>
          <Input
            type="text"
            inputMode="email"
            placeholder="name@beispiel.de"
            value={callerEmail}
            onChange={(e) => setCallerEmail(e.target.value)}
            disabled={isLoading}
          />
        </Field>
        <Field density="form" label="Adresse" htmlFor={`${idPrefix}-caller-address`}>
          <Input
            placeholder="Straße, PLZ Ort"
            value={callerAddress}
            onChange={(e) => setCallerAddress(e.target.value)}
            disabled={isLoading}
          />
        </Field>
      </FormPair>
    </>
  );
}
