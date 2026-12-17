import { randomUUID } from 'node:crypto';
import type { Database, Json } from '@werkflow/database-types';
import { shiftIsoDateByDays } from '../../../../lib/personnel/types';
import { rpcArgs } from '../../../../lib/supabase/rpc-args';
import { berlinInstant, day, workday, type CompanySeed } from './records';

type Kind = Database['public']['Enums']['work_artifact_kind'];

type Evidence = {
  kind: Kind;
  /** The job it was made on, or the project as a whole. */
  job?: string;
  project?: string;
  by: string;
  title: string;
  content: Json;
  /** A draft stays with its author; a submitted one waits for the office; an approved one passed it. */
  state: 'draft' | 'submitted' | 'approved';
};

/** A visit of that many days ago. */
const visit = (seed: CompanySeed, ago: number, from: string, to: string) => ({
  visitStartedAt: berlinInstant(day(seed, -ago), from),
  visitEndedAt: berlinInstant(day(seed, -ago), to),
});

const evidence = (seed: CompanySeed): readonly Evidence[] => [
  {
    kind: 'work_report',
    job: 'therme',
    by: 'kim',
    title: 'Wartung Gastherme, Familie Nowak',
    content: {
      // Kim's first visit of today, as the clock recorded it.
      visitStartedAt: new Date(Date.now() - 205 * 60_000).toISOString(),
      visitEndedAt: new Date(Date.now() - 105 * 60_000).toISOString(),
      performedWork:
        'Brenner und Wärmetauscher gereinigt, Siphon getauscht, Elektrode nachgestellt. Abgaswerte nach der Reinigung im Sollbereich.',
      outstandingWork: 'Das Ausdehnungsgefäß hält den Vordruck nicht mehr lange, bitte im Frühjahr tauschen.',
      materialsSummary: '1 Siphon, 1 Dichtungssatz',
    },
    state: 'submitted',
  },
  {
    kind: 'work_report',
    job: 'backstube',
    by: 'kim',
    title: 'Abfluss in der Backstube',
    content: { performedWork: 'Ablauf gespült und mit der Kamera bis zum Fallrohr geprüft.' },
    state: 'draft',
  },
  {
    kind: 'site_diary',
    job: 'waermepumpe',
    by: 'aleksandra',
    title: 'Bautagebuch Dachaufstellung',
    content: {
      workDate: day(seed, -1),
      progress: 'Fundamente ausgerichtet, erste Wärmepumpe steht und ist verschraubt.',
      peoplePresent: 'Aleksandra Wojciechowska, Jan-Philipp Hohenberger-Schuster',
      weatherConditions: 'Trocken, am Nachmittag starker Wind',
      deliveries: 'Zweite und dritte Wärmepumpe mit dem Kran auf das Dach gehoben',
      impediments: 'Der Kran stand eine Stunde wegen des Windes.',
    },
    state: 'submitted',
  },
  {
    kind: 'measurement',
    job: 'strang3',
    by: 'mehmet',
    title: 'Aufmaß Strang 3',
    content: {
      measurementDate: day(seed, -1),
      measurementLocation: 'Haus 3, Keller bis 4. Obergeschoss',
      measurementLines: [
        {
          description: 'Edelstahlrohr 28 mm, Steigstrang',
          location: 'Schacht links',
          quantity: '18.5',
          unit: 'meter',
        },
        {
          description: 'Wohnungsanschluss mit Absperrung',
          location: 'Je Geschoss',
          quantity: '5',
          unit: 'piece',
        },
        {
          description: 'Dämmung mit Brandschutzmanschette',
          location: 'Deckendurchführungen',
          quantity: '5',
          unit: 'piece',
        },
      ],
    },
    state: 'draft',
  },
  {
    kind: 'defect',
    job: 'strang3',
    by: 'kim',
    title: 'Schacht im 2. Obergeschoss ist zu eng',
    content: {
      defectDescription:
        'Die alte Abwasserleitung liegt weiter vorn als im Plan. Der neue Strang passt erst, wenn der Schacht geöffnet ist.',
      defectSeverity: 'medium',
      defectLocation: 'Haus 3, 2. Obergeschoss, Wohnung rechts',
      responsibleEmployeeRecordId: seed.records.id('employee', 'konrad'),
      dueDate: workday(seed, 3),
      defectState: 'open',
      proposedResolution: 'Trockenbauer öffnet den Schacht, danach zwei Stunden für uns.',
    },
    state: 'submitted',
  },
  {
    kind: 'work_report',
    job: 'rohrbruch',
    by: 'tobias',
    title: 'Notdienst Rohrbruch',
    content: {
      ...visit(seed, 6, '19:20', '22:05'),
      performedWork:
        'Leitung im Keller abgesperrt, 1,4 m verzinktes Rohr gegen Edelstahl getauscht, Hauptabsperrung erneuert und abgedrückt.',
      materialsSummary: '1,5 m Edelstahlrohr, 4 Pressfittings, 1 Kugelhahn',
    },
    state: 'approved',
  },
  {
    kind: 'work_report',
    job: 'oelheizung',
    by: 'tobias',
    title: 'Wartung Ölheizung',
    content: {
      ...visit(seed, 16, '09:00', '11:15'),
      performedWork: 'Düse und Filter gewechselt, Ruß- und Abgaswerte gemessen und im Ordner abgelegt.',
    },
    state: 'approved',
  },
  {
    kind: 'work_report',
    job: 'waschrinnen',
    by: 'mehmet',
    title: 'Waschrinnen angeschlossen',
    content: {
      ...visit(seed, 12, '07:30', '15:45'),
      performedWork: 'Beide Rinnen gesetzt, abgedichtet und angeschlossen. Mischer auf 38 Grad eingestellt.',
      materialsSummary: '2 Waschrinnen, 2 Thermostatmischer, 6 m Abflussrohr',
    },
    state: 'approved',
  },
  {
    kind: 'work_report',
    project: 'waschraum',
    by: 'mehmet',
    title: 'Abnahme Kinderwaschraum',
    content: {
      ...visit(seed, 11, '13:00', '14:10'),
      performedWork: 'Gemeinsame Abnahme mit der Leitung der Kita, alle Zapfstellen gespült und übergeben.',
    },
    state: 'approved',
  },
];

