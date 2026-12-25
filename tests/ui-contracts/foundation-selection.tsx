import { Undo2, CalendarPlus, CircleParking, FileDown, Mail, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { BulkBar } from '@/components/shared/bulk-bar';
import { DialogLayout } from '@/components/shared/dialog-layout';
import { ListDropSurface, ListSelectionSurface } from '@/components/shared/list-drop-surface';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { ListCheckbox } from '@/components/ui/list-checkbox';
import { Label } from '@/components/ui/label';
import { Group, Stage } from './foundation-parts';

const TASKS = ['Heizkreis prüfen', 'Pumpe tauschen', 'Ventil einstellen'];
const ACTIONS = [
  { label: 'Einplanen', icon: CalendarPlus },
  { label: 'Zuweisen', icon: UserPlus },
  { label: 'Parken', icon: CircleParking },
  { label: 'Versenden', icon: Mail },
  { label: 'Exportieren', icon: FileDown },
];

export function FoundationSelection({ atLimit = false }: { atLimit?: boolean }) {
  const tasks = atLimit ? Array.from({ length: 100 }, (_, i) => `Auftrag ${i + 1}`) : TASKS;
  const actions = atLimit ? [{ label: 'Wiederherstellen', icon: Undo2 }, ...ACTIONS] : ACTIONS;
  const [selected, setSelected] = useState(tasks);
  const [action, setAction] = useState('');
  return (
    <ListPage
      title="Aufträge auswählen"
      primary={{ kind: 'action', label: 'Auftrag anlegen', onClick: () => setAction('Auftrag anlegen') }}
    >
      <ListPageContent
        results={{
          kind: 'ready',
          content: (
            <>
              {tasks.map((task) => (
                <Label key={task} className="py-3">
                  <ListCheckbox
                    checked={selected.includes(task)}
                    onCheckedChange={(checked) =>
                      setSelected(checked ? [...selected, task] : selected.filter((item) => item !== task))
                    }
                  />
                  {task}
                </Label>
              ))}
              <BulkBar
                label="Ausgewählte Aufträge"
                onClear={() => setSelected([])}
                state={{
                  kind: 'ready',
                  count: selected.length,
                  actions: actions.map(({ label, icon }) => ({
                    label,
                    icon,
                    onClick: () => setAction(label),
                  })),
                }}
              />
              <DialogLayout
                open={action !== ''}
                onOpenChange={(open) => {
                  if (!open) setAction('');
                }}
                title={action}
                description="Diese Aufträge hast du ausgewählt."
                state={{
                  kind: 'ready',
                  content: selected.map((item) => <p key={item}>{item}</p>),
                  action: {
                    label: 'Übernehmen',
                    cancel: true,
                    onClick: () => {
                      setAction('');
                      setSelected([]);
                    },
                  },
                }}
              />
            </>
          ),
        }}
      />
    </ListPage>
  );
}

export function SelectionBlock() {
  return (
    <Group title="Mehrfachauswahl" note="Die Leiste zeigt die Aktionen für die ausgewählten Aufträge.">
      <Stage height={360}>
        <FoundationSelection />
      </Stage>
    </Group>
  );
}

export function DropBlock() {
  return (
    <Group
      title="Dateien ablegen und Zeilen auswählen"
      note="Dieselbe Farbe zeigt dir, wo du Dateien ablegen kannst und welche Zeilen du auswählst."
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <ListDropSurface over className="px-4 py-10 text-sm">
          Dateien hier ablegen
        </ListDropSurface>
        <ListSelectionSurface rectangle={{ left: 24, top: 24, width: 160, height: 72 }}>
          <p className="py-10 text-sm">Auswahlrechteck</p>
        </ListSelectionSurface>
      </div>
    </Group>
  );
}
