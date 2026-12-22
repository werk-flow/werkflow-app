import { createHash } from 'node:crypto';
import type { Json } from '@werkflow/database-types';
import type { AiFieldCheck } from '../../../../lib/ai/thread-types';
import type { AiToolShown } from '../../../../lib/ai/tools/tool-lines';
import { foundLine, recordLine } from '../../../../lib/ai/tools/tool-lines';
import { jobDetailHref } from '../../../../lib/jobs/routes';
import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { berlinInstant, type CompanySeed } from './records';
import { projectName } from './work';

/** What WerkFlow KI did before its answer: a read, its plan, a question, or a change that waits for the person. */
type Step =
  | {
      kind: 'read';
      label: string;
      input: Json;
      result: Json;
      /** What the row says it found, and the record it opens („Quellen“), as the tool returns them. */
      shown?: AiToolShown;
    }
  | { kind: 'refused'; label: string; input: Json }
  | { kind: 'plan'; steps: readonly (readonly [text: string, done: boolean])[] }
  | { kind: 'question'; question: string; options: readonly string[] }
  | {
      kind: 'request';
      values: Readonly<Record<string, string>>;
      /** Each value as the card shows it; a third element names the check the field asks for. */
      shown: readonly (readonly [label: string, value: string, check?: AiFieldCheck])[];
    };

type Turn = { ask: string; steps?: readonly Step[]; answer: string; failure?: 'interrupted' };

type Thread = {
  key: string;
  person: 'karla' | 'konrad' | 'kim' | 'tobias';
  title: string;
  turns: (year: string) => readonly Turn[];
  /**
   * An earlier day's chat, which the list sorts under „Diese Woche“ or „Älter“: the days before the seed's
   * today and the Berlin time it was last active. Without it, the chat is from today.
   */
  earlier?: { days: number; time: string };
};

/** A read Auftrag's line and its page, as `auftrag-lesen` returns them. */
const jobRead = (jobNumber: string, title: string): AiToolShown =>
  recordLine('Auftrag', { number: jobNumber, title }, jobDetailHref({ id: jobNumber, jobNumber }));

