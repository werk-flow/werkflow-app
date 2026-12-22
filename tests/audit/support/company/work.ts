import { randomUUID } from 'node:crypto';
import { LIST_PAGE_SIZE } from '../../../../lib/ui/list-pagination';
import type { Database } from '@werkflow/database-types';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { seedDeclaredWorkDependency } from '../../../golden/support/db/work';
import { berlinInstant, day, workday, type CompanySeed } from './records';

type ExecutionState = Database['public']['Enums']['work_execution_state'];

type Project = {
  key: string;
  number: string;
  name: string;
  customer: string;
  lead: string;
  description: string;
};

type Job = {
  key: string;
  /** The running number of the year, after the project's or on its own. */
  number: string;
  title: string;
  customer: string;
  project?: string;
  description: string;
  priority?: 'niedrig' | 'mittel' | 'hoch';
  people?: readonly string[];
  minutes?: number;
  /** The work steps; one that starts with „✓“ is done. */
  steps?: readonly string[];
};

const PROJECTS: readonly Project[] = [
  {
    key: 'vorplanung',
    number: '002',
    name: 'Wärmerückgewinnung in der Backstube',
    customer: 'wiesner',
    lead: 'kim',
    description: 'Vorbesprechung mit dem Ofenbauer.',
  },
  {
    key: 'druckhaltung',
    number: '003',
    name: 'Druckhaltung der Werkstatt erneuern',
    customer: 'fischer',
    lead: 'kim',
    description: 'Arbeiten auf die Betriebsferien legen.',
  },
  {
    key: 'heizzentrale',
    number: '007',
    name: 'Strangsanierung und neue Heizzentrale Wohnanlage Sonnenhang, Haus 3 bis 7',
    customer: 'sonnenhang',
    lead: 'aleksandra',
    description:
      'Austausch der beiden Gaskessel gegen eine Wärmepumpenkaskade mit Spitzenlastkessel und Erneuerung der Trinkwasserstränge. Die Wohnungen bleiben bewohnt, Sperrungen höchstens vier Stunden am Stück.',
  },
  {
    key: 'bad',
    number: '011',
    name: 'Badsanierung Dachgeschoss',
    customer: 'hartmann',
    lead: 'mehmet',
    description: 'Bodengleiche Dusche, Vorwandelement mit WC und Doppelwaschtisch. Fliesen kommen bauseits.',
  },
  {
    key: 'waschraum',
    number: '004',
    name: 'Kinderwaschraum mit zwei Waschrinnen',
    customer: 'kita',
    lead: 'mehmet',
    description: 'Waschrinnen in zwei Höhen, Thermostatmischer und neue Anschlüsse. Umbau in den Ferien.',
  },
];

/** The name of a project, for the rows that mention it. */
export function projectName(key: string): string {
  const project = PROJECTS.find((candidate) => candidate.key === key);
  if (!project) throw new Error(`The company has no project „${key}“.`);
  return project.name;
}

