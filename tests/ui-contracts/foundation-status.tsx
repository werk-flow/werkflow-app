import type { ReactNode } from 'react';
import type { StatusDomain, StatusStates } from '@/components/auftraege/status-classes';
import { StatusPill } from '@/components/ui/badge';
import { JOB_PRIORITY_LABELS, JOB_STATUS_LABELS, PROJECT_STATUS_LABELS } from '@/lib/jobs/types';
import { MAINTENANCE_SCOPE_OUTCOME_LABELS } from '@/lib/maintenance/types';
import {
  EXTRA_DECISION_LABELS,
  EXTRA_LEAD_STATE_LABELS,
  EXTRA_PRICE_STATUS_LABELS,
} from '@/lib/orders/extra-types';
import { getCoverageStatusLabel } from '@/lib/qualifications/types';
import { REQUEST_STATUS_LABELS, REQUEST_URGENCY_LABELS } from '@/lib/requests/types';
import { WORK_ARTIFACT_STATUS_LABELS } from '@/lib/work-artifacts/types';
import { WORK_HANDOVER_STATE_LABELS } from '@/lib/work-handover/types';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import { PHASE_LABELS } from '@/components/on-call/on-call-labels';
import { STATUS_LABELS as TIME_ENTRY_LABELS } from '@/components/zeiterfassung/entry-history-labels';
import { CALENDAR_DISPATCH_STATE_LABELS } from '@/lib/calendar/board';
import { DELIVERY_STATE_LABELS } from '@/lib/delivery/delivery-types';
import { DISPATCH_RECIPIENT_STATE_LABELS } from '@/lib/dispatch/types';
import { ARTICLE_PRICE_STATE_LABELS } from '@/lib/inventory/article-terms-format';
import { PURCHASE_ORDER_STATE_LABELS } from '@/lib/inventory/order-schemas';
import { INVENTORY_STOCK_STATUS_LABELS, JOB_MATERIAL_STATUS_LABELS } from '@/lib/inventory/types';
import { INVOICE_STATUS_LABELS } from '@/lib/invoices/types';
import { OFFER_STATUS_LABELS } from '@/lib/offers/types';
import { Block, Columns, Group, Row } from './foundation-parts';

type Words<D extends StatusDomain> = { title: string; words: Readonly<Record<StatusStates[D], string>> };

