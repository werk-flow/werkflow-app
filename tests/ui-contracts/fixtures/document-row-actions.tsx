import { Activity, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useBatchProgress } from '@/hooks/use-batch-progress';
import { useBusyIds } from '@/hooks/use-busy-id';
import { holdWrite } from '../held-write-boundary';
import { mountFixture } from '../mount-fixture';

function DocumentRow() {
  const busy = useBusyIds();
  const batch = useBatchProgress<string>();
  const id = 'document';
  return (
    <>
      <Button pending={busy.isBusy(id)} onClick={() => void busy.run(id, () => holdWrite('rename', id))}>
        Umbenennen
      </Button>
      <Button
        pending={batch.isRunning}
        onClick={() =>
          void batch.start([{ id, item: id }], async (item) => {
            await holdWrite('copy', item);
          })
        }
      >
        Kopieren
      </Button>
      {batch.doneCount === 1 && <p role="status">Kopiert</p>}
    </>
  );
}

function DocumentPage() {
  const [shown, setShown] = useState(true);
  return (
    <>
      <h1>Komponentenverträge</h1>
      <Button onClick={() => setShown(!shown)}>{shown ? 'Seite verlassen' : 'Zurück'}</Button>
      <Activity mode={shown ? 'visible' : 'hidden'}>
        <DocumentRow />
      </Activity>
    </>
  );
}

mountFixture(<DocumentPage />);