/** The same id in every attempt, so a repeated command finds its turn. */
function idOf(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

const REQUEST = {
  kurzbeschreibung: 'Heizkörper im Besprechungsraum wird nicht warm',
  beschreibung:
    'Der Heizkörper am Fenster bleibt kalt, die anderen im Raum heizen normal. Das Thermostatventil wurde schon auf- und zugedreht.',
  anrufer: 'Sandra Möller, Autohaus Reinhold Fischer',
  telefon: '0221 4710661',
  kategorie: 'stoerung_reparatur',
  dringlichkeit: 'normal',
};

const THREADS: readonly Thread[] = [
  {
    key: 'fehler',
    person: 'karla',
    title: 'Auslastung im nächsten Monat',
    turns: () => [
      {
        ask: 'Wie ist unsere Auslastung im nächsten Monat, und wo haben wir noch Luft für einen Heizungstausch?',
        answer: '',
        failure: 'interrupted',
      },
    ],
  },
  {
    key: 'freigabe',
    person: 'karla',
    title: 'Heizkörper im Autohaus',
    turns: () => [
      {
        ask: 'Frau Möller vom Autohaus Fischer hat angerufen: Im Besprechungsraum wird ein Heizkörper nicht warm. Leg bitte eine Anfrage an.',
        steps: [
          {
            kind: 'read',
            label: 'Kunden und Einsatzorte finden',
            input: { suche: 'Autohaus Fischer' },
            result: {
              kunden: [{ name: 'Autohaus Reinhold Fischer GmbH & Co. KG', ort: 'Industriestraße 60, Köln' }],
              gesamt: 1,
            },
            shown: foundLine(1, 'Kunde', 'Kunden'),
          },
          {
            kind: 'request',
            values: REQUEST,
            shown: [
              ['Kurzbeschreibung', REQUEST.kurzbeschreibung],
              ['Beschreibung', REQUEST.beschreibung],
              ['Anrufer', REQUEST.anrufer],
              ['Telefon', REQUEST.telefon, 'phone'],
              ['Kategorie', 'Störung / Reparatur'],
              ['Dringlichkeit', 'Normal'],
            ],
          },
        ],
        answer: 'Ich habe die Anfrage vorbereitet. Prüf die Werte und bestätige sie, dann lege ich sie an.',
      },
    ],
  },
  {
    key: 'tag',
    person: 'karla',
    title: 'Was steht diese Woche in der Wohnanlage an?',
    turns: (year) => [
      {
        ask: 'Was steht diese Woche in der Wohnanlage Sonnenhang an, und was hält uns dort auf?',
        steps: [
          {
            kind: 'plan',
            steps: [
              ['Offene Aufträge der Wohnanlage suchen', true],
              ['Termine und Voraussetzungen lesen', true],
              ['Zusammenfassen', true],
            ],
          },
          {
            kind: 'read',
            label: 'Aufträge finden',
            input: { suche: 'Sonnenhang', bereich: 'offen' },
            result: {
              auftraege: [
                {
                  art: 'Projekt',
                  nummer: `PRJ-${year}-007`,
                  titel: projectName('heizzentrale'),
                  link: `/auftraege/projekt/PRJ-${year}-007`,
                },
              ],
              gesamt: 1,
            },
          },
          { kind: 'refused', label: 'Preise lesen', input: { auftrag: `PRJ-${year}-007` } },
        ],
        answer: [
          `Im Projekt **PRJ-${year}-007** laufen diese Woche drei Aufträge:`,
          '',
          '- **Wärmepumpen aufstellen:** Aleksandra und der Auszubildende, die ganze Woche',
          '- **Trinkwasserstränge Haus 3:** Kim und Mehmet, Strang 3 ist noch offen',
          '- **Trinkwasserstränge Haus 4 und 5:** Tobias bereitet die Sperrungen vor',
          '',
          'Den hydraulischen Abgleich hält der Elektriker auf: Die Regelung der Kaskade ist noch nicht angeschlossen.',
        ].join('\n'),
      },
      {
        ask: 'Erinner mich bitte, beim Elektriker nachzufragen.',
        steps: [
          {
            kind: 'question',
            question: 'Wann willst du beim Elektriker nachfragen?',
            options: ['Heute Nachmittag', 'Morgen früh', 'Am Montag'],
          },
        ],
        answer: 'Sag mir noch, wann es dir passt.',
      },
    ],
  },
  {
    key: 'buero',
    person: 'konrad',
    title: 'Offene Trinkwasserprobe',
    turns: (year) => [
      {
        ask: 'Ist die Trinkwasserprobe in der Praxis Vollmer schon genommen?',
        steps: [
          {
            kind: 'read',
            label: 'Auftrag lesen',
            input: { nummer: `AUF-${year}-124` },
            result: {
              titel: 'Trinkwasserprobe nehmen, zwei Entnahmestellen',
              kunde: 'Praxis Dr. med. Annegret Vollmer',
            },
            shown: jobRead(`AUF-${year}-124`, 'Trinkwasserprobe nehmen, zwei Entnahmestellen'),
          },
        ],
        answer: `Tobias war am Dienstag dort, der Auftrag **AUF-${year}-124** ist aber noch offen. Die Auswertung des Labors liegt nicht bei den Dokumenten.`,
      },
    ],
  },
  {
    key: 'feld',
    person: 'kim',
    title: 'Geruchsverschluss in der Backstube',
    turns: (year) => [
      {
        ask: 'Was muss ich in der Backstube noch machen?',
        steps: [
          {
            kind: 'read',
            label: 'Auftrag lesen',
            input: { nummer: `AUF-${year}-122` },
            result: { titel: 'Abfluss in der Backstube reinigen und Geruchsverschluss tauschen' },
            shown: jobRead(
              `AUF-${year}-122`,
              'Abfluss in der Backstube reinigen und Geruchsverschluss tauschen',
            ),
          },
        ],
        answer: [
          'Der Ablauf ist gespült und geprüft. Es fehlen noch drei Schritte:',
          '',
          '1. Geruchsverschluss tauschen',
          '2. Dichtheit prüfen und Arbeitsplatz reinigen',
          '3. Foto vom neuen Anschluss',
        ].join('\n'),
      },
      {
        ask: 'Wer ist vor Ort mein Ansprechpartner?',
        answer:
          'Claudia Wiesner, Telefon 0221 4710211. Der Zugang geht über den Hof, ab 11 Uhr ist die Backstube frei.',
      },
    ],
  },
  {
    key: 'material',
    person: 'karla',
    title: 'Material für das Bad in der Lindenstraße',
    earlier: { days: 1, time: '16:20' },
    turns: () => [
      {
        ask: 'Welches Material fehlt noch für das Bad in der Lindenstraße?',
        answer: 'Waschtisch und Armaturen kommen am Donnerstag, alles andere liegt im Lager.',
      },
    ],
  },
  {
    key: 'wartung',
    person: 'karla',
    title: 'Wartungen im Januar',
    earlier: { days: 9, time: '11:05' },
    turns: () => [
      {
        ask: 'Welche Wartungen stehen im Januar an?',
        answer: 'Elf Wartungen, vier davon in der ersten Januarwoche. Zwei Kunden haben noch keinen Termin.',
      },
    ],
  },
  {
    key: 'urlaub',
    person: 'karla',
    title: 'Urlaub zwischen den Jahren',
    earlier: { days: 16, time: '08:45' },
    turns: () => [
      {
        ask: 'Wer hat zwischen den Jahren Urlaub?',
        answer: 'Drei von sechs Monteuren. Der Notdienst ist an jedem Tag mit zwei Leuten besetzt.',
      },
    ],
  },
  {
    key: 'laeuft',
    person: 'tobias',
    title: 'Sperrung in Haus 4',
    turns: () => [
      {
        ask: 'Wie lange darf ich in Haus 4 das Wasser absperren?',
        answer:
          'Höchstens vier Stunden am Stück, die Wohnungen bleiben bewohnt. Häng den Aushang vorher aus.',
      },
    ],
  },
];

/**
 * Tobias's next question, whose answer still runs: its read of the Auftrag says what it does. The screen
 * starts it just before its image (`startRunningAnswer`), because a job settles answers that ran for 15
 * minutes, and the company is seeded once for every screen.
 */
const RUNNING = {
  chat: 'laeuft',
  person: 'tobias',
  ask: 'Was steht im Auftrag für Haus 4 und 5 noch aus?',
  label: 'Auftrag lesen',
  doing: (year: string) => `Liest Auftrag AUF-${year}-104`,
} as const;

/** The conversations of the three people, the last one of each the newest, and what WerkFlow KI remembers. */
export async function seedAssistant(seed: CompanySeed): Promise<void> {
  for (const { key, person, title, turns, earlier } of THREADS) {
    const threadId = seed.records.add('chat', key, idOf(`${seed.organizationId}:${seed.world.runId}:${key}`));
    for (const [index, turn] of turns(seed.today.slice(0, 4)).entries())
      await say(
        seed,
        { threadId, userId: seed.records.id('user', person), title, command: idOf(`${threadId}:${index}`) },
        turn,
      );
    if (earlier)
      await moveToEarlierDay(
        seed,
        threadId,
        berlinInstant(shiftIsoDateByDays(seed.today, -earlier.days), earlier.time),
      );
  }
  await seedMemory(seed);
}

/**
 * Moves a chat and its messages to an earlier day. Each later message keeps a second after the one before,
 * so no two of the chat's messages, and no two earlier chats, share their instant.
 */
async function moveToEarlierDay(seed: CompanySeed, threadId: string, at: string): Promise<void> {
  const { data: items } = await seed.admin
    .from('ai_thread_items')
    .select('id, sequence')
    .eq('thread_id', threadId)
    .order('sequence')
    .throwOnError();
  for (const [index, item] of items.entries())
    await seed.admin
      .from('ai_thread_items')
      .update({ created_at: new Date(Date.parse(at) + index * 1000).toISOString() })
      .eq('id', item.id)
      .throwOnError();
  const last = new Date(Date.parse(at) + Math.max(items.length - 1, 0) * 1000).toISOString();
  await seed.admin
    .from('ai_threads')
    .update({ created_at: at, updated_at: last })
    .eq('id', threadId)
    .throwOnError();
}

type Place = { threadId: string; userId: string; title: string; command: string };

/** One turn through the database calls of a live one. */
async function say(
  seed: CompanySeed,
  { threadId, userId, title, command }: Place,
  turn: Turn,
): Promise<void> {
  const author = { p_organization_id: seed.organizationId, p_user_id: userId };
  const { data: started } = await seed.admin
    .rpc('start_ai_turn', {
      ...author,
      p_thread_id: threadId,
      p_title: title,
      p_command_id: command,
      p_text: turn.ask,
      p_reserve_micro_usd: 1000,
    })
    .single()
    .throwOnError();
  if (!started.run_id || !started.answer_item_id)
    throw new Error(`The conversation „${title}“ did not start: ${started.verdict}.`);
  const run = { ...author, p_run_id: started.run_id };
  for (const [index, step] of (turn.steps ?? []).entries())
    await take(seed, run, `${command}:tool:${index}`, step);
  await seed.admin
    .rpc('update_ai_thread_item', {
      ...author,
      p_item_id: started.answer_item_id,
      p_status: turn.failure ? 'failed' : 'complete',
      p_body: { text: turn.answer, ...(turn.failure ? { failure: turn.failure } : {}) },
    })
    .throwOnError();
  await seed.admin
    .rpc('settle_ai_run', {
      p_organization_id: seed.organizationId,
      p_run_id: started.run_id,
      p_status: turn.failure ? 'failed' : 'succeeded',
    })
    .throwOnError();
}

/**
 * Starts Tobias's next question in his chat and leaves it running at its read of the Auftrag. Each image
 * of the screen calls it; the first starts the answer, and a later one finds it running (`run_active`).
 */
export async function startRunningAnswer(
  seed: Pick<CompanySeed, 'admin' | 'organizationId' | 'records' | 'today'>,
): Promise<void> {
  const threadId = seed.records.id('chat', RUNNING.chat);
  const command = idOf(`${threadId}:running`);
  const author = {
    p_organization_id: seed.organizationId,
    p_user_id: seed.records.id('user', RUNNING.person),
  };
  const thread = THREADS.find(({ key }) => key === RUNNING.chat);
  const { data: started } = await seed.admin
    .rpc('start_ai_turn', {
      ...author,
      p_thread_id: threadId,
      p_title: thread?.title ?? RUNNING.ask,
      p_command_id: command,
      p_text: RUNNING.ask,
      p_reserve_micro_usd: 1000,
    })
    .single()
    .throwOnError();
  if (started.verdict === 'run_active') return;
  if (!started.run_id) throw new Error(`Tobias's running question did not start: ${started.verdict}.`);
  await seed.admin
    .rpc('record_ai_tool_item', {
      ...author,
      p_run_id: started.run_id,
      p_kind: 'tool_call',
      p_status: 'streaming',
      p_item_key: `${command}:tool:0`,
      p_body: {
        revision: 1,
        label: RUNNING.label,
        control: 'read',
        doing: RUNNING.doing(seed.today.slice(0, 4)),
      },
    })
    .throwOnError();
}

async function take(
  seed: CompanySeed,
  run: { p_organization_id: string; p_user_id: string; p_run_id: string },
  key: string,
  step: Step,
): Promise<void> {
  if (step.kind === 'request') {
    await seed.admin
      .rpc('record_ai_approval', {
        ...run,
        p_item_key: key,
        p_tool_call_id: 'toolu_company',
        p_tool_name: 'anfrage_anlegen',
        p_arguments: step.values,
        p_body: {
          revision: 2,
          label: 'Anfrage anlegen',
          control: 'confirm',
          outcome: 'ok',
          approval: {
            title: `Neue Anfrage: ${step.values.kurzbeschreibung}`,
            fields: step.shown.map(([label, value, check]) =>
              check ? { label, value, check } : { label, value },
            ),
          },
        },
        p_ledger_key: key,
        p_model_id: 'seed',
        p_prompt_version: 'seed',
        p_outcome: 'tool_call_anfrage_anlegen_ok',
      })
      .throwOnError();
    return;
  }
  const row = {
    read: { p_kind: 'tool_call', p_status: 'complete' },
    refused: { p_kind: 'tool_call', p_status: 'failed' },
    plan: { p_kind: 'todo_list', p_status: 'complete' },
    question: { p_kind: 'question', p_status: 'complete' },
  } as const;
  await seed.admin
    .rpc('record_ai_tool_item', { ...run, ...row[step.kind], p_item_key: key, ...shown(step) })
    .throwOnError();
}

/** The row as the thread keeps it (lib/ai/thread-rows.ts), and what it lists once it is opened. */
function shown(step: Exclude<Step, { kind: 'request' }>): { p_body: Json; p_detail?: Json } {
  if (step.kind === 'plan')
    return { p_body: { revision: 1, steps: step.steps.map(([text, done]) => ({ text, done })) } };
  if (step.kind === 'question')
    return { p_body: { revision: 1, question: step.question, options: [...step.options] } };
  const body = { revision: 2, label: step.label, control: 'read', detail: true };
  return step.kind === 'read'
    ? {
        p_body: { ...body, outcome: 'ok', ...step.shown },
        p_detail: { input: step.input, result: step.result },
      }
    : { p_body: { ...body, outcome: 'refused' }, p_detail: { input: step.input } };
}

const NOTES = {
  karla: [
    'Ich schreibe Angebote immer mit 2 % Skonto bei Zahlung innerhalb von 10 Tagen.',
    'Montags vor 8 Uhr keine Termine, da ist Wochenbesprechung.',
    'Auswertungen bitte als kurze Liste, nicht als Fließtext.',
  ].join('\n'),
  konrad: 'Rückrufe lege ich mir auf den Nachmittag.',
  kim: [
    'Kurze Antworten, ich lese sie auf der Baustelle.',
    'Ich habe den Kälteschein und darf Wärmepumpen in Betrieb nehmen.',
  ].join('\n'),
};
const RULES = [
  'Erst das Rohrnetz spülen, dann befüllen.',
  'In bewohnten Wohnungen immer Schuhüberzieher tragen und den Laufweg abdecken.',
  'Trinkwasserproben nimmt nur, wer die Schulung dafür hat.',
].join('\n');
const PROPOSALS = [
  { aktion: 'hinzufuegen', neu: 'Bei Gasthermen immer zuerst die Abgasmessung machen.' },
  {
    aktion: 'ersetzen',
    alt: 'Erst das Rohrnetz spülen, dann befüllen.',
    neu: 'Erst das Rohrnetz spülen, dann befüllen und entlüften.',
  },
];

/** What WerkFlow KI remembers for each person and knows about the company, with two changes that wait for the owner. */
async function seedMemory(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, ownerId, officeId } = seed;
  const first = { p_organization_id: organizationId, p_expected_version: 0, p_restore_version: null };
  for (const [person, note] of Object.entries(NOTES))
    await admin
      .rpc(
        'save_person_memory',
        rpcArgs('save_person_memory', {
          ...first,
          p_user_id: seed.records.id('user', person),
          p_content: note,
        }),
      )
      .throwOnError();
  await admin
    .rpc(
      'save_organization_memory',
      rpcArgs('save_organization_memory', {
        ...first,
        p_user_id: ownerId,
        p_document: 'regeln',
        p_content: RULES,
      }),
    )
    .throwOnError();
  for (const [index, change] of PROPOSALS.entries())
    await admin
      .rpc('propose_organization_memory', {
        p_organization_id: organizationId,
        p_user_id: officeId,
        p_thread_id: seed.records.id('chat', 'buero'),
        p_call_key: `company:${index}`,
        p_document: 'regeln',
        p_change: change,
      })
      .throwOnError();
}