const JOBS: readonly Job[] = [
  {
    key: 'druckprobe',
    number: '097',
    title: 'Ausdehnungsgefäß prüfen',
    customer: 'fischer',
    project: 'druckhaltung',
    description: 'Vordruck und Fülldruck festhalten.',
  },
  {
    key: 'waschrinnen',
    number: '098',
    title: 'Waschrinnen setzen und anschließen',
    customer: 'kita',
    project: 'waschraum',
    description: 'Beide Rinnen setzen, anschließen und mit der Leitung der Kita abnehmen.',
    people: ['mehmet', 'azubi'],
    minutes: 1920,
    steps: ['✓ Alte Becken ausbauen', '✓ Rinnen setzen und abdichten', '✓ Mischer auf 38 Grad einstellen'],
  },
  {
    key: 'demontage',
    number: '101',
    title: 'Alte Gaskessel und Verteiler demontieren',
    customer: 'sonnenhang',
    project: 'heizzentrale',
    description: 'Beide Kessel stilllegen, zerlegen und über die Kellertreppe ausbringen.',
    people: ['kim', 'aleksandra', 'azubi'],
    minutes: 2880,
    steps: [
      '✓ Anlage entleeren',
      '✓ Gaszufuhr verschließen und abdrücken',
      '✓ Kessel zerlegen und entsorgen',
    ],
  },
  {
    key: 'waermepumpe',
    number: '102',
    title: 'Luft-Wasser-Wärmepumpen aufstellen und hydraulisch anbinden',
    customer: 'sonnenhang',
    project: 'heizzentrale',
    description: 'Drei Außengeräte auf das Fundament im Hof, Leitungsführung durch den Kellerlichtschacht.',
    priority: 'hoch',
    people: ['aleksandra', 'azubi'],
    minutes: 4800,
    steps: [
      '✓ Fundament und Schallschutz abnehmen',
      '✓ Außengeräte aufstellen und ausrichten',
      'Vor- und Rücklauf bis zum Pufferspeicher legen',
      'Dichtheitsprüfung mit Protokoll',
      'Leitungen dämmen',
    ],
  },
  {
    key: 'strang3',
    number: '103',
    title: 'Trinkwasserstränge Haus 3 erneuern',
    customer: 'sonnenhang',
    project: 'heizzentrale',
    description:
      'Vier Stränge über drei Geschosse. Nach jedem Strang spülen und die Wohnungen wieder anschließen.',
    people: ['kim', 'mehmet'],
    minutes: 3360,
    steps: [
      '✓ Strang 1 und 2 tauschen und spülen',
      'Strang 3 tauschen und spülen',
      'Strang 4 tauschen und spülen',
      'Brandschutzmanschetten setzen und fotografieren',
    ],
  },
  {
    key: 'strang4',
    number: '104',
    title: 'Trinkwasserstränge Haus 4 und 5 erneuern',
    customer: 'sonnenhang',
    project: 'heizzentrale',
    description: 'Beginn erst nach dem Aushang für die Mieterinnen und Mieter.',
    people: ['mehmet', 'tobias'],
    minutes: 4800,
  },
  {
    key: 'abgleich',
    number: '105',
    title: 'Hydraulischer Abgleich und Einregulierung der Gesamtanlage',
    customer: 'sonnenhang',
    project: 'heizzentrale',
    description: 'Abgleich nach Verfahren B, danach Einweisung des Hausmeisters.',
    minutes: 960,
  },
  {
    key: 'rohinstallation',
    number: '111',
    title: 'Rohinstallation für Dusche, WC und Waschtisch',
    customer: 'hartmann',
    project: 'bad',
    description: 'Leitungen in der Vorwand, Ablauf der Dusche bodengleich.',
    people: ['mehmet', 'azubi'],
    minutes: 1440,
    steps: ['✓ Vorwandelement setzen', '✓ Leitungen verlegen und abdrücken', '✓ Fotos vor dem Verschließen'],
  },
  {
    key: 'fertiginstallation',
    number: '112',
    title: 'Fertiginstallation und Einweisung',
    customer: 'hartmann',
    project: 'bad',
    description: 'Sobald die Fliesen verfugt sind. Glaswand der Dusche liegt im Lager, Regal 4.',
    people: ['mehmet'],
    minutes: 720,
  },
  {
    key: 'therme',
    number: '121',
    title: 'Gastherme warten und Abgasmessung',
    customer: 'nowak',
    description: 'Jährliche Wartung. Beim letzten Mal war der Siphon verkalkt, bitte Ersatz mitnehmen.',
    people: ['kim'],
    minutes: 90,
    steps: ['✓ Brenner und Wärmetauscher reinigen', '✓ Siphon prüfen', '✓ Abgasmessung eintragen'],
  },
  {
    key: 'backstube',
    number: '122',
    title: 'Abfluss in der Backstube reinigen und Geruchsverschluss tauschen',
    customer: 'wiesner',
    description:
      'Das Becken neben dem Knetraum läuft seit Montag nur noch langsam ab. Zugang über den Hof, Ansprechpartnerin vor Ort ist Claudia Wiesner.',
    priority: 'hoch',
    people: ['kim'],
    minutes: 120,
    steps: [
      '✓ Ablauf spülen und mit der Kamera prüfen',
      'Geruchsverschluss tauschen',
      'Dichtheit prüfen und Arbeitsplatz reinigen',
      'Foto vom neuen Anschluss',
    ],
  },
  {
    key: 'kita',
    number: '123',
    title: 'Untertischgeräte in zwei Waschräumen tauschen und Thermostatmischer einbauen',
    customer: 'kita',
    description: 'Arbeiten nur zwischen 12 und 14 Uhr, dann schlafen die Kinder im anderen Gebäudeteil.',
    people: ['mehmet'],
    minutes: 240,
  },
  {
    key: 'probe',
    number: '124',
    title: 'Trinkwasserprobe nehmen, zwei Entnahmestellen',
    customer: 'vollmer',
    description: 'Vor Beginn der Sprechstunde. Probenflaschen liegen im Kühlfach der Werkstatt.',
    people: ['tobias'],
    minutes: 60,
  },
  {
    key: 'rohrbruch',
    number: '125',
    title: 'Notdienst: Rohrbruch im Keller',
    customer: 'brandstetter',
    description:
      'Verzinkte Leitung hinter der Werkbank gerissen. Abschnitt erneuert, Hauptabsperrung getauscht.',
    priority: 'hoch',
    people: ['tobias', 'kim'],
    minutes: 180,
    steps: ['✓ Leck abdichten', '✓ Leitungsabschnitt erneuern', '✓ Hauptabsperrung tauschen'],
  },
  {
    key: 'lueftung',
    number: '126',
    title: 'Lüftungsgerät der Werkstatthalle instand setzen',
    customer: 'fischer',
    description: 'Der Ventilator schlägt an. Das Lager ist bestellt, Lieferzeit etwa eine Woche.',
    people: ['tobias', 'kim'],
    minutes: 300,
  },
  {
    key: 'pumpe',
    number: '127',
    title: 'Umwälzpumpe im Heizungskeller tauschen',
    customer: 'weg',
    description: 'Hocheffizienzpumpe mit Dämmschale, Rückgabe der alten Pumpe an die Hausverwaltung.',
    people: ['kim'],
    steps: ['Typenschild aufnehmen', 'Absperrungen prüfen', 'Pumpe tauschen'],
    minutes: 150,
  },
  {
    key: 'heizkoerper',
    number: '128',
    title: 'Heizkörper im Kinderzimmer versetzen',
    customer: 'nowak',
    description: 'Die Familie entscheidet noch, an welche Wand das Bett kommt.',
    priority: 'niedrig',
    people: ['kim'],
    minutes: 180,
  },
  {
    key: 'armaturen',
    number: '129',
    title: 'Waschtischarmaturen auf berührungslos umrüsten',
    customer: 'vollmer',
    description: 'Vier Behandlungsräume und das Personal-WC.',
    minutes: 360,
  },
  {
    key: 'speicher',
    number: '130',
    title: 'Warmwasserspeicher entkalken',
    customer: 'wiesner',
    description: 'Abgesagt, der Speicher wird mit dem Umbau der Backstube ersetzt.',
    minutes: 120,
  },
  {
    key: 'oelheizung',
    number: '131',
    title: 'Ölheizung warten, Düse und Filter wechseln',
    customer: 'brandstetter',
    description: 'Wartung nach Vertrag.',
    people: ['tobias'],
    minutes: 120,
    steps: ['✓ Düse und Filter wechseln', '✓ Ruß- und Abgaswerte messen'],
  },
];

