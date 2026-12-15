import type { ReactNode } from 'react';
import {
  PRIORITY_CLASSES,
  PROJECT_STATUS_CLASSES,
  REQUEST_STATUS_CLASSES,
  REQUEST_URGENCY_CLASSES,
  WORK_EXECUTION_CLASSES,
} from '@/components/auftraege/status-classes';
import { SectionTitle } from '@/components/shared/section-title';
import { StandaloneTitle } from '@/components/shared/standalone-screen';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { Badge } from '@/components/ui/badge';
import { figureClass } from '@/components/ui/figure';
import { JOB_PRIORITY_LABELS, PROJECT_STATUS_LABELS } from '@/lib/jobs/types';
import { REQUEST_STATUS_LABELS, REQUEST_URGENCY_LABELS } from '@/lib/requests/types';
import { WORK_EXECUTION_LABELS } from '@/lib/work-lifecycle/types';
import { colorTokens, rootTokens, utilitySteps } from './foundation-stylesheet';
import { Block, Columns, Example, Group, note, Row } from './foundation-parts';

/** The German meaning of a colour role. A token without a line here still shows, marked as unexplained. */
const MEANINGS: Readonly<Record<string, string>> = {
  '--background': 'Der Grund jeder Seite.',
  '--foreground': 'Alles, was man liest.',
  '--card': 'Karten und Zeilen auf dem Handy.',
  '--popover': 'Menüs und aufklappende Flächen.',
  '--panel': 'Ein ruhiger Bereich, der Inhalt hält.',
  '--muted': 'Kleine ruhige Teile wie Avatare und Ladeblöcke, in Tabellen auch die ausgewählte Zeile.',
  '--hover': 'Die Fläche unter dem Zeiger, der Tastatur oder einem offenen Menü.',
  '--hover-ghost': 'Ein Button ohne Rahmen unter dem Zeiger, in der dunklen Ansicht halb so stark.',
  '--accent': 'Was ausgewählt ist.',
  '--secondary': 'Nebenaktionen und neutrale Zustände.',
  '--primary': 'Die eine Hauptaktion je Ansicht.',
  '--control': 'Ein angekreuztes Kästchen oder eine gewählte Option.',
  '--control-mark': 'Das Häkchen darin.',
  '--primary-text': 'Links und orangefarbener Text.',
  '--primary-text-hover': 'Ein Link unter dem Zeiger.',
  '--primary-text-active': 'Ein gedrückter Link.',
  '--border': 'Trenner und Rahmen.',
  '--input': 'Der Rahmen eines Eingabefelds.',
  '--ring': 'Der farbige Ring um ein Element.',
  '--focus-indicator': 'Zeigt, wo die Tastatur steht.',
  '--selection': 'Markierter Text.',
  '--destructive': 'Fehler und Schritte, die man nicht zurücknehmen kann.',
  '--destructive-hover': 'Rot unter dem Zeiger.',
  '--destructive-active': 'Rot, gedrückt.',
  '--destructive-soft': 'Grund einer Fehlermeldung oder eines stornierten Zustands.',
  '--success': 'Grün: erledigt oder erfolgreich.',
  '--success-text': 'Grüner Text auf neutralem Grund.',
  '--success-soft': 'Grund eines erledigten Zustands.',
  '--warning': 'Gelb: wartet oder braucht Aufmerksamkeit.',
  '--warning-text': 'Gelber Text auf neutralem Grund.',
  '--warning-soft': 'Grund eines wartenden Zustands.',
  '--info': 'Blau: ein Hinweis ohne Dringlichkeit.',
  '--info-text': 'Blauer Text auf neutralem Grund.',
  '--info-soft': 'Grund eines Hinweises.',
  '--ongoing-soft': 'Grund einer Arbeit, die gerade läuft.',
  '--viewer-error': 'Fehlertext auf der schwarzen Fläche der Dokumentansicht.',
  '--status-work': 'Arbeitszeit im Zeitring.',
  '--status-break': 'Pause im Zeitring.',
  '--status-overtime': 'Überstunden im Zeitring.',
  '--calendar-grid': 'Feine Linien im Kalender.',
  '--calendar-grid-strong': 'Kräftige Linien im Kalender.',
  '--calendar-gutter': 'Die Randspalte mit Namen und Uhrzeiten.',
  '--calendar-cell-off': 'Ein freier Tag.',
  '--calendar-today': 'Der heutige Tag.',
  '--calendar-now': 'Die Linie der aktuellen Uhrzeit.',
  '--calendar-planning': 'Ein geplanter Einsatz.',
  '--calendar-planning-border': 'Rahmen eines geplanten Einsatzes.',
  '--calendar-planning-strong': 'Die Marke von heute und der verknüpfte Einsatz.',
  '--calendar-note': 'Eine Notiz.',
  '--calendar-note-border': 'Rahmen einer Notiz.',
  '--calendar-absence': 'Eine Abwesenheit.',
  '--calendar-absence-pending-border': 'Rahmen einer beantragten Abwesenheit.',
  '--calendar-holiday': 'Ein Feiertag.',
  '--calendar-actual': 'Erfasste Zeit.',
  '--calendar-actual-border': 'Rahmen erfasster Zeit.',
  '--calendar-actual-pending': 'Erfasste Zeit, die noch geprüft wird.',
  '--calendar-break': 'Eine Pause.',
  '--calendar-capacity-full': 'Der Tag ist voll verplant.',
  '--calendar-capacity-over': 'Der Tag ist überplant.',
  '--calendar-drop-valid': 'Hier darf der Einsatz hin.',
  '--calendar-drop-refused': 'Hier darf der Einsatz nicht hin.',
  '--brand-purple': 'Geparkt, geplant und Urlaub: Symbole und Balken.',
  '--brand-purple-light': 'Text eines geparkten oder geplanten Zustands, dunkle Ansicht.',
  '--brand-purple-dark': 'Text eines geparkten oder geplanten Zustands, helle Ansicht.',
  '--brand-purple-deep': 'Deckt Persönliches auf dem Bild einer Problemmeldung ab.',
};

