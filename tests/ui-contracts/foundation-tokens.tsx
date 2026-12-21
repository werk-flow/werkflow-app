import { SectionTitle } from '@/components/shared/section-title';
import { StandaloneTitle } from '@/components/shared/standalone-screen';
import { SubpageHeader } from '@/components/shared/subpage-header';
import { figureClass } from '@/components/ui/figure';
import { colorTokens, rootTokens, utilitySteps } from './foundation-stylesheet';
import { Block, Columns, Example, Group, note, Row } from './foundation-parts';

/** The German meaning of a colour role. A token without a line here still shows, marked as unexplained. */
const MEANINGS: Readonly<Record<string, string>> = {
  '--background': 'Der Grund jeder Seite.',
  '--foreground': 'Alles, was man liest, und der gewählte Tag im Kalender.',
  '--card': 'Karten und Zeilen auf dem Handy.',
  '--popover': 'Menüs und aufklappende Flächen.',
  '--panel': 'Ein ruhiger Bereich, der Inhalt hält.',
  '--muted': 'Kleine ruhige Teile wie Avatare, Ladeblöcke und die Spur eines Balkens.',
  '--hover': 'Die Fläche unter dem Zeiger, der Tastatur oder einem offenen Menü.',
  '--hover-ghost': 'Ein Button ohne Rahmen unter dem Zeiger.',
  '--accent': 'Was ausgewählt ist: eine Fläche ohne Rahmen.',
  '--secondary': 'Eine Marke ohne Zustand.',
  '--selection': 'Markierter Text.',
  '--border': 'Trenner und Rahmen.',
  '--input': 'Der Rahmen eines Eingabefelds und eines leeren Kästchens.',
  '--ring': 'Zeigt, wo die Tastatur steht.',
  '--primary': 'Die eine Hauptaktion je Ansicht.',
  '--primary-hover': 'Die Hauptaktion unter dem Zeiger.',
  '--primary-active': 'Die Hauptaktion, gedrückt.',
  '--primary-text': 'Links, der aktuelle Ort und heute.',
  '--control': 'Ein angekreuztes Kästchen oder eine gewählte Option.',
  '--control-mark': 'Das Häkchen darin.',
  '--neutral': 'Offen: noch nichts entschieden.',
  '--info': 'Geplant: es hat einen Termin. Auch ein Hinweis ohne Eile.',
  '--ongoing': 'In Arbeit: es läuft gerade.',
  '--warning': 'Wartet: jemand muss etwas tun.',
  '--success': 'Erledigt oder erfolgreich.',
  '--destructive': 'Problem, Fehler und Schritte, die man nicht zurücknehmen kann.',
  '--destructive-hover': 'Rot unter dem Zeiger.',
  '--destructive-active': 'Rot, gedrückt.',
  '--parked': 'Geparkt: bewusst ohne Termin.',
  '--info-text': 'Derselbe Ton als Text.',
  '--success-text': 'Derselbe Ton als Text.',
  '--warning-text': 'Derselbe Ton als Text.',
  '--viewer-error': 'Fehlertext auf der schwarzen Fläche der Dokumentansicht.',
  '--status-work': 'Arbeitszeit im Zeitring.',
  '--status-break': 'Pause im Zeitring.',
  '--status-overtime': 'Überstunden im Zeitring.',
  '--calendar-grid': 'Linien im Kalender.',
  '--calendar-cell-off': 'Ein freier Tag.',
  '--calendar-now': 'Die Linie der aktuellen Uhrzeit.',
  '--calendar-planning': 'Ein geplanter Einsatz.',
  '--calendar-planning-border': 'Rahmen eines geplanten Einsatzes.',
  '--calendar-planning-strong': 'Die Kante eines geplanten Einsatzes und der verknüpfte Einsatz.',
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
  '--sidebar': 'Der Grund der Navigation.',
  '--sidebar-accent': 'Der aktive Eintrag.',
  '--sidebar-border': 'Trenner in der Navigation.',
  '--sidebar-muted-foreground': 'Was in der Navigation leiser steht.',
  '--sidebar-primary': 'Das Symbol des aktiven Eintrags.',
  '--scrollbar-thumb': 'Der Griff der Bildlaufleiste.',
  '--brand-purple-light': 'Streifen über Persönlichem auf dem Bild einer Problemmeldung.',
  '--brand-purple-deep': 'Grund dieser Abdeckung.',
};

/** Every state family and the chart series repeat the same parts. */
const PART_MEANINGS: readonly (readonly [RegExp, string])[] = [
  [/-soft$/, 'Grund einer Pille oder eines Blocks.'],
  [/-line$/, 'Rahmen um diesen Grund.'],
  [/-mid$/, 'Punkte, Balken und Symbole.'],
  [/^--chart-\d$/, 'Eine Reihe in einem Diagramm, nie ein Zustand.'],
];
const meaning = (name: string): string =>
  MEANINGS[name] ?? PART_MEANINGS.find(([part]) => part.test(name))?.[1] ?? 'Noch ohne Erklärung.';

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
      'secondary',
      'selection',
      'border',
      'input',
      'ring',
      'scrollbar',
    ],
  },
  {
    title: 'Hauptaktion, Häkchen und Links',
    note: 'Orange führt zum nächsten Schritt. Blau führt woanders hin.',
    roles: ['primary', 'control'],
  },
  ...[
    ['Offen', 'neutral'],
    ['Geplant', 'info'],
    ['In Arbeit', 'ongoing'],
    ['Wartet', 'warning'],
    ['Erledigt', 'success'],
    ['Problem', 'destructive'],
    ['Geparkt', 'parked'],
  ].map(([state, role]) => ({
    title: `Zustand: ${state}`,
    note: 'Ton, Grund, Rahmen und Mittelton einer Familie.',
    roles: [role ?? ''],
  })),
  { title: 'Diagramme', note: 'Farben, die nur eine Reihe benennen.', roles: ['chart', 'status'] },
  { title: 'Kalender', note: 'Plan, erfasste Zeit und Abwesenheit im Kalender.', roles: ['calendar'] },
  { title: 'Navigation', note: 'In beiden Ansichten dunkel.', roles: ['sidebar'] },
  { title: 'Feste Farben', note: 'In beiden Ansichten gleich.', roles: ['brand', 'viewer'] },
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
          borderRadius: 'var(--radius-lg)',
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
        <p style={{ fontSize: 'var(--text-sm)', margin: 0 }}>{meaning(name)}</p>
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
              <div style={{ background: 'var(--foreground)', height: 12, width: value }} />
            </Example>
          ))}
        </Row>
      </Group>
      <Group
        title="Radien"
        note="Wie rund eine Ecke ist: xs für ein Kästchen, sm für eine Pille, md für Felder und Buttons, lg für Karten und Dialoge."
      >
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
      <Group
        title="Schatten"
        note="Nur was über der Seite liegt, wirft einen Schatten: float für Meldungen und schwebende Buttons, pop für Menüs und Dialoge."
      >
        <Row>
          {utilitySteps('shadow', 'box-shadow').map(({ name }) => (
            <Example key={name} label={name}>
              <div
                className={name}
                style={{ background: 'var(--card)', borderRadius: 'var(--radius-lg)', height: 48, width: 96 }}
              />
            </Example>
          ))}
        </Row>
      </Group>
    </Block>
  );
}
