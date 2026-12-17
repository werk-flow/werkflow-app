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
    if (state === 'new') seed.records.add('report', person, await seedProblemReport(report));
    else {
      const id = await seedTriagedProblemReport(report);
      if (state === 'in progress') continue;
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
