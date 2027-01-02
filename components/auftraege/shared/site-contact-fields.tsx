'use client';

import { useState, type ReactElement } from 'react';
import { MapPin } from 'lucide-react';

import { FormPair } from '@/components/shared/form-body';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/field';
import { useDialogChange } from '@/components/ui/open-dialog-context';
import { SearchableSelect, type SearchableSelectOption } from '@/components/ui/searchable-select';
import { SectionError } from '@/components/ui/section-error';
import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import { formatSiteAddress, type ClientContact, type ClientSite } from '@/lib/clients/types';
import { CreateSiteDialog } from './create-site-dialog';

interface SiteContactFieldsProps {
  clientId: string;
  siteId: string;
  contactId: string;
  onSiteChange: (siteId: string, site: ClientSite | null) => void;
  onContactChange: (contactId: string) => void;
  disabled?: boolean;
  idPrefix?: string;
  /** A customer without a work site offers „Einsatzort anlegen“, which selects the new site. */
  offerSiteCreation?: boolean;
  /**
   * `true` puts site and contact side by side. In the job form the customer precedes the site, and the
   * editable address follows the contact.
   */
  pairs?: true | { customer: ReactElement; address: ReactElement };
  density?: 'form';
}

/** The customer has no work site yet: one press creates the first one and selects it. */
function FirstSiteCreation({
  clientId,
  disabled,
  onCreated,
}: {
  clientId: string;
  disabled: boolean;
  onCreated: (site: ClientSite) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-1.5">
      <p className="text-xs text-muted-foreground">
        Für diesen Kunden ist kein aktiver Einsatzort hinterlegt.
      </p>
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)} disabled={disabled}>
        <MapPin className="size-4" />
        Einsatzort anlegen
      </Button>
      <CreateSiteDialog clientId={clientId} open={open} onOpenChange={setOpen} onCreated={onCreated} />
    </div>
  );
}

/**
 * The sites and contacts of one customer. A site created here is offered
 * before the relations are read again.
 */
function useCustomerRelations(clientId: string, siteId: string, contactId: string) {
  const [created, setCreated] = useState<{ clientId: string; site: ClientSite } | null>(null);
  // Relations belong to the customer they were read for; a change reads fresh.
  const relations = useClientRead({
    read: (signal) => readInBackground('client-relations', { clientId }, signal),
    deps: [clientId],
    enabled: clientId !== '',
    failureMessage: 'Einsatzorte und Ansprechpartner konnten nicht geladen werden.',
  });
  const readSites: ClientSite[] = relations.data?.sites ?? [];
  const createdSite = created?.clientId === clientId ? created.site : null;
  const sites =
    createdSite && !readSites.some((site) => site.id === createdSite.id)
      ? [...readSites, createdSite]
      : readSites;
  const contacts: ClientContact[] = relations.data?.contacts ?? [];
  const isLoading = relations.loading;
  const unavailable = isLoading ? 'Wird geladen…' : relations.failure ? 'Nicht verfügbar' : undefined;

  return {
    sites,
    siteOptions: savedRelationOptions(
      sites.map((site) => ({
        value: site.id,
        label: site.name,
        description: formatSiteAddress(site) || undefined,
      })),
      siteId,
      unavailable ?? 'Gespeicherter Einsatzort (deaktiviert)',
    ),
    contactOptions: savedRelationOptions(
      contacts.map((contact) => ({
        value: contact.id,
        label: contact.name,
        description: contact.role || undefined,
      })),
      contactId,
      unavailable ?? 'Gespeicherter Ansprechpartner (deaktiviert)',
    ),
    isLoading,
    unavailable,
    failure: relations.failure,
    addCreatedSite: (site: ClientSite) => setCreated({ clientId, site }),
  };
}

/** Keep a saved reference visible without offering deactivated entries as new choices. */
function savedRelationOptions(options: SearchableSelectOption[], value: string, missingLabel: string) {
  return value && !options.some((option) => option.value === value)
    ? [...options, { value, label: missingLabel }]
    : options;
}

// Einsatzort/Ansprechpartner pickers scoped to the selected customer.
// Paired fields keep their place until the customer is chosen.
export function SiteContactFields({
  clientId,
  siteId,
  contactId,
  onSiteChange,
  onContactChange,
  disabled = false,
  idPrefix = 'job',
  offerSiteCreation = false,
  pairs,
  density,
}: SiteContactFieldsProps) {
  const { sites, siteOptions, contactOptions, isLoading, unavailable, failure, addCreatedSite } =
    useCustomerRelations(clientId, siteId, contactId);
  const selectSite = useDialogChange(siteId, onSiteChange);

  if (!clientId && !pairs) return null;
  if (failure && !pairs) return <SectionError failure={failure} />;
  const placeholder = clientId ? unavailable : 'Wähle zuerst einen Kunden';
  const locked = !clientId || disabled || isLoading || Boolean(failure);
  const offersFirstSite =
    offerSiteCreation && Boolean(clientId) && !failure && !isLoading && sites.length === 0;

  const siteField = (
    <Field {...(density && { density })} label="Einsatzort" htmlFor={`${idPrefix}-site`}>
      <SearchableSelect
        icon={pairs ? MapPin : undefined}
        options={siteOptions}
        value={siteId}
        onChange={(nextSiteId) => {
          const site = sites.find((entry) => entry.id === nextSiteId) ?? null;
          selectSite(nextSiteId, site);
        }}
        placeholder={placeholder ?? 'Kein Einsatzort'}
        searchPlaceholder="Einsatzort suchen…"
        emptyMessage="Kein Einsatzort gefunden"
        allowNone
        noneLabel="Kein Einsatzort"
        disabled={locked}
      />
      {offersFirstSite && (
        <FirstSiteCreation
          clientId={clientId}
          disabled={disabled}
          onCreated={(site) => {
            addCreatedSite(site);
            selectSite(site.id, site);
          }}
        />
      )}
    </Field>
  );
  const contactField = (
    <Field
      {...(density && { density })}
      label={pairs ? 'Ansprechperson' : 'Ansprechpartner'}
      htmlFor={`${idPrefix}-contact`}
    >
      <SearchableSelect
        options={contactOptions}
        value={contactId}
        onChange={onContactChange}
        placeholder={placeholder ?? 'Kein Ansprechpartner'}
        searchPlaceholder="Ansprechpartner suchen…"
        emptyMessage="Kein Ansprechpartner gefunden"
        allowNone
        noneLabel="Kein Ansprechpartner"
        disabled={locked}
      />
    </Field>
  );
  return arrangeRelations(pairs, siteField, contactField, failure && <SectionError failure={failure} />);
}

function arrangeRelations(
  pairs: SiteContactFieldsProps['pairs'],
  siteField: ReactElement,
  contactField: ReactElement,
  error: ReactElement | null,
) {
  if (!pairs)
    return (
      <>
        {siteField}
        {contactField}
      </>
    );
  if (pairs === true)
    return (
      <>
        <FormPair>
          {siteField}
          {contactField}
        </FormPair>
        {error}
      </>
    );
  return (
    <>
      <FormPair>
        {pairs.customer}
        {siteField}
      </FormPair>
      {error}
      <FormPair>
        {contactField}
        {pairs.address}
      </FormPair>
    </>
  );
}
