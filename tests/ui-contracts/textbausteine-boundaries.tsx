import { useState } from 'react';
import { TextBlocksContent } from '@/components/angebote/textbausteine/textbausteine-content';
import { PageActionButton, PageActionProvider } from '@/components/shared/page-action';
import { Button } from '@/components/ui/button';
import type { TextBlockListEntry } from '@/lib/price-catalog/text-blocks';

const ORGANIZATION = '38880000-0000-4000-8000-000000000010';

const existing: TextBlockListEntry = {
  id: '38880000-0000-4000-8000-000000000101',
  kind: 'schluss',
  name: 'Schluss Standard',
  body: 'Wir freuen uns auf Ihren Auftrag.',
  version: 1,
  archived: false,
};

/** The id the stub save answers for a new Textbaustein (offers-service-boundaries.ts). */
export const CREATED_TEXT_BLOCK_ID = '38880000-0000-4000-8000-000000000102';

export function TextBlocksContractFixture() {
  const [entries, setEntries] = useState([existing]);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      <PageActionProvider>
        <PageActionButton>Textbaustein anlegen</PageActionButton>
        <Button
          onClick={() =>
            setEntries([
              {
                id: CREATED_TEXT_BLOCK_ID,
                kind: 'einleitung',
                name: 'Einleitung Wartung',
                body: 'Vielen Dank für Ihre Anfrage.',
                version: 1,
                archived: false,
              },
              existing,
            ])
          }
        >
          Gespeicherten Stand lesen
        </Button>
        <TextBlocksContent
          entries={entries}
          total={entries.length}
          hasAnyTextBlock
          query={{ search: '', view: 'aktiv', kind: null, page: 1 }}
          organizationId={ORGANIZATION}
        />
      </PageActionProvider>
    </main>
  );
}