/** The reports of the running work, and the finished work of the past weeks that the weekly numbers count. */
export async function seedEvidence(seed: CompanySeed): Promise<void> {
  for (const report of evidence(seed)) await addEvidence(seed, report);
  await seedPastWork(seed);
}

async function addEvidence(seed: CompanySeed, report: Evidence): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const artifactId = randomUUID();
  const author = records.id('user', report.by);
  await admin
    .rpc(
      'create_work_artifact_revision',
      rpcArgs('create_work_artifact_revision', {
        p_organization_id: organizationId,
        p_actor_id: author,
        p_artifact_id: artifactId,
        p_revision_id: artifactId,
        p_expected_version: 0,
        p_job_id: report.job ? records.id('job', report.job) : null,
        p_project_id: report.project ? records.id('project', report.project) : null,
        p_kind: report.kind,
        p_visibility: report.kind === 'work_report' ? 'customer_facing' : 'internal_only',
        p_captured_at: new Date().toISOString(),
        p_title: report.title,
        p_content: report.content,
        p_corrects_revision_id: null,
        p_correction_reason: null,
        p_submit: report.state !== 'draft',
        p_submit_action_id: report.state === 'draft' ? null : randomUUID(),
      }),
    )
    .throwOnError();
  if (report.state !== 'approved') return;
  const approve = {
    p_organization_id: organizationId,
    p_actor_id: officeId,
    p_artifact_id: artifactId,
    p_revision_id: artifactId,
    p_action_id: randomUUID(),
    p_expected_version: 1,
    p_action_type: 'internal_approved',
  } as const;
  await admin
    .rpc(
      'record_work_artifact_action',
      rpcArgs('record_work_artifact_action', {
        ...approve,
        p_reason: null,
        p_comment: null,
        p_responsibility_snapshot: {},
        p_customer_context: {},
        p_signature_document_id: null,
      }),
    )
    .throwOnError();
}

