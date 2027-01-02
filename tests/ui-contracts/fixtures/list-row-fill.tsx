import { Trash2, Wrench } from 'lucide-react';
import { ListResultSkeleton } from '@/components/shared/list-result-frame';
import { ListResultRow } from '@/components/shared/list-rows';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { RowActionsMenu } from '@/components/ui/row-actions-menu';
import { mountFixture } from '../mount-fixture';

const link = { href: '/inventar' };
const menu = (
  <RowActionsMenu
    actions={[
      { label: 'Bearbeiten', icon: <Wrench />, onSelect: () => undefined },
      { label: 'Löschen', icon: <Trash2 />, onSelect: () => undefined, variant: 'destructive' },
    ]}
  />
);

/** A list's rows in the gutter of its page, and the two menus of the registry. */
function ListRowFillFixture() {
  return (
    <main className="px-4 sm:px-6">
      <h1>Komponentenverträge</h1>
      <div className="divide-y">
        <section aria-label="Gewählt">
          <ListResultRow title="Gewählte Zeile" link={link} actions={menu} selected />
        </section>
        <section aria-label="Mit Menü">
          <ListResultRow
            title="Zeile mit Menü"
            link={link}
            meta="A-024"
            actions={menu}
            below={<p>Schritt</p>}
          >
            <p>Weitere Angaben</p>
          </ListResultRow>
        </section>
        <section aria-label="Eingerückt">
          <ListResultRow title="Eingerückte Zeile" link={link} actions={menu} indented />
        </section>
        <section aria-label="Aufklappbar">
          <ListResultRow title="Aufklappbare Zeile" onToggle={() => undefined} />
        </section>
        <section aria-label="Ohne Ziel">
          <ListResultRow title="Zeile ohne Ziel" actions={menu} />
        </section>
        <section aria-label="Lädt">
          <ListResultSkeleton link={link} meta="…" actions />
        </section>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline">Weitere Aktionen</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>
            <Wrench />
            Bearbeiten
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive">
            <Trash2 />
            Löschen
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </main>
  );
}

mountFixture(<ListRowFillFixture />);
