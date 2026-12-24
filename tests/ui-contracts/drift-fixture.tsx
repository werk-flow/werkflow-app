import { Anchor, ChevronDown, Plus, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { StatusPill } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { KindIcon } from '@/components/ui/kind-icon';
import { Input } from '@/components/ui/input';
import { Marker } from '@/components/ui/marker';

/** Text inside an open shadow root, where a query of the page does not reach. */
function ShadowText(): ReactNode {
  return (
    <div
      ref={(host) => {
        if (!host || host.shadowRoot) return;
        const text = document.createElement('p');
        text.textContent = 'Schatten';
        text.style.fontSize = '19px';
        host.attachShadow({ mode: 'open' }).append(text);
      }}
    />
  );
}

// Paint on generated parts, which only a stylesheet sets.
const GENERATED = [
  '.drift-after::after { content: ""; display: block; width: 40px; height: 40px; background: #e4ff00 }',
  '.drift-generated::after { content: "neu"; font-size: 19px }',
  '.drift-placeholder::placeholder { color: #7a2be2 }',
  '.drift-zero { position: relative; height: 0 }',
  '.drift-zero::after { content: ""; position: absolute; top: 0; left: 0; width: 40px; height: 40px; background: #e4ff00 }',
  '.drift-faded::after { content: "neu"; opacity: 0.3 }',
  '.drift-hidden::after { content: "versteckt"; display: none; color: #7a2be2; font-size: 19px }',
].join('\n');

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
  'nested-boxless-text': (
    <div style={{ display: 'contents' }}>
      <span style={{ display: 'contents', fontSize: 19 }}>Zwischenstand</span>
    </div>
  ),
  'after-fill': <div className="drift-after" />,
  'empty-host-after-fill': <div className="drift-zero" />,
  'faded-generated-text': <p className="drift-faded">Stand</p>,
  'input-value-colour': <Input defaultValue="Auftrag" aria-label="Auftrag" style={{ color: '#7a2be2' }} />,
  'generated-text': <p className="drift-generated">Stand</p>,
  'placeholder-colour': <Input className="drift-placeholder" placeholder="Suchen" aria-label="Suchen" />,
  'stray-underline': <p style={{ textDecoration: 'underline', textDecorationColor: '#7a2be2' }}>Verweis</p>,
  'stray-shadow': <div style={{ boxShadow: '0 4px 8px #7a2be2' }}>Schatten</div>,
  'stray-text-shadow': <p style={{ textShadow: '0 0 2px #7a2be2' }}>Schatten</p>,
  'filtered-text': <p style={{ filter: 'hue-rotate(90deg)' }}>Gedreht</p>,
  'svg-gradient': (
    <svg width={20} height={20} aria-hidden="true">
      <defs>
        <linearGradient id="drift-stops">
          <stop offset="0" stopColor="#e4ff00" />
        </linearGradient>
      </defs>
      <rect width={20} height={20} fill="url(#drift-stops)" />
    </svg>
  ),
  'shadow-root-text': <ShadowText />,
  'unlisted-icon': <Anchor />,
  'status-coloured-icon': <Wrench className="text-destructive" />,
  'status-stroked-icon': <Wrench stroke="var(--destructive)" />,
  'status-mixed-icon': <Wrench stroke="color-mix(in srgb, var(--destructive) 100%, transparent)" />,
  'own-disc': (
    // Its own geometry: a class that no app file uses any more would leave the stylesheet, and the fault with it.
    <span
      style={{
        display: 'inline-grid',
        width: 22,
        height: 22,
        placeItems: 'center',
        borderRadius: '50%',
        background: 'var(--muted)',
      }}
    >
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
      <style>{GENERATED}</style>
      <h1 className="text-2xl font-semibold">Aufträge</h1>
      <div role="dialog" aria-label="Bestätigung" className="shadow-pop">
        Bestätigung
        <Button>Bestätigen</Button>
      </div>
      <div className="shadow-float">Auswahl</div>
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
      {/* A filled field, and generated text that is not shown. */}
      <Input defaultValue="Heizung" aria-label="Gewerk" />
      <p className="drift-hidden text-sm">Notiz</p>
      {/* A colour that changes slowly with the scheme, as the registry's rows and buttons change theirs. */}
      <p
        data-drift-transition=""
        className="text-sm text-foreground"
        style={{ transition: 'color 2s linear' }}
      >
        Übergang
      </p>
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