/** Finished work by weeks before this one: what, for whom, who did it, and whether a report came with it. */
const PAST_WORK: readonly (readonly [
  week: number,
  title: string,
  customer: string,
  person: string,
  report: boolean,
])[] = [
  [11, 'Waschtischarmatur im Gäste-WC tauschen', 'hartmann', 'mehmet', false],
  [10, 'Heizungsanlage vor der Heizperiode prüfen', 'weg', 'kim', true],
  [10, 'Spülkasten in Wohnung 12 instand setzen', 'sonnenhang', 'tobias', false],
  [9, 'Thermostatventile in drei Büros tauschen', 'fischer', 'kim', true],
  [8, 'Gasleitung auf Dichtheit prüfen', 'wiesner', 'kim', true],
  [8, 'Abfluss im Waschraum frei machen', 'kita', 'tobias', false],
  [7, 'Durchlauferhitzer im Behandlungsraum 2 tauschen', 'vollmer', 'mehmet', true],
  [6, 'Heizkörper entlüften und Anlage nachfüllen', 'brandstetter', 'tobias', true],
  [5, 'Undichten Eckventilanschluss erneuern', 'sonnenhang', 'mehmet', true],
  [5, 'Regler der Fußbodenheizung neu einstellen', 'nowak', 'kim', false],
  [4, 'Warmwasserzirkulation wieder in Betrieb nehmen', 'weg', 'aleksandra', true],
  [3, 'Kondensatpumpe im Heizungskeller tauschen', 'fischer', 'tobias', true],
  [3, 'Druckminderer am Hausanschluss erneuern', 'hartmann', 'mehmet', true],
  [2, 'Außenwasserhahn frostsicher umbauen', 'kita', 'mehmet', true],
  [2, 'Notdienst: Heizung ohne Funktion', 'nowak', 'kim', true],
  [1, 'Legionellenschaltung prüfen und protokollieren', 'vollmer', 'tobias', true],
];

async function seedPastWork(seed: CompanySeed): Promise<void> {
  const { admin, organizationId, officeId, records } = seed;
  const jobs = PAST_WORK.map(([week, title, customer, person, report], index) => {
    const finished = shiftIsoDateByDays(seed.monday, -7 * week + (index % 4));
    return {
      id: randomUUID(),
      number: `AUF-${seed.today.slice(0, 4)}-${String(81 + index).padStart(3, '0')}`,
      title,
      customer,
      worker: records.id('user', person),
      report,
      started: berlinInstant(finished, '12:50'),
      finished: berlinInstant(finished, '14:40'),
      handedOver: berlinInstant(shiftIsoDateByDays(finished, 1), '09:30'),
      created: berlinInstant(shiftIsoDateByDays(finished, -9), '11:05'),
    };
  });
  await admin
    .from('jobs')
    .insert(
      jobs.map((job) => ({
        id: job.id,
        organization_id: organizationId,
        created_by: officeId,
        job_number: job.number,
        title: job.title,
        client_id: records.id('customer', job.customer),
        site_id: records.id('site', job.customer),
        contact_id: records.id('contact', job.customer),
        status: 'fertig' as const,
        execution_state: 'handed_over' as const,
        execution_version: 2,
        created_at: job.created,
      })),
    )
    .throwOnError();
  await admin
    .from('work_execution_events')
    .insert(
      jobs.flatMap((job) =>
        (
          [
            ['in_progress', 'execution_complete', job.worker, job.finished],
            ['execution_complete', 'handed_over', officeId, job.handedOver],
          ] as const
        ).map(([from, to, by, at], step) => ({
          organization_id: organizationId,
          job_id: job.id,
          event_type: 'transitioned',
          from_state: from,
          to_state: to,
          previous_version: step,
          resulting_version: step + 1,
          gate_fingerprint: '0'.repeat(64),
          created_by: by,
          created_at: at,
        })),
      ),
    )
    .throwOnError();
  const reports = jobs.filter((job) => job.report).map((job) => ({ ...job, reportId: randomUUID() }));
  await admin
    .from('work_artifacts')
    .insert(
      reports.map((job) => ({
        id: job.reportId,
        organization_id: organizationId,
        job_id: job.id,
        kind: 'work_report' as const,
        status: 'approved' as const,
        created_by: job.worker,
        created_at: job.finished,
        updated_at: job.handedOver,
      })),
    )
    .throwOnError();
  await admin
    .from('work_artifact_revisions')
    .insert(
      reports.map((job) => ({
        id: job.reportId,
        organization_id: organizationId,
        artifact_id: job.reportId,
        revision_number: 1,
        kind: 'work_report' as const,
        visibility: 'customer_facing' as const,
        captured_at: job.finished,
        visit_started_at: job.started,
        visit_ended_at: job.finished,
        title: job.title,
        performed_work: 'Arbeit wie beauftragt ausgeführt, Anlage geprüft und sauber übergeben.',
        created_by: job.worker,
        created_at: job.finished,
      })),
    )
    .throwOnError();
  for (const job of reports)
    await admin
      .from('work_artifacts')
      .update({ current_revision_id: job.reportId })
      .eq('id', job.reportId)
      .throwOnError();
}