/** Typed by the status map: a domain or a state that the map gains fails the typecheck until it has its word here. */
const DOMAINS: { readonly [D in StatusDomain]: Words<D> } = {
  work: { title: 'Arbeitsstand', words: { ...WORK_EXECUTION_LABELS, unknown: 'Arbeitsstand unbekannt' } },
  job: { title: 'Auftrag aus dem Altbestand', words: JOB_STATUS_LABELS },
  project: { title: 'Projekt', words: PROJECT_STATUS_LABELS },
  priority: { title: 'Priorität eines Auftrags', words: JOB_PRIORITY_LABELS },
  fieldPriority: { title: 'Priorität auf dem Einsatz', words: JOB_PRIORITY_LABELS },
  planning: { title: 'Planung', words: { planned: 'Geplant', unplanned: 'Nicht geplant' } },
  startReadiness: {
    title: 'Startbereitschaft',
    words: {
      ready: 'Startbereit',
      not_ready: 'Nicht startbereit',
      unplanned: 'Kein Termin',
      unknown: 'Startbereitschaft unbekannt',
    },
  },
  readinessCheck: {
    title: 'Prüfpunkt der Einsatzbereitschaft',
    words: { ok: 'Erfüllt', warning: 'Prüfen', unknown: 'Nicht bewertet' },
  },
  blocker: { title: 'Hindernis', words: { blocker: '1 Blocker', parking: 'Geparkt' } },
  qualificationCoverage: {
    title: 'Geforderte Qualifikation',
    words: {
      covered: getCoverageStatusLabel('covered'),
      unconfirmed: getCoverageStatusLabel('unconfirmed'),
      expired: getCoverageStatusLabel('expired'),
      not_yet_valid: getCoverageStatusLabel('not_yet_valid'),
      missing: getCoverageStatusLabel('missing'),
    },
  },
  instruction: { title: 'Anweisung', words: { done: 'Erledigt' } },
  artifact: { title: 'Arbeitsnachweis', words: WORK_ARTIFACT_STATUS_LABELS },
  deviceDraft: {
    title: 'Entwurf auf dem Gerät',
    words: {
      on_device: 'Entwurf auf dem Gerät',
      sending: 'Wird übertragen …',
      not_sent: 'Nicht übertragen',
      no_access: 'Kein Zugriff mehr',
      unreadable: 'Nicht lesbar',
    },
  },
  handover: { title: 'Übergabe', words: WORK_HANDOVER_STATE_LABELS },
  extraPrice: { title: 'Preis eines Nachtrags', words: EXTRA_PRICE_STATUS_LABELS },
  extraDecision: { title: 'Entscheidung zu einem Nachtrag', words: EXTRA_DECISION_LABELS },
  extraLead: { title: 'Nachtrag bei der Projektleitung', words: EXTRA_LEAD_STATE_LABELS },
  billingReview: {
    title: 'Abrechnungsprüfung',
    words: {
      open: 'Offen 2 Std.',
      reviewed: 'Vollständig geprüft',
      credit: 'Gutschrift 1 Std.',
      over_reviewed: 'Mehr geprüft als verbraucht',
    },
  },
  siteAccessProposal: {
    title: 'Hinweis zum Zugang',
    words: { open: 'Hinweis beim Büro', accepted: 'Hinweis übernommen', rejected: 'Hinweis abgelehnt' },
  },
  maintenanceOutcome: { title: 'Ergebnis eines Wartungsbesuchs', words: MAINTENANCE_SCOPE_OUTCOME_LABELS },
  shopBasket: {
    title: 'Empfangener Warenkorb',
    words: { bestellt: 'Im Shop bestellt', warenkorb: 'Nur Warenkorb' },
  },
  request: { title: 'Anfrage', words: REQUEST_STATUS_LABELS },
  requestUrgency: { title: 'Dringlichkeit einer Anfrage', words: REQUEST_URGENCY_LABELS },
  requestCallback: { title: 'Rückruf', words: { overdue: 'Rückruf überfällig' } },
  offer: { title: 'Angebot', words: { ...OFFER_STATUS_LABELS, expired: 'Abgelaufen' } },
  offerAcceptance: {
    title: 'Annahme eines Angebots',
    words: { late: 'Nach Ablauf der Gültigkeit', withdrawn: 'Zurückgenommen' },
  },
  offerRevision: { title: 'Ältere Fassung eines Angebots', words: { replaced: 'Ersetzt durch Revision 2' } },
  aiDraft: { title: 'Entwurf von WerkFlow KI', words: { draft: 'KI-Entwurf' } },
  priceVersion: {
    title: 'Preis oder Kondition über die Zeit',
    words: { aktuell: 'Gilt heute', kommend: 'Kommt', frueher: 'Früher', ersetzt: 'Ersetzt' },
  },
  articlePrice: { title: 'Einkaufspreis eines Artikels', words: ARTICLE_PRICE_STATE_LABELS },
  archive: { title: 'Archivierter Katalogeintrag', words: { archived: 'Archiviert' } },
  workTemplate: {
    title: 'Arbeitsvorlage',
    words: { draft: 'Entwurf', published: 'Veröffentlicht', archived: 'Archiviert' },
  },
  invoice: {
    title: 'Rechnung',
    words: {
      entwurf: INVOICE_STATUS_LABELS.entwurf,
      submitted: INVOICE_STATUS_LABELS.zur_freigabe,
      ausgestellt: INVOICE_STATUS_LABELS.ausgestellt,
      storniert: INVOICE_STATUS_LABELS.storniert,
    },
  },
  invoiceSource: { title: 'Quelle einer Rechnungszeile', words: { archived: 'Archiviert' } },
  invoiceSeries: { title: 'Nummernkreis', words: { inactive: 'Inaktiv' } },
  delivery: { title: 'Zustellung einer E-Mail', words: DELIVERY_STATE_LABELS },
  supplierReference: { title: 'Lieferant eines Artikels', words: { preferred: 'Bevorzugt' } },
  articleUnit: { title: 'Einheit eines Artikels', words: { check: 'Einheit prüfen' } },
  stock: { title: 'Bestand', words: INVENTORY_STOCK_STATUS_LABELS },
  jobMaterial: { title: 'Material eines Auftrags', words: JOB_MATERIAL_STATUS_LABELS },
  jobMaterialTake: {
    title: 'Entnahme für einen Auftrag',
    words: { unplanned: 'Direkt entnommen', reservation_shortened: 'Reservierung gekürzt' },
  },
  materialQuantity: {
    title: 'Menge einer Materialzeile',
    words: { planned: 'Bedarf 4 Stk.', booked: '3 Stk. entnommen', billable: 'Abrechenbar 3 Stk.' },
  },
  purchaseOrder: { title: 'Bestellung', words: PURCHASE_ORDER_STATE_LABELS },
  stockCount: { title: 'Inventur', words: { open: 'Offen', booked: 'Gebucht' } },
  importRow: {
    title: 'Zeile eines Imports',
    words: { rejected: 'Abgelehnt', missing_location: 'Ohne Lager', new: 'Neu', existing: 'Vorhanden' },
  },
  calendarVisit: {
    title: 'Termin im Kalender',
    words: {
      scheduled: 'Geplant',
      skipped: 'Ausgelassen',
      cancelled: 'Abgesagt',
    },
  },
  calendarDispatch: { title: 'Einsatz im Kalender', words: CALENDAR_DISPATCH_STATE_LABELS },
  dispatchRecipient: { title: 'Antwort auf einen Einsatz', words: DISPATCH_RECIPIENT_STATE_LABELS },
  communicationPreference: {
    title: 'Kontaktweg eines Kunden',
    words: { allowed: 'Erlaubt', disallowed: 'Nicht erlaubt', unknown: 'Nicht bekannt' },
  },
  followUp: { title: 'Wiedervorlage', words: { overdue: 'Überfällig', reassign: 'Neu zuweisen' } },
  onCallShift: { title: 'Bereitschaft', words: PHASE_LABELS },
  clockEvent: {
    title: 'Stempelung auf dem Gerät',
    words: {
      pending: 'Wartet auf Netz',
      set_aside: 'Beiseitegelegt',
      failed: 'Nicht übertragen',
      conflict: 'Konflikt',
      correction: 'Korrektur nötig',
      unreadable: 'Nicht lesbar',
    },
  },
  timeEntry: { title: 'Zeiteintrag', words: { ...TIME_ENTRY_LABELS, draft: 'Neu' } },
};

const keys = <Key extends string>(record: Readonly<Record<Key, unknown>>): Key[] => {
  const result: Key[] = [];
  for (const key in record) result.push(key);
  return result;
};

function DomainPills<D extends StatusDomain>({ domain }: { domain: D }): ReactNode {
  const { title, words } = DOMAINS[domain];
  return (
    <Group title={title}>
      <Row>
        {keys(words).map((state) => (
          <StatusPill<D> key={state} domain={domain} state={state}>
            {words[state]}
          </StatusPill>
        ))}
      </Row>
    </Group>
  );
}

export function StatusBlock(): ReactNode {
  return (
    <Block
      title="Zustände als Pill"
      purpose="Welche Farbe welcher Zustand trägt. Die Farben kommen aus derselben Zuordnung wie in Listen und Details."
    >
      <Columns width={320}>
        {keys(DOMAINS).map((domain) => (
          <DomainPills key={domain} domain={domain} />
        ))}
      </Columns>
    </Block>
  );
}
