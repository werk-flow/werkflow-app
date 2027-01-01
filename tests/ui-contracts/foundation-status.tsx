import type { ReactElement, ReactNode } from 'react';
import type { StatusDomain, StatusRef, StatusStates } from '@/components/auftraege/status-classes';
import { StatusPill } from '@/components/ui/badge';
import { ACCOUNTING_HANDOVER_LABELS } from '@/lib/accounting/months';
import { JOB_PRIORITY_LABELS, JOB_STATUS_LABELS, PROJECT_STATUS_LABELS } from '@/lib/jobs/types';
import {
  MAINTENANCE_COVERAGE_STATUS_LABELS,
  MAINTENANCE_DUE_STATUS_LABELS,
  MAINTENANCE_PLAN_STATUS_LABELS,
  MAINTENANCE_SCOPE_OUTCOME_LABELS,
} from '@/lib/maintenance/types';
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
import { CALENDAR_DISPATCH_STATE_LABELS } from '@/lib/calendar/board';
import { DELIVERY_STATE_LABELS } from '@/lib/delivery/delivery-types';
import { DISPATCH_RECIPIENT_STATE_LABELS } from '@/lib/dispatch/types';
import { ARTICLE_PRICE_STATE_LABELS } from '@/lib/inventory/article-terms-format';
import { PURCHASE_ORDER_STATE_LABELS } from '@/lib/inventory/order-schemas';
import { INVENTORY_STOCK_STATUS_LABELS, JOB_MATERIAL_STATUS_LABELS } from '@/lib/inventory/types';
import { INVOICE_STATUS_LABELS } from '@/lib/invoices/types';
import { incomingLabels } from '@/lib/incoming-invoices/list';
import { OFFER_STATUS_LABELS } from '@/lib/offers/types';
import {
  ACCESS_STATE_LABELS,
  EMPLOYMENT_LIFECYCLE_LABELS,
  REQUIREMENT_STATE_LABELS,
} from '@/lib/personnel/lifecycle';
import { ACCESS_STATE_LABELS as LIST_ACCESS_LABELS, EMPLOYMENT_STATE_LABELS } from '@/lib/personnel/types';
import { PROBLEM_REPORT_STATUS_LABELS } from '@/lib/problem-reports/messages';
import { PROBLEM_REPORT_BUCKET_LABELS } from '@/lib/problem-reports/support-messages';
import { SERVICE_CASE_STATUS_LABELS } from '@/lib/service-cases/types';
import { PERIOD_STATE_LABELS } from '@/lib/time-accounts/presentation';
import { TIME_CORRECTION_STATUS_LABELS } from '@/lib/time-corrections/types';
import { TIME_ENTRY_STATUS_LABELS } from '@/lib/time-tracking/types';
import { VACATION_STATUS_LABELS } from '@/lib/vacation/types';
import { Block, Columns, Group, Row } from './foundation-parts';

type Words<D extends StatusDomain> = { title: string; words: Readonly<Record<StatusStates[D], string>> };