/**
 * When and from when a project was planned. The projects start on one day, so a list sorted by date
 * orders them by when they were created, newest first. Each was created in the minute of its number,
 * the way numbers follow one another; with one shared minute the order fell to the ids, which every
 * fresh world draws anew, and WerkFlow KI's start named another customer from run to run.
 */
function projectDates(seed: CompanySeed, project: Project): { start: string; createdAt: string } {
  return {
    start: workday(seed, -40),
    createdAt: berlinInstant(day(seed, -64), `10:${project.number.slice(-2)}`),
  };
}

/** Refuses two projects a date-sorted list could only order by their random ids. */
function assertProjectsOrdered(seed: CompanySeed): void {
  const seen = new Map<string, string>();
  for (const project of PROJECTS) {
    const { start, createdAt } = projectDates(seed, project);
    const tie = seen.get(`${start} ${createdAt}`);
    if (tie)
      throw new Error(
        `The projects „${tie}“ and „${project.key}“ share their start and creation time, so their order in a list changes from world to world.`,
      );
    seen.set(`${start} ${createdAt}`, project.key);
  }
}

/** The projects and jobs, all still at their start; `finishWork` moves them on once time is recorded on them. */
export async function seedWork(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const year = seed.today.slice(0, 4);
  assertProjectsOrdered(seed);
  for (const project of PROJECTS) {
    const { start, createdAt } = projectDates(seed, project);
    const { data: saved } = await admin
      .from('projects')
      .insert({
        organization_id: organizationId,
        created_by: officeId,
        project_number: `PRJ-${year}-${project.number}`,
        name: project.name,
        description: project.description,
        ...place(seed, project.customer),
        planned_start_date: start,
        planned_end_date: workday(seed, 35),
        created_at: createdAt,
      })
      .select('id')
      .single()
      .throwOnError();
    records.add('project', project.key, saved.id);
    await nameLead(seed, { project: saved.id }, project.lead);
  }
  await seedJobs(seed);
  await requirePumpPhoto(seed);
  await seedDeclaredWorkDependency({
    orgId: organizationId,
    actorId: officeId,
    jobId: records.id('job', 'abgleich'),
    kind: 'external_trade',
    description: 'Der Elektriker schließt die Regelung der Kaskade an.',
    effect: 'blocks_start',
  });
}

