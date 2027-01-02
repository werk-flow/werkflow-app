import { expect, test } from 'bun:test';
import { useState } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useOptimisticList } from '@/hooks/use-optimistic-list';

// realtime-and-caching.md, "Feedback and stability": a failed optimistic change
// flips back and says why. `revert` takes the sentence and the surface it shows
// on, so the type allows no silent revert; this test proves the hook puts the
// row back and hands the sentence to that surface.

type Row = { id: string; name: string };

const SERVER_ROWS: readonly Row[] = [{ id: 'row-1', name: 'Wartung Heizung' }];

/** Applies an optimistic rename, then reverts it as a refused save would, one step per render. */
function RevertedRename({ shown, refused }: { shown: string[]; refused: boolean }) {
  const list = useOptimisticList({
    items: SERVER_ROWS,
    getId: (row) => row.id,
    placement: { strategy: 'no-inserts' },
  });
  const [step, setStep] = useState<'rename' | 'revert' | 'done'>('rename');
  if (step === 'rename') {
    list.update('row-1', { id: 'row-1', name: 'Wartung Lüftung' });
    setStep('revert');
  } else if (step === 'revert' && refused) {
    list.revert('row-1', 'Der Auftrag konnte nicht umbenannt werden.', (message) => shown.push(message));
    setStep('done');
  }
  return (
    <ul>
      {list.items.map(({ item, isOptimistic }) => (
        <li key={item.id} data-unconfirmed={isOptimistic || undefined}>
          {item.name}
        </li>
      ))}
    </ul>
  );
}

/** Inserts two drafts and reverts both in one call. */
function RevertedInserts({ shown }: { shown: string[] }) {
  const list = useOptimisticList({
    items: SERVER_ROWS,
    getId: (row) => row.id,
    placement: { strategy: 'creation-order', newest: 'last' },
  });
  const [step, setStep] = useState<'insert' | 'revert' | 'done'>('insert');
  if (step === 'insert') {
    list.insert('draft-1', { id: 'draft-1', name: 'Entwurf eins' });
    list.insert('draft-2', { id: 'draft-2', name: 'Entwurf zwei' });
    setStep('revert');
  } else if (step === 'revert') {
    list.revert(['draft-1', 'draft-2'], 'Keine Position wurde angelegt.', (message) => shown.push(message));
    setStep('done');
  }
  return (
    <ul>
      {list.items.map(({ item }) => (
        <li key={item.id}>{item.name}</li>
      ))}
    </ul>
  );
}

test('a revert puts the changed row back and shows its sentence once', () => {
  const shown: string[] = [];
  // Without a refusal the rename stays, marked until the server list carries it.
  expect(renderToStaticMarkup(<RevertedRename shown={shown} refused={false} />)).toBe(
    '<ul><li data-unconfirmed="true">Wartung Lüftung</li></ul>',
  );
  const markup = renderToStaticMarkup(<RevertedRename shown={shown} refused />);
  expect(markup).toBe('<ul><li>Wartung Heizung</li></ul>');
  expect(shown).toEqual(['Der Auftrag konnte nicht umbenannt werden.']);
});

test('a revert of several drafts removes them all and shows one sentence', () => {
  const shown: string[] = [];
  const markup = renderToStaticMarkup(<RevertedInserts shown={shown} />);
  expect(markup).toBe('<ul><li>Wartung Heizung</li></ul>');
  expect(shown).toEqual(['Keine Position wurde angelegt.']);
});

function EditedInsert() {
  const list = useOptimisticList({
    items: SERVER_ROWS,
    getId: (row) => row.id,
    placement: { strategy: 'creation-order', newest: 'last' },
  });
  const [step, setStep] = useState<'insert' | 'commit' | 'edit' | 'done'>('insert');
  const id = 'row-2';
  if (step === 'insert') {
    list.insert(id, { id, name: 'Draft' });
    setStep('commit');
  } else if (step === 'commit') {
    list.commit(id, { id, name: 'Saved' });
    setStep('edit');
  } else if (step === 'edit') {
    list.update(id, { id, name: 'Edited' });
    setStep('done');
  }
  return <span>{list.items.find(({ item }) => item.id === id)?.item.name}</span>;
}

test('a committed insert with the same id accepts an edit before the list refreshes', () => {
  expect(renderToStaticMarkup(<EditedInsert />)).toBe('<span>Edited</span>');
});
