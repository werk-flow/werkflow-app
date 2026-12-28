import { TextBlockPageSkeleton } from '@/components/angebote/textbausteine/textbausteine-skeleton';
import { useState } from 'react';
import { TextBlocksContent } from '@/components/angebote/textbausteine/textbausteine-content';
import { Button } from '@/components/ui/button';
import { parseTextBlockListQuery } from '@/lib/price-catalog/list-page';
import { LIST_PAGE_SIZE } from '@/lib/ui/list-pagination';
import type { TextBlockListEntry } from '@/lib/price-catalog/text-blocks';
import { CatalogContext } from './leistungen-boundaries';
import { useSearchParams } from './list-navigation-service-boundaries';

const ORGANIZATION = '38880000-0000-4000-8000-000000000010';

const existing: TextBlockListEntry = {
  id: '38880000-0000-4000-8000-000000000101',
  kind: 'schluss',
  name: 'Schluss Standard',
  body: 'Wir freuen uns auf Ihren Auftrag.\n\nMit freundlichen Grüßen',
  version: 1,
  archived: false,
};

/** The id the stub save answers for a new Textbaustein (offers-service-boundaries.ts). */
export const CREATED_TEXT_BLOCK_ID = '38880000-0000-4000-8000-000000000102';

const fullPage = Array.from({ length: LIST_PAGE_SIZE }, (_, index) => ({
  ...existing,
  id: String(index),
  name: `Angebot ${String(index + 1)}`,
}));

export function TextBlocksContractFixture() {
  const [entries, setEntries] = useState<TextBlockListEntry[] | null>([existing]);
  const params = Object.fromEntries(useSearchParams().entries());
  const rows = params.ansicht === 'archiviert' ? [] : entries;
  const total = rows === fullPage ? LIST_PAGE_SIZE + 1 : (rows?.length ?? 0);
  return (
    <CatalogContext>
      <Button onClick={() => setEntries(fullPage)}>Volle Seite lesen</Button>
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
      <Button onClick={() => setEntries([])}>Archivierten Stand lesen</Button>
      <Button onClick={() => setEntries(null)}>Fehler lesen</Button>
      {params.laedt ? (
        <TextBlockPageSkeleton />
      ) : (
        <TextBlocksContent
          page={
            !params.fehler && rows
              ? {
                  entries: rows,
                  total,
                  hasAnyTextBlock: true,
                }
              : null
          }
          query={parseTextBlockListQuery(params)}
          organizationId={ORGANIZATION}
        />
      )}
    </CatalogContext>
  );
}
