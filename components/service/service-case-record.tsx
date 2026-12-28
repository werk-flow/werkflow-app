import type { ReactNode } from 'react';
import { CalendarClock, FileCheck2, History, LinkIcon, MapPin, Pencil, Phone } from 'lucide-react';

import { FormPair } from '@/components/shared/form-pair';
import { SectionTitle } from '@/components/shared/section-title';

export const casePath = {
  back: { label: 'Service', href: '/service' },
  crumbs: [{ label: 'Servicefälle', href: '/service/faelle' }],
};

export const editCase = { id: 'bearbeiten', label: 'Bearbeiten', icon: Pencil };
export const callContact = { id: 'anrufen', label: 'Anrufen', icon: Phone };
export const routeToSite = { id: 'route', label: 'Route', icon: MapPin };
export const planFollowUp = { id: 'nachfassen', icon: CalendarClock, label: 'Nachfassaktion anlegen' };
export const caseDocumentNote =
  'Dokumente werden aus der zentralen Ablage verknüpft. Es entsteht keine Dateikopie.';
export const followUpDetail =
  'Plane eine Büro-, Gewährleistungs- oder Kundenrückfrage als bestehende Nachfassaktion.';
export const newJobNote =
  'Lege den Auftrag im bestehenden Auftragsbereich an und ordne ihn anschließend hier zu.';
export const newJobLabel = 'Auftrag anlegen';

export const evidenceHeading = {
  title: 'Arbeitsnachweise',
  note: 'Exakte Versionen aus dem zugeordneten Auftrag.',
};
export const linkEvidence = { label: 'Verknüpfen', icon: FileCheck2, outline: true } as const;
export const relationsHeading = {
  title: 'Zusammenhänge',
  note: 'Duplikate und Folgefälle bleiben als eigene Vorgänge erhalten.',
};
export const noRelations = {
  title: 'Noch keine verwandten Servicefälle.',
  reason: 'Dieser Fall steht für sich.',
  nextStep: 'Ist er ein Duplikat oder ein Folgefall, verbinde ihn über „Verknüpfen“.',
};
export const linkRelation = { label: 'Verknüpfen', icon: LinkIcon, outline: true } as const;

export function CaseHistoryTitle() {
  return (
    <SectionTitle as="h2" icon={<History aria-hidden className="size-4" />} className="text-foreground">
      Verlauf
    </SectionTitle>
  );
}

export function Assessment({ label, children }: { label: string; children: ReactNode }) {
  return (
    <dl>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="whitespace-pre-wrap">{children}</dd>
    </dl>
  );
}

/** The assessment's words around its values, which its loading view shows as well. */
export function AssessmentFrame({
  charge,
  access,
  triage,
  children,
}: {
  charge: ReactNode;
  access: ReactNode;
  triage: ReactNode;
  children?: ReactNode;
}) {
  return (
    <>
      <FormPair>
        <Assessment label="Vorläufiger Kostenkontext">{charge}</Assessment>
        <Assessment label="Zugang und Hinweise vor Ort">{access}</Assessment>
      </FormPair>
      <Assessment label="Interne Einschätzung">{triage}</Assessment>
      {children}
      <p className="text-action text-muted-foreground">
        Diese Einordnung dient nur der Einsatzplanung. Sie ist keine rechtliche Gewährleistungs- oder
        endgültige Kostenentscheidung.
      </p>
    </>
  );
}
