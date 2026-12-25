'use client';

import type { ReactElement } from 'react';
import { CheckCircle2, ExternalLink, Eye, Navigation, Phone, Save } from 'lucide-react';
import { usePathname } from 'next/navigation';

import {
  HandoverChecksSkeleton,
  HandoverCustomerSkeleton,
  HandoverHintsSkeleton,
  HandoverLinesSkeleton,
  HandoverNoteSkeleton,
  HandoverSourcesSkeleton,
} from '@/components/auftraege/handover/work-handover-skeletons';
import { RecordPage } from '@/components/shared/record-page';

const loading = (id: string, title: string, skeleton: ReactElement) => ({
  id,
  title,
  state: { kind: 'loading' as const, skeleton },
});

/** Route loading state of every handover page: the frame and the sections of `WorkHandoverReviewContent`. */
export function WorkHandoverPageSkeleton(): ReactElement {
  // A loading file receives no params; its path tells the job from the project, and the number unless it holds an id.
  const path = usePathname();
  const project = /\/uebergaben\/projekt\/|\/projekt\/[^/]+\/uebergabe$/.test(path);
  const segment = /\/([^/]+)\/uebergabe$/.exec(path)?.[1];
  const number = segment && decodeURIComponent(segment);
  return (
    <RecordPage
      variant="standard"
      back={{ label: 'Aufträge', href: '/auftraege' }}
      number={number ? `Übergabe ${number}` : 'Übergabe'}
      phoneNumber={number}
      state={{
        kind: 'loading',
        badges: true,
        customer: true,
        address: true,
        action: { label: project ? 'Projekt öffnen' : 'Auftrag öffnen', icon: ExternalLink },
        quick: [
          { label: 'Anrufen', icon: Phone },
          { label: 'Route', icon: Navigation },
        ],
        next: {
          action: { label: 'Freigeben und übergeben', icon: CheckCircle2 },
          detail: 'Kundenfähige Inhalte auswählen, prüfen und als unveränderliche Freigabe sichern.',
          hint: 'Wähle unten mindestens einen Inhalt aus. Dann öffnest du die Vorschau und gibst frei.',
          secondary: [{ label: 'Vorschau öffnen', icon: Eye }],
        },
        facts: [
          loading('kunde', 'Kunde', <HandoverCustomerSkeleton />),
          loading('einsatzort', 'Einsatzort', <HandoverLinesSkeleton widths={['w-1/2', 'w-3/4']} />),
          loading('arbeit', project ? 'Projekt' : 'Auftrag', <HandoverLinesSkeleton widths={['w-2/3']} />),
        ],
        main: [
          loading('pruefungen', 'Abschlussprüfungen', <HandoverChecksSkeleton />),
          {
            ...loading('inhalte', 'Inhalte der nächsten Freigabe', <HandoverSourcesSkeleton />),
            count: null,
            note: 'Arbeitsnachweise sind intern freigegeben. Dokumente müssen für das Kundenpaket bewusst ausgewählt werden.',
            action: { label: 'Entwurf speichern', icon: Save, onClick: () => undefined, disabled: true },
          },
          loading('freigabe', 'Freigabe', <HandoverNoteSkeleton />),
        ],
        side: {
          afterMain: [loading('hinweise', 'Hinweise', <HandoverHintsSkeleton />)],
        },
      }}
    />
  );
}
