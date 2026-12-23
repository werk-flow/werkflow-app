'use client';

import { UserRound } from 'lucide-react';
import { FormPair } from '@/components/shared/form-layout';
import { ClientSelectWithCreate } from '@/components/auftraege/shared/client-select-with-create';
import { SiteContactFields } from '@/components/auftraege/shared/site-contact-fields';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RequestEquipmentField } from './request-equipment-field';
import type { CreateRequestForm } from './use-create-request-form';
import { PHONE_KIND } from '@/lib/ui/forgiving-input';

interface CreateRequestCustomerFieldsProps {
  form: CreateRequestForm;
}

/** The caller's data while the request has no customer yet. */
function CreateRequestCallerFields({ form }: CreateRequestCustomerFieldsProps) {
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
        <Field density="form" label="Name" htmlFor="request-caller-name">
          <Input
            placeholder="Name der Anruferin / des Anrufers"
            value={callerName}
            onChange={(e) => setCallerName(e.target.value)}
            disabled={isLoading}
          />
        </Field>
        <Field density="form" label="Telefon" htmlFor="request-caller-phone">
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
        <Field density="form" label="E-Mail" htmlFor="request-caller-email">
          <Input
            type="text"
            inputMode="email"
            placeholder="name@beispiel.de"
            value={callerEmail}
            onChange={(e) => setCallerEmail(e.target.value)}
            disabled={isLoading}
          />
        </Field>
        <Field density="form" label="Adresse" htmlFor="request-caller-address">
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

/** The customer with site and contact, or the caller data while no customer is chosen. */
export function CreateRequestCustomerFields({ form }: CreateRequestCustomerFieldsProps) {
  const {
    clientId,
    handleClientChange,
    siteId,
    handleSiteChange,
    equipmentId,
    setEquipmentId,
    contactId,
    setContactId,
    isLoading,
  } = form;

  return (
    <>
      <Field
        density="form"
        label="Kunde"
        htmlFor="request-client"
        description={
          !clientId
            ? 'Unbekannte Anrufer kannst du unten festhalten und später einem Kunden zuordnen.'
            : undefined
        }
      >
        <ClientSelectWithCreate
          icon={UserRound}
          value={clientId}
          onValueChange={handleClientChange}
          disabled={isLoading}
        />
      </Field>

      {clientId ? (
        <>
          <SiteContactFields
            density="form"
            pairs
            clientId={clientId}
            siteId={siteId}
            contactId={contactId}
            onSiteChange={handleSiteChange}
            onContactChange={setContactId}
            disabled={isLoading}
            idPrefix="request"
          />
          <RequestEquipmentField
            idPrefix="request"
            clientId={clientId}
            siteId={siteId}
            value={equipmentId}
            onChange={setEquipmentId}
            disabled={isLoading}
          />
        </>
      ) : (
        <CreateRequestCallerFields form={form} />
      )}
    </>
  );
}