async function seedJobs(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  // A route of older, undated inspections fills a second page even for the field worker.
  const inspections = Array.from(
    { length: LIST_PAGE_SIZE },
    (_, index): Job => ({
      key: `ventile-${index}`,
      number: String(index + 200),
      customer: 'sonnenhang',
      people: ['kim'],
      title: `Heizkörperventile prüfen, Haus 3, Wohnung ${index + 1}`,
      description: 'Ventile auf Dichtheit und Funktion prüfen.',
    }),
  );
  const jobs = [...JOBS, ...inspections];
  await admin
    .from('jobs')
    .insert(
      jobs.map((job, index) => ({
        id: records.add('job', job.key, randomUUID()),
        organization_id: organizationId,
        created_by: officeId,
        job_number: `AUF-${seed.today.slice(0, 4)}-${job.number}`,
        title: job.title,
        description: job.description,
        priority: job.priority ?? 'mittel',
        planned_working_minutes: job.minutes ?? null,
        project_id: job.project ? records.id('project', job.project) : null,
        created_at:
          index < JOBS.length
            ? berlinInstant(workday(seed, 3 * index - 65), `${String(8 + (index % 7)).padStart(2, '0')}:25`)
            : berlinInstant(day(seed, -70), `09:${String(index - JOBS.length).padStart(2, '0')}`),
        ...place(seed, job.customer),
      })),
    )
    .throwOnError();
  await admin
    .from('job_assignments')
    .insert(
      jobs.flatMap((job) =>
        (job.people ?? []).map((key) => ({
          job_id: records.id('job', job.key),
          organization_id: organizationId,
          assigned_by: officeId,
          user_id: records.id('user', key),
        })),
      ),
    )
    .throwOnError();
  for (const job of JOBS)
    if (job.steps) await addSteps(seed, records.id('job', job.key), job.steps, job.people?.[0]);
}

async function requirePumpPhoto(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const { data: step } = await admin
    .from('job_instruction_items')
    .select('id')
    .eq('job_id', records.id('job', 'pumpe'))
    .eq('sort_order', 0)
    .single()
    .throwOnError();
  await admin
    .rpc('update_instruction_item_details', {
      p_actor_id: officeId,
      p_organization_id: organizationId,
      p_instruction_item_id: step.id,
      p_item_kind: 'task',
      p_requirement_state: 'required',
      p_group_label: 'Vor dem Ausbau',
      p_notes: 'Auf dem Foto müssen die Förderhöhe und die Modellbezeichnung lesbar sein.',
      p_evidence: [
        {
          id: randomUUID(),
          description: 'Typenschild der alten Pumpe',
          document_category: 'photo',
          sort_order: 0,
        },
      ],
      p_predecessor_item_ids: [],
    })
    .throwOnError();
}

