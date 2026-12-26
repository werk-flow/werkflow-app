'use client';

import {
  ClientSelectWithCreate,
  useDraftClient,
} from '@/components/auftraege/shared/client-select-with-create';
import { SiteContactFields } from '@/components/auftraege/shared/site-contact-fields';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { ClientSelectItem } from '@/components/auftraege/shared/client-select-with-create';
import type { ClientRequest } from '@/lib/requests/types';
import type { ConvertRequestForm } from './use-convert-request-form';

interface ConvertRequestCustomerFieldsProps {
  request: ClientRequest;
  /** The request's customer as the page shows it, labelled before the server answers. */
  requestClient: ClientSelectItem | null;
  form: ConvertRequestForm;
}

/** What the customer field says: an offer keeps the request's customer, work may take another. */
function customerHint(request: ClientRequest, target: ConvertRequestForm['target']): string | undefined {
  if (target === 'offer') {
    return request.clientId
      ? 'Das Angebot geht an den Kunden der Anfrage.'
      : 'Ein Angebot geht an den Kunden der Anfrage. Ordne ihn der Anfrage zuerst zu.';
  }
  return request.clientId
    ? undefined
    : `Die Anfrage kam von ${request.callerName || 'einem unbekannten Anrufer'}. Wähle den passenden Kunden oder lege ihn neu an.`;
}

/** Customer, work site and contact of the conversion target, and a job's address. */
export function ConvertRequestCustomerFields({
  request,
  requestClient,
  form,
}: ConvertRequestCustomerFieldsProps) {
  const { target, isLoading: disabled } = form;
  const draft = useDraftClient(requestClient ?? undefined, (nextClientId) => {
    form.setClientId(nextClientId);
    form.setSiteId('');
    form.setContactId('');
  });
  // Each target opens a new picker, which reads the customer's name again. Until then it shows the name
  // the dialog knows, the chosen or the request's customer, and never the bare id.
  const namedClient =
    form.clientId === ''
      ? null
      : ([draft.selectedClient, requestClient].find((client) => client?.id === form.clientId) ?? {
          id: form.clientId,
          name: 'Ausgewählter Kunde',
        });
  const customer = (
    <Field
      density="form"
      label="Kunde"
      htmlFor="convert-client"
      required
      error={form.clientError}
      description={customerHint(request, target)}
    >
      <ClientSelectWithCreate
        showIcon
        selectedClient={namedClient}
        value={form.clientId}
        onValueChange={draft.onValueChange}
        // An offer is for the request's customer; the request names it.
        disabled={disabled || target === 'offer'}
      />
    </Field>
  );
  const address = (
    <Field density="form" label="Ort" htmlFor="convert-location">
      <Input
        placeholder="Straße, PLZ Ort"
        value={form.location}
        onChange={(event) => form.setLocation(event.target.value)}
        disabled={disabled}
      />
    </Field>
  );

  return (
    <>
      {target !== 'job' && customer}
      <SiteContactFields
        density="form"
        pairs={target === 'job' ? { customer, address } : true}
        clientId={form.clientId}
        siteId={form.siteId}
        contactId={form.contactId}
        onSiteChange={(nextSiteId, site) => {
          form.setSiteId(nextSiteId);
          if (target === 'job' && site) {
            const cityLine = [site.postalCode, site.city].filter(Boolean).join(' ');
            form.setLocation([site.street, cityLine].filter(Boolean).join(', '));
          }
        }}
        onContactChange={form.setContactId}
        disabled={disabled}
        idPrefix="convert"
        offerSiteCreation
      />
    </>
  );
}
