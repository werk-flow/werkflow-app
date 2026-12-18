import { Anchor, Plus, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { KindIcon } from '@/components/ui/kind-icon';
import { Marker } from '@/components/ui/marker';

// The page of the drift check's planted-defect proofs (drift-measures.spec.ts): registry parts in their
// own sizes, text on the scale and token colours, plus the one fault the spec names.

/** Each fault breaks one rule of Grundlagen. */
const DRIFT_FAULTS = {
  'resized-button': (
    <Button variant="outline" style={{ height: 42 }}>
      Speichern
    </Button>
  ),
  'off-scale-text': <p style={{ fontSize: 19 }}>Zwischenstand</p>,
  'stray-text-colour': <p style={{ color: '#7a2be2' }}>Lila</p>,
  // A text token at 70 %, as an opacity modifier writes it (the stylesheet holds only the classes the app uses).
  'faded-text': <p style={{ color: 'color-mix(in oklab, var(--foreground) 70%, transparent)' }}>Blass</p>,
  'stray-fill': <div style={{ background: '#e4ff00', height: 8 }} />,
  'unlisted-icon': <Anchor />,
  'status-coloured-icon': <Wrench className="text-destructive" />,
  'own-disc': (
    <span className="inline-grid size-5.5 place-items-center rounded-full bg-muted">
      <Plus className="size-3.5" />
    </span>
  ),
  'second-primary': <Button>Auch anlegen</Button>,
} satisfies Record<string, ReactNode>;

export type DriftFault = keyof typeof DRIFT_FAULTS;

function isFault(name: string | undefined): name is DriftFault {
  return name !== undefined && name in DRIFT_FAULTS;
}

export function DriftFixture(): ReactNode {
  const fault = window.uiContractDriftFault;
  const content = (
    <>
      <h1 className="text-2xl font-semibold">Aufträge</h1>
      <p className="text-sm text-muted-foreground">Was heute offen ist.</p>
      <Button>Auftrag anlegen</Button>
      <Button variant="outline" size="sm">
        <Wrench />
        Filtern
      </Button>
      <StatusPill domain="job" state="geparkt">
        Geparkt
      </StatusPill>
      <Marker name="overdue">Überfällig</Marker>
      <KindIcon kind="job" />
      {isFault(fault) && DRIFT_FAULTS[fault]}
    </>
  );
  // As a converted page renders it: a page part as its root, sections inside (#998's marks).
  return (
    <main className="bg-background p-8 text-foreground">
      {window.uiContractDriftConverted ? (
        <div data-pattern="list-page">
          <section data-pattern="section">{content}</section>
        </div>
      ) : (
        content
      )}
    </main>
  );
}