function place(seed: CompanySeed, customer: string) {
  return {
    client_id: seed.records.id('customer', customer),
    site_id: seed.records.id('site', customer),
    contact_id: seed.records.id('contact', customer),
  };
}

async function nameLead(
  seed: CompanySeed,
  target: { project: string } | { job: string },
  key: string,
): Promise<void> {
  await seed.admin
    .rpc(
      'name_work_lead',
      rpcArgs('name_work_lead', {
        p_organization_id: seed.organizationId,
        p_actor_id: seed.officeId,
        p_project_id: 'project' in target ? target.project : null,
        p_job_id: 'job' in target ? target.job : null,
        p_lead_user_id: seed.records.id('user', key),
        p_expected_lead_id: null,
      }),
    )
    .throwOnError();
}

async function addSteps(
  seed: CompanySeed,
  jobId: string,
  steps: readonly string[],
  worker: string | undefined,
): Promise<void> {
  await seed.admin
    .from('job_instruction_items')
    .insert(
      steps.map((step, index) => {
        const done = step.startsWith('✓ ');
        return {
          organization_id: seed.organizationId,
          job_id: jobId,
          content: done ? step.slice(2) : step,
          sort_order: index,
          is_completed: done,
          created_by: seed.officeId,
          ...(done && worker
            ? {
                last_status_changed_by: seed.records.id('user', worker),
                last_status_changed_at: new Date().toISOString(),
              }
            : {}),
        };
      }),
    )
    .throwOnError();
}

/** Moves a job on as the office does, through the product's own function; a state it already has is skipped. */
async function moveJob(
  seed: CompanySeed,
  key: string,
  states: readonly { to: ExecutionState; reason?: string }[],
): Promise<void> {
  const jobId = seed.records.id('job', key);
  for (const { to, reason } of states) {
    const { data: job } = await seed.admin
      .from('jobs')
      .select('execution_state, execution_version')
      .eq('id', jobId)
      .single()
      .throwOnError();
    if (job.execution_state === to) continue;
    await seed.admin
      .rpc(
        'transition_work_execution',
        rpcArgs('transition_work_execution', {
          p_organization_id: seed.organizationId,
          p_actor_id: seed.officeId,
          p_target_type: 'job',
          p_target_id: jobId,
          p_expected_version: job.execution_version,
          p_to_state: to,
          p_reason: reason ?? null,
          p_override_gates: false,
        }),
      )
      .throwOnError();
  }
}

/** The state each job has on an ordinary working day. Runs after the recorded time, which no finished job takes. */
export async function finishWork(seed: CompanySeed): Promise<void> {
  for (const key of ['waschrinnen', 'demontage', 'rohinstallation', 'rohrbruch', 'oelheizung', 'therme'])
    await moveJob(seed, key, [{ to: 'in_progress' }, { to: 'execution_complete' }]);
  await moveJob(seed, 'lueftung', [
    { to: 'in_progress' },
    { to: 'interrupted', reason: 'Das Ventilatorlager ist bestellt und kommt in einer Woche.' },
  ]);
  await moveJob(seed, 'speicher', [
    { to: 'cancelled', reason: 'Der Speicher wird mit dem Umbau der Backstube ersetzt.' },
  ]);
  await seed.admin
    .rpc('park_work_target', {
      p_organization_id: seed.organizationId,
      p_actor_id: seed.officeId,
      p_target_type: 'job',
      p_target_id: seed.records.id('job', 'heizkoerper'),
      p_expected_execution_version: 0,
      p_reason: 'customer',
      p_details: 'Familie Nowak meldet sich, sobald die Möbel stehen.',
      p_responsible_employee_record_id: seed.records.id('employee', 'konrad'),
      p_next_review_date: day(seed, 6),
    })
    .throwOnError();
}