/** Typed by the status map: a domain or a state that the map gains fails the typecheck until it has its word here. */
const DOMAINS: { readonly [D in StatusDomain]: Words<D> } = {
  work: { title: 'Arbeitsstand', words: { ...WORK_EXECUTION_LABELS, unknown: 'Arbeitsstand unbekannt' } },
  job: { title: 'Auftrag aus dem Altbestand', words: JOB_STATUS_LABELS },
  project: { title: 'Projekt', words: PROJECT_STATUS_LABELS },
  priority: {
    title: 'Priorität, außer „Hoch“',
    words: { mittel: JOB_PRIORITY_LABELS.mittel, niedrig: JOB_PRIORITY_LABELS.niedrig },
  },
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
    words: { bestellt: 'Im Shop bestellt', warenkorb: 'Nur Warenkorb', unklar: 'Bestellung unklar' },
  },
  request: { title: 'Anfrage', words: REQUEST_STATUS_LABELS },
  requestUrgency: {
    title: 'Dringlichkeit einer Anfrage, außer „Hoch“ und „Notfall“',
    words: { niedrig: REQUEST_URGENCY_LABELS.niedrig, normal: REQUEST_URGENCY_LABELS.normal },
  },
  offer: { title: 'Angebot', words: { ...OFFER_STATUS_LABELS, expired: 'Abgelaufen' } },
  offerAcceptance: {
    title: 'Annahme eines Angebots',
    words: { late: 'Nach Ablauf der Gültigkeit', withdrawn: 'Zurückgenommen' },
  },
  offerRevision: { title: 'Ältere Fassung eines Angebots', words: { replaced: 'Ersetzt durch Revision 2' } },
  aiDraft: { title: 'Entwurf von WerkFlow KI', words: { draft: 'KI-Entwurf' } },
  aiApproval: { title: 'Änderung von WerkFlow KI', words: { pending: 'Wartet auf dich' } },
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
  accountingHandover: { title: 'DATEV-Übergabe', words: ACCOUNTING_HANDOVER_LABELS },
  invoice: {
    title: 'Rechnung',
    words: {
      entwurf: INVOICE_STATUS_LABELS.entwurf,
      submitted: INVOICE_STATUS_LABELS.zur_freigabe,
      ausgestellt: INVOICE_STATUS_LABELS.ausgestellt,
      storniert: INVOICE_STATUS_LABELS.storniert,
    },
  },
  incomingInvoice: {
    title: 'Eingangsrechnung',
    words: {
      to_check: incomingLabels.to_check,
      approved: incomingLabels.approved,
      disputed: incomingLabels.disputed,
      rejected: incomingLabels.rejected,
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
  calendarDispatch: {
    title: 'Einsatz im Kalender',
    words: {
      nicht_gesendet: `Einsatz ${CALENDAR_DISPATCH_STATE_LABELS.nicht_gesendet}`,
      ausstehend: `Einsatz ${CALENDAR_DISPATCH_STATE_LABELS.ausstehend}`,
      bestaetigt: `Einsatz ${CALENDAR_DISPATCH_STATE_LABELS.bestaetigt}`,
      uebernommen: `Einsatz ${CALENDAR_DISPATCH_STATE_LABELS.uebernommen}`,
      rueckfrage: `Einsatz ${CALENDAR_DISPATCH_STATE_LABELS.rueckfrage}`,
      nicht_moeglich: `Einsatz ${CALENDAR_DISPATCH_STATE_LABELS.nicht_moeglich}`,
    },
  },
  dispatchRecipient: { title: 'Antwort auf einen Einsatz', words: DISPATCH_RECIPIENT_STATE_LABELS },
  communicationPreference: {
    title: 'Kontaktweg eines Kunden',
    words: { allowed: 'Erlaubt', disallowed: 'Nicht erlaubt', unknown: 'Nicht bekannt' },
  },
  invitation: {
    title: 'Einladung',
    words: { pending: 'Ausstehend', accepted: 'Akzeptiert', expired: 'Abgelaufen', cancelled: 'Storniert' },
  },
  employment: { title: 'Beschäftigung in der Mitarbeiterliste', words: EMPLOYMENT_STATE_LABELS },
  employmentLifecycle: {
    title: 'Beschäftigung in der Personalakte',
    words: { ...EMPLOYMENT_LIFECYCLE_LABELS, not_set_up: 'Nicht eingerichtet' },
  },
  access: { title: 'Zugang in der Mitarbeiterliste', words: LIST_ACCESS_LABELS },
  organizationAccess: { title: 'Zugang in der Personalakte', words: ACCESS_STATE_LABELS },
  requirement: { title: 'Anforderung im Onboarding', words: REQUIREMENT_STATE_LABELS },
  onboardingTemplate: {
    title: 'Onboarding-Vorlage',
    words: { draft: 'Entwurf', published: 'Veröffentlicht', archived: 'Archiviert' },
  },
  ownQualification: {
    title: 'Eigene Qualifikation',
    words: { valid: 'Gültig', future: 'Noch nicht gültig', expired: 'Abgelaufen' },
  },
  presence: {
    title: 'Anwesenheit',
    words: {
      working: 'Arbeitet',
      working_pending: 'Arbeitet (ausstehend)',
      on_break: 'Macht Pause',
      clocked_out: 'Nicht eingestempelt',
      unknown: 'Status nicht geladen',
    },
  },
  validity: {
    title: 'Beschäftigungsbedingung oder Arbeitsplan',
    words: { current: 'Aktuell', scheduled: 'Geplant', past: 'Früher' },
  },
  sickness: { title: 'Krankmeldung', words: { reported: 'Aktiv', cancelled: 'Storniert' } },
  schoolDays: {
    title: 'Berufsschultage',
    words: { active: 'Aktiv', ended: 'Beendet', cancelled: 'Storniert' },
  },
  onCallShift: { title: 'Bereitschaft', words: PHASE_LABELS },
  delegation: {
    title: 'Vertretung',
    words: { planned: 'Geplant', active: 'Zeitlich begrenzt', ended: 'Beendet', removed: 'Entfernt' },
  },
  responsibility: {
    title: 'Eigene Verantwortung',
    words: { held: 'Aktuell verantwortlich', not_held: 'Nicht verantwortlich' },
  },
  maintenancePlan: {
    title: 'Wartungsplan',
    words: { ...MAINTENANCE_PLAN_STATUS_LABELS, archived: 'Archiviert' },
  },
  maintenanceCoverage: { title: 'Anlage im Wartungsvertrag', words: MAINTENANCE_COVERAGE_STATUS_LABELS },
  maintenanceDue: { title: 'Fällige Wartung', words: MAINTENANCE_DUE_STATUS_LABELS },
  serviceCase: { title: 'Servicefall', words: SERVICE_CASE_STATUS_LABELS },
  contractRenewal: {
    title: 'Vertrag nach einem Gerätetausch',
    words: { done: 'Neuer Vertrag und Plan angelegt' },
  },
  subscription: {
    title: 'Abo',
    words: {
      active: 'Aktiv',
      ending: 'Gekündigt zum 31.12.2026',
      payment_open: 'Zahlung offen',
      ended: 'Beendet',
      unknown: 'Wird aktualisiert',
    },
  },
  exportPart: {
    title: 'Teil eines Datenexports',
    words: {
      pending: 'Ausstehend',
      building: 'Wird erstellt',
      ready: 'Bereit bis 31.12.2026',
      failed: 'Fehlgeschlagen',
      expired: 'Gelöscht',
    },
  },
  wholesalerAccess: {
    title: 'Zugang zum Großhändler',
    words: { set_up: 'Zugang eingerichtet', missing: 'Nicht eingerichtet' },
  },
  problemReport: { title: 'Problemmeldung', words: PROBLEM_REPORT_STATUS_LABELS },
  problemReportBucket: { title: 'Einordnung einer Problemmeldung', words: PROBLEM_REPORT_BUCKET_LABELS },
  clockEvent: {
    title: 'Stempelung auf dem Gerät',
    words: {
      pending: 'Wartet auf Netz',
      set_aside: 'Beiseitegelegt',
      failed: 'Nicht übertragen',
      correction: 'Korrektur nötig',
      unreadable: 'Nicht lesbar',
    },
  },
  timeEntry: { title: 'Zeiteintrag', words: { ...TIME_ENTRY_STATUS_LABELS, draft: 'Neu' } },
  timeCorrection: { title: 'Zeitkorrektur', words: TIME_CORRECTION_STATUS_LABELS },
  timePeriod: { title: 'Zeitperiode', words: PERIOD_STATE_LABELS },
  timePolicy: { title: 'Arbeitszeitregel', words: { in_force: 'Gilt heute', planned: 'Geplant' } },
  vacation: { title: 'Urlaubsantrag', words: VACATION_STATUS_LABELS },
};

const keys = <Key extends string>(record: Readonly<Record<Key, unknown>>): Key[] => {
  const result: Key[] = [];
  for (const key in record) result.push(key);
  return result;
};

function domainPills<D extends StatusDomain>(domain: D): { word: string; pill: ReactElement }[] {
  const { words } = DOMAINS[domain];
  return keys(words).map((state) => ({
    word: words[state],
    pill: (
      <StatusPill<D> key={state} domain={domain} state={state}>
        {words[state]}
      </StatusPill>
    ),
  }));
}

/** Every state of the map with its word, for lib/ui/status-families.test.tsx. */
export function statusSamples(): { word: string; pill: ReactElement }[] {
  return keys(DOMAINS).flatMap((domain) => domainPills(domain));
}

/** The families with what each one says. The pill of each is a state that bears the family's name or is close to it. */
const FAMILIES: readonly { name: string; means: string; pill: StatusRef }[] = [
  {
    name: 'Offen',
    means: 'Noch nicht begonnen: Es ist noch nichts passiert.',
    pill: { domain: 'request', state: 'offen' },
  },
  {
    name: 'Geplant',
    means: 'Hat einen Termin.',
    pill: { domain: 'planning', state: 'planned' },
  },
  {
    name: 'In Ausführung',
    means: 'Läuft gerade, jetzt.',
    pill: { domain: 'work', state: 'in_progress' },
  },
  {
    name: 'Wartet',
    means: 'Unterbrochen, oder es wartet auf jemanden.',
    pill: { domain: 'work', state: 'interrupted' },
  },
  {
    name: 'Erledigt',
    means: 'Fertig: Es ist nichts mehr zu tun.',
    pill: { domain: 'instruction', state: 'done' },
  },
  {
    name: 'Geparkt',
    means: 'Bewusst zurückgestellt, ohne Termin.',
    pill: { domain: 'job', state: 'geparkt' },
  },
  {
    name: 'Problem',
    means: 'Etwas läuft schief oder ging nicht durch: Es braucht bald jemanden.',
    pill: { domain: 'artifact', state: 'rejected' },
  },
  {
    name: 'Ohne Familie',
    means: 'Eine Art, eine Menge, eine Version, ob etwas gilt, oder ein Zustand, den niemand kennt.',
    pill: { domain: 'validity', state: 'current' },
  },
];

export function StatusBlock(): ReactNode {
  return (
    <Block
      title="Zustände als Pill"
      purpose="Jeder Zustand gehört zu einer von sieben Familien. Eine Familie hat eine Farbe, ein Zeichen und eine Bedeutung; das Wort darf zu seinem Platz passen."
    >
      <Columns width={320}>
        {FAMILIES.map(({ name, means, pill }) => (
          <Group key={name} title={name} note={means}>
            <Row>
              <StatusPill {...pill}>{name}</StatusPill>
            </Row>
          </Group>
        ))}
      </Columns>
      <Columns width={320}>
        {keys(DOMAINS).map((domain) => (
          <Group key={domain} title={DOMAINS[domain].title}>
            <Row>{domainPills(domain).map(({ pill }) => pill)}</Row>
          </Group>
        ))}
      </Columns>
    </Block>
  );
}
