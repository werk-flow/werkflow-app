'use client';

import { ClientSelectWithCreate } from '@/components/auftraege/shared/client-select-with-create';
import { SiteContactFields } from '@/components/auftraege/shared/site-contact-fields';
import { Field } from '@/components/ui/field';
import { RequestCallerFields } from './request-caller-fields';
import { RequestEquipmentField } from './request-equipment-field';
import type { CreateRequestForm } from './use-create-request-form';

interface CreateRequestCustomerFieldsProps {
  form: CreateRequestForm;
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
          showIcon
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
        <RequestCallerFields idPrefix="request" form={form} />
      )}
    </>
  );
}
