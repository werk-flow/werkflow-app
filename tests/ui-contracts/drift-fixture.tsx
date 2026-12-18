import { Anchor, ChevronDown, Plus, Wrench } from 'lucide-react';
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
  // Painted on the main region itself, below.
  'root-fill': null,
  'hairline-fill': <div style={{ background: '#e4ff00', height: 1 }} />,
  'boxless-text': <span style={{ display: 'contents', fontSize: 19 }}>Zwischenstand</span>,
  'opacity-faded-text': <p style={{ opacity: 0.7 }}>Blass</p>,
  'opacity-faded-icon': <ChevronDown style={{ opacity: 0.7 }} />,
  'lab-gradient': (
    <div style={{ height: 20, backgroundImage: 'linear-gradient(lab(50 40 20), lab(30 20 10))' }} />
  ),
  'unlisted-icon': <Anchor />,
  'status-coloured-icon': <Wrench className="text-destructive" />,
  'status-stroked-icon': <Wrench stroke="var(--destructive)" />,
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
      {/* The registry's one icon fade, as the select triggers draw their chevron. */}
      <ChevronDown className="size-4 opacity-50" />
      {/* Gradients in tokens, as a calendar draws a striped entry. */}
      <div style={{ height: 8, backgroundImage: 'linear-gradient(var(--background), var(--muted))' }} />
      <div
        style={{
          height: 8,
          backgroundImage: 'repeating-linear-gradient(to right, var(--border) 0 4px, transparent 4px 8px)',
        }}
      />
      {isFault(fault) && DRIFT_FAULTS[fault]}
    </>
  );
  // As a converted page renders it: a page part as its root, sections inside (#998's marks).
  return (
    <main
      className="bg-background p-8 text-foreground"
      style={fault === 'root-fill' ? { background: '#e4ff00' } : undefined}
    >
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
