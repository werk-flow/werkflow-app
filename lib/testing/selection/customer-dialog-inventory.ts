import type { DialogInventoryEntry } from './dialog-inventory';

/** Customer dialogs and their rendered audit paths. */
export const CUSTOMER_DIALOG_INVENTORY = {
  'components/kunden/client-removal-dialog.tsx#ClientRemovalDialog|{title}': {
    audits: [
      { route: '/kunden', role: 'admin', opener: 'customers.list-delete' },
      { route: '/kunden', role: 'admin', opener: 'customers.list-archive' },
      { route: '/kunden/[clientId]', role: 'admin', opener: 'customers.delete' },
      { route: '/kunden/[clientId]', role: 'admin', opener: 'customers.archive' },
    ],
  },
  "components/kunden/client-contact-dialog.tsx#ClientContactDialog|{contactDialog?.contactId ? 'Ansprechpartner bearbeiten' : 'Ansprechpartner hinzufügen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.contact' }],
    },
  "components/kunden/client-site-dialog.tsx#ClientSiteDialog|{siteDialog?.siteId ? 'Einsatzort bearbeiten' : 'Einsatzort hinzufügen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.site' }],
    },
  "components/kunden/client-condition-dialog.tsx#ClientConditionDialog|{newest ? 'Konditionen ändern' : 'Konditionen festlegen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.conditions' }],
    },
  'components/kunden/client-payment-terms-section.tsx#PaymentTermsDialog|Zahlungsbedingungen': {
    audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.payment-terms' }],
  },
  'components/kunden/client-site-roles-dialog.tsx#ClientSiteRolesDialog|Rollen am Einsatzort': {
    audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.site-roles' }],
  },
  'components/kunden/communication-preference-dialog.tsx#CommunicationPreferenceDialog|Kontaktpräferenz festhalten':
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.preference' }],
    },
  'components/kunden/communication-settings-dialog.tsx#CommunicationSettingsDialog|Allgemeine Kontaktvorgaben':
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.communication-settings' }],
    },
  'components/kunden/create-client-dialog.tsx#CreateClientDialog|Neuen Kunden anlegen': {
    audits: [{ route: '/kunden', role: 'admin', opener: 'customers.create' }],
  },
  "components/kunden/customer-follow-up-dialog.tsx#CustomerFollowUpDialog|{followUpDraft?.id ? 'Nachfassaktion bearbeiten' : 'Nachfassaktion anlegen'}":
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.follow-up' }],
    },
  'components/kunden/edit-client-dialog.tsx#EditClientDialog|Kunde bearbeiten': {
    audits: [
      { route: '/kunden', role: 'admin', opener: 'customers.edit' },
      { route: '/kunden/[clientId]', role: 'admin', opener: 'customers.detail-edit' },
    ],
  },
  'components/kunden/use-communication-contact-guard.tsx#useCommunicationContactGuard|Kontaktvorgabe prüfen':
    {
      audits: [{ route: '/kunden/[clientId]', role: 'admin', opener: 'customers.contact-guard' }],
    },
  'components/kunden/site-access-review-dialog.tsx#SiteAccessReviewDialog|{title}': {
    audits: [{ route: '/aufgaben', role: 'admin', opener: 'customers.site-access-review' }],
  },
} satisfies Record<string, DialogInventoryEntry>;
