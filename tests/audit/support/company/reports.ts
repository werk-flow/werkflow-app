import { TEST_SUPPORT_USER } from '../../../../lib/testing/support-user';
import {
  ensureSupportUser,
  seedProblemReport,
  seedTriagedProblemReport,
} from '../../../golden/support/db/problem-reports';
import { berlinInstant, day, type CompanySeed } from './records';

type Report = {
  person: 'karla' | 'konrad' | 'kim';
  /** Days before today, and the time. */
  sent: readonly [number, string];
  text: string;
  state: 'new' | 'in progress' | { answer: string };
};

const REPORTS: readonly Report[] = [
  {
    person: 'kim',
    sent: [9, '15:12'],
    text: 'Im Keller ohne Empfang konnte ich die Pause nicht eintragen.',
    state: {
      answer:
        'Danke für den Hinweis. Pausen werden jetzt auch ohne Netz gespeichert und später übertragen. Bitte lade die App einmal neu.',
    },
  },
  {
    person: 'kim',
    sent: [1, '10:40'],
    text: 'Beim Aufmaß springt die Seite nach dem Speichern wieder ganz nach oben.',
    state: 'in progress',
  },
  {
    person: 'karla',
    sent: [4, '08:55'],
    text: 'Im Angebot hätte ich gern eine Zwischensumme je Titel, damit der Kunde die Bauabschnitte vergleichen kann.',
    state: 'in progress',
  },
  {
    person: 'karla',
    sent: [1, '17:30'],
    text: 'Der Kalender zeigt beim Drucken nur vier Mitarbeitende.',
    state: 'new',
  },
];

const SENT_FROM = {
  routeTemplate: '/auftraege/[jobNumber]',
  recentActions: [
    { routeTemplate: '/kalender', controlLabel: 'Auftrag öffnen' },
    { routeTemplate: '/auftraege/[jobNumber]', controlLabel: 'Speichern' },
  ],
  clientErrors: [],
  appVersion: null,
  device: { platform: 'android', browser: 'chrome', viewport: { width: 412, height: 915 } },
  offline: false,
};

/** What the people reported to support, and how far support is with it. */
export async function seedReports(seed: CompanySeed): Promise<void> {
  await ensureSupportUser();
  for (const { person, sent, text, state } of REPORTS) {
    const report = {
      orgId: seed.organizationId,
      reporterId: seed.records.id('user', person),
      description: text,
      createdAt: berlinInstant(day(seed, -sent[0]), sent[1]),
    };
    const id = await (state === 'new' ? seedProblemReport(report) : seedTriagedProblemReport(report));
    if (state === 'in progress') seed.records.add('report', person, id);
    // The copy support reads. The texts name no person, so nothing is left out of it.
    await seed.admin
      .rpc('record_problem_report_scrub', {
        p_organization_id: seed.organizationId,
        p_report_id: id,
        p_scrubbed_description: text,
        p_scrubbed_context: SENT_FROM,
        p_scrub_version: 1,
      })
      .throwOnError();
    if (typeof state === 'object') {
      await seed.admin
        .rpc('triage_problem_report', {
          p_organization_id: seed.organizationId,
          p_report_id: id,
          p_actor_id: TEST_SUPPORT_USER.id,
          p_changes: { status: 'erledigt', response: state.answer },
          p_expected: { status: 'in_bearbeitung', response: null },
          p_support_ids: [],
        })
        .throwOnError();
    }
  }
}