const FAMILIES: readonly { title: string; note: string; roles: readonly string[] }[] = [
  {
    title: 'Flächen, Text und Linien',
    note: 'Der neutrale Rahmen jedes Bildschirms.',
    roles: [
      'background',
      'foreground',
      'card',
      'popover',
      'panel',
      'muted',
      'hover',
      'accent',
      'control',
      'secondary',
      'border',
      'input',
      'ring',
      'focus',
      'selection',
    ],
  },
  { title: 'Hauptaktion und Links', note: 'Orange führt zum nächsten Schritt.', roles: ['primary'] },
  {
    title: 'Zustände',
    note: 'Eine Farbe hat überall dieselbe Bedeutung.',
    roles: ['success', 'warning', 'info', 'destructive', 'ongoing', 'status', 'viewer'],
  },
  { title: 'Kalender', note: 'Plan, erfasste Zeit und Abwesenheit im Kalender.', roles: ['calendar'] },
  { title: 'Marke', note: 'Das Lila der Marke.', roles: ['brand'] },
];

type Color = { name: string; value: string; text: { name: string; value: string } | null };

function pairedColors(): Color[] {
  const tokens = colorTokens();
  const missing = Object.keys(MEANINGS).filter((name) => !tokens.has(name));
  if (missing.length)
    throw new Error(`These colour tokens are gone, remove their meaning: ${missing.join(', ')}`);
  return [...tokens].flatMap(([name, value]) => {
    const base = name.replace(/-foreground$/, '');
    if (base !== name && tokens.has(base)) return [];
    const textName = `${name}-foreground`;
    const textValue = tokens.get(textName);
    return [{ name, value, text: textValue ? { name: textName, value: textValue } : null }];
  });
}

function Swatch({ name, value, text }: Color) {
  return (
    <div style={{ display: 'flex', gap: 12, minWidth: 0 }}>
      <div
        aria-hidden="true"
        style={{
          alignItems: 'center',
          background: `var(${name})`,
          border: '1px solid var(--border)',
          borderRadius: 'var(--radius)',
          color: text ? `var(${text.name})` : undefined,
          display: 'flex',
          flexShrink: 0,
          fontWeight: 600,
          height: 48,
          justifyContent: 'center',
          width: 56,
        }}
      >
        {text ? 'Aa' : null}
      </div>
      <div style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
        <p style={{ fontSize: 'var(--text-sm)', fontWeight: 500, margin: 0 }}>{name}</p>
        <p style={{ fontSize: 'var(--text-sm)', margin: 0 }}>{MEANINGS[name] ?? 'Noch ohne Erklärung.'}</p>
        <p style={note}>
          {value}
          {text && ` · Text darauf ${text.value}`}
        </p>
      </div>
    </div>
  );
}

