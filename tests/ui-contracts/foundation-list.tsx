import { useState } from 'react';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { Section } from '@/components/shared/section';
import { PageTabs } from '@/components/ui/page-tabs';
import { Group } from './foundation-parts';

const ITEMS = [
  { value: 'open', label: 'Offen', count: 2 },
  { value: 'closed', label: 'Erledigt', count: 0 },
];

export function FoundationList() {
  const [value, setValue] = useState('open');
  const [search, setSearch] = useState('');
  return (
    <Group
      title="Listenseite"
      note="Am Handy steht die Suche über den Reitern und die Hauptaktion unter der Liste."
    >
      <PageTabs label="Aufgabenstatus" items={ITEMS} loading />
      <ListPage
        title="Aufgaben"
        summary={value === 'open' ? '2 Aufgaben' : '0 Aufgaben'}
        primary={{ kind: 'action', label: 'Aufgabe anlegen', onClick: () => setValue('open') }}
      >
        <ListPageContent
          tabs={{ label: 'Aufgabenstatus', items: ITEMS, value, onChange: setValue }}
          search={{
            label: 'Aufgaben durchsuchen',
            placeholder: 'Aufgabe suchen…',
            refresh: 'Aufgaben aktualisieren',
            value: search,
            onChange: setSearch,
          }}
          results={
            value === 'open'
              ? {
                  kind: 'ready',
                  content: (
                    <Section
                      title="Heute"
                      count={2}
                      state={{
                        kind: 'ready',
                        content: (
                          <>
                            <p>Liefertermin prüfen</p>
                            <p>Rückruf vereinbaren</p>
                          </>
                        ),
                      }}
                    />
                  ),
                }
              : {
                  kind: 'empty',
                  empty: {
                    title: 'Noch keine erledigten Aufgaben',
                    reason: 'Hier siehst du die Aufgaben, die du abgehakt hast.',
                    nextStep: 'Wechsle zu „Offen“, um eine Aufgabe zu erledigen.',
                  },
                }
          }
        />
      </ListPage>
    </Group>
  );
}
