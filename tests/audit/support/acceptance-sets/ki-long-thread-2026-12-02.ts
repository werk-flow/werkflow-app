import { kiOrganizationFor, seedKiThread } from '../../../golden/support/db/ki';
import type { TestWorld } from '../../../golden/support/world';
import { acceptanceSet, type OpenSet } from '../acceptance-sets';

/**
 * werk-flow/werkflow-planning#537 of 2026-12-02: a long WerkFlow KI thread in
 * the run's KI organization, thirty turns with answers of several paragraphs,
 * more than one window holds. It opens at its latest messages, and older
 * history pages in as the person scrolls up, with nothing busy in the chat.
 */
async function longThread(world: TestWorld): Promise<{ route: string }> {
  const ki = await kiOrganizationFor(world);
  const threadId = await seedKiThread(
    ki,
    'admin',
    Array.from({ length: 30 }, (_, index) => [
      { role: 'user' as const, text: `Frage ${index + 1}: Was prüfe ich, wenn der Anlagendruck fällt?` },
      {
        role: 'assistant' as const,
        text: [
          `Antwort ${index + 1}: Prüf zuerst den Druck am Manometer der Therme.`,
          'Liegt er unter 1 bar, füll Wasser nach und entlüfte die Heizkörper im Obergeschoss.',
          'Notier den Wert im Arbeitsbericht, damit das Büro ihn beim nächsten Einsatz sieht.',
        ].join('\n\n'),
      },
    ]).flat(),
  );
  return { route: `/ki?chat=${threadId}` };
}

function kiLongThreadCaptures(): OpenSet {
  return {
    id: 'ki-long-thread-2026-12-02',
    captures: [
      {
        id: 'admin-ki-langer-chat',
        role: 'admin',
        route: '/ki',
        view: { kind: 'page' },
        destination: longThread,
        account: async (world: TestWorld) => {
          const ki = await kiOrganizationFor(world);
          return { user: ki.users.admin, organizationId: ki.organizationId };
        },
        widths: [1280, 375],
        schemes: ['light', 'dark'],
      },
    ],
    standalone: [],
  };
}

acceptanceSet(kiLongThreadCaptures());