function ColorFamilies() {
  const open = pairedColors();
  const families = FAMILIES.map(({ roles, ...family }) => ({
    ...family,
    colors: open.filter(({ name }) => roles.includes(name.split('-')[2] ?? '')),
  }));
  const owned = new Set(families.flatMap(({ colors }) => colors));
  const rest = open.filter((color) => !owned.has(color));
  if (rest.length)
    families.push({
      title: 'Weitere Farben',
      note: 'Neu im Stylesheet und hier noch keiner Gruppe zugeordnet.',
      colors: rest,
    });
  return families.map(({ title, note: familyNote, colors }) => (
    <Group key={title} title={title} note={familyNote}>
      <Columns width={240}>
        {colors.map((color) => (
          <Swatch key={color.name} {...color} />
        ))}
      </Columns>
    </Group>
  ));
}

function Pills<State extends string>({
  classes,
  labels,
}: {
  classes: Readonly<Record<State, string>>;
  labels: Readonly<Record<NoInfer<State>, string>>;
}): ReactNode {
  return (
    <Row>
      {Object.entries<string>(labels).map(([state, label]) => (
        <Badge key={state} className={new Map(Object.entries<string>(classes)).get(state)}>
          {label}
        </Badge>
      ))}
    </Row>
  );
}

export function ColorBlock() {
  return (
    <Block
      title="Farben"
      purpose="Jede Farbe der App mit ihrem Namen und Wert, wie das Stylesheet sie gerade setzt. „Aa“ zeigt die Textfarbe, die darauf steht."
    >
      <ColorFamilies />
    </Block>
  );
}

export function StatusBlock() {
  return (
    <Block
      title="Zustände als Pill"
      purpose="Welche Farbe welcher Zustand trägt. Farben und Wörter kommen aus derselben Zuordnung wie in Listen und Details."
    >
      <Columns width={320}>
        <Group title="Arbeitsstand">
          <Pills classes={WORK_EXECUTION_CLASSES} labels={WORK_EXECUTION_LABELS} />
        </Group>
        <Group title="Projekt">
          <Pills classes={PROJECT_STATUS_CLASSES} labels={PROJECT_STATUS_LABELS} />
        </Group>
        <Group title="Priorität eines Auftrags">
          <Pills classes={PRIORITY_CLASSES} labels={JOB_PRIORITY_LABELS} />
        </Group>
        <Group title="Anfrage">
          <Pills classes={REQUEST_STATUS_CLASSES} labels={REQUEST_STATUS_LABELS} />
        </Group>
        <Group title="Dringlichkeit einer Anfrage">
          <Pills classes={REQUEST_URGENCY_CLASSES} labels={REQUEST_URGENCY_LABELS} />
        </Group>
      </Columns>
    </Block>
  );
}

const pixels = (rem: string): string => `${parseFloat(rem) * 16} px`;

/** What each step is for. A step without a line here still shows, marked as unexplained. */
const STEP_USES: Readonly<Record<string, string>> = {
  '--text-2xs': 'Zähler, Initialen und Tasten, nie ein Satz',
  '--text-xs': 'Nebentext, Spaltenkopf und Pills',
  '--text-action': 'Buttons und Navigation',
  '--text-sm': 'Fließtext und Listenzeilen',
  '--text-base': 'Abschnittstitel, Eingaben auf dem Handy',
  '--text-lg': 'Seitentitel im Kopf auf dem Handy',
  '--text-xl': 'Titel von Unterseiten, Dialogen und Details',
  '--text-2xl': 'Seitentitel',
};

const FIGURES: readonly { step: Parameters<typeof figureClass>[0]; use: string; sample: string }[] = [
  { step: 'running', use: 'Die laufende Zeit', sample: '03:24' },
  { step: 'key', use: 'Kennzahl einer Karte', sample: '142 Std. 30 Min.' },
  { step: 'tile', use: 'Kennzahl in einer Kachelreihe', sample: '1.234' },
  { step: 'row', use: 'Uhrzeit, die eine Zeile anführt', sample: '07:30–16:00' },
  { step: 'entry', use: 'Uhrzeit im Kalendereintrag', sample: '07:30 · 4,5 h' },
];

export function TypeBlock() {
  const tokens = [...rootTokens()];
  const sizes = tokens.filter(([name]) => /^--text-[a-z\d]+$/.test(name));
  const weights = tokens.filter(([name]) => name.startsWith('--font-weight-'));
  return (
    <Block
      title="Schrift"
      purpose="Drei Rollen: Text, Überschrift und Ziffern. Jede bringt ihre Schrift selbst mit. Größe zeigt, was wichtig ist."
    >
      <Group title="Textstufen" note="Auf dem Handy ist Text eine Stufe größer und ein Seitentitel kleiner.">
        <div style={{ display: 'grid', gap: 12 }}>
          {sizes.map(([name, value]) => (
            <div
              key={name}
              style={{ alignItems: 'baseline', display: 'flex', flexWrap: 'wrap', gap: '0 16px' }}
            >
              <span style={{ ...note, width: 300 }}>
                {name.slice(2)} · {pixels(value)} · {STEP_USES[name] ?? 'Noch ohne Erklärung.'}
              </span>
              <span style={{ fontSize: `var(${name})`, lineHeight: 1.3 }}>Heizung im Keller prüfen</span>
            </div>
          ))}
        </div>
      </Group>
      <Group title="Text">
        <Row>
          {weights.map(([name, value]) => (
            <Example key={name} label={`${name.replace('--font-weight-', '')} · ${value}`}>
              <span style={{ fontWeight: `var(${name})` }}>Auftrag 2026-0412</span>
            </Example>
          ))}
          <Example label="tabular-nums: Ziffern stehen untereinander">
            <span className="tabular-nums">1.234,50 €</span>
          </Example>
          <Example label="Namen aus ganz Europa">
            <span>Łukasz Yılmaz, Nguyễn & Škoda, Straße Größenäcker</span>
          </Example>
        </Row>
      </Group>
      <Group
        title="Überschriften"
        note="Jede Überschrift und jeder Kartentitel trägt diese Schrift von selbst."
      >
        <Columns width={280}>
          <Example label="StandaloneTitle: Titel außerhalb der App, etwa bei der Anmeldung">
            <StandaloneTitle>Willkommen zurück</StandaloneTitle>
          </Example>
          <Example label="SubpageHeader: Titel einer Unterseite">
            <SubpageHeader title="Gas-Brennwerttherme tauschen" />
          </Example>
          <Example label="SectionTitle: Titel eines Abschnitts oder einer Karte">
            <SectionTitle as="h3">Kontakt vor Ort</SectionTitle>
          </Example>
        </Columns>
      </Group>
      <Group
        title="Ziffern"
        note="Laufende Zeit, Kennzahlen und Uhrzeiten im Kalender. Zahlen in Listen und Tabellen bleiben im Text."
      >
        <Row>
          {FIGURES.map(({ step, use, sample }) => (
            <Example key={step} label={use}>
              <span className={figureClass(step)}>{sample}</span>
            </Example>
          ))}
        </Row>
      </Group>
    </Block>
  );
}

export function SpaceBlock() {
  return (
    <Block
      title="Abstände, Radien und Schatten"
      purpose="Alle Stufen, die in der App vorkommen. Wer etwas Neues baut, nimmt eine davon."
    >
      <Group title="Abstände" note="Der Abstand zwischen zwei Elementen.">
        <Row>
          {utilitySteps('gap', 'column-gap').map(({ name, value }) => (
            <Example key={name} label={`${name} · ${value}`}>
              <div style={{ background: 'var(--primary)', height: 12, width: value }} />
            </Example>
          ))}
        </Row>
      </Group>
      <Group title="Radien" note="Wie rund eine Ecke ist: klein für Felder, größer für Karten und Dialoge.">
        <Row>
          {utilitySteps('rounded', 'border-top-left-radius').map(({ name, value }) => (
            <Example key={name} label={`${name} · ${parseFloat(value) > 999 ? 'rund' : value}`}>
              <div
                className={name}
                style={{ background: 'var(--muted-foreground)', height: 40, width: 72 }}
              />
            </Example>
          ))}
        </Row>
      </Group>
      <Group title="Schatten" note="Nur was über der Seite liegt, wirft einen deutlichen Schatten.">
        <Row>
          {utilitySteps('shadow', 'box-shadow').map(({ name }) => (
            <Example key={name} label={name}>
              <div
                className={name}
                style={{ background: 'var(--card)', borderRadius: 'var(--radius)', height: 48, width: 96 }}
              />
            </Example>
          ))}
        </Row>
      </Group>
    </Block>
  );
}
