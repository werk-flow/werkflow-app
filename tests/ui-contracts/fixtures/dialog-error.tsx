import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from '@/components/ui/dialog';
import { ErrorText } from '@/components/ui/error-text';
import { ContractPage } from '../contract-page';
import { mountFixture } from '../mount-fixture';

function Refusal() {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const fields = (
    <>
      {Array.from({ length: 60 }, (_, i) => (
        <p key={i}>Position {i + 1}</p>
      ))}
      <ErrorText>{error}</ErrorText>
    </>
  );
  return (
    <>
      <Button onClick={() => setError('Nicht gespeichert.')}>Auf der Seite ablehnen</Button>
      <Button
        onClick={() => {
          setError('');
          setOpen(true);
        }}
      >
        Dialog öffnen
      </Button>
      {fields}
      <Dialog open={open} onOpenChange={setOpen} pending={pending}>
        <DialogContent>
          <DialogTitle>Bestellung</DialogTitle>
          <DialogDescription>Prüfe die Positionen.</DialogDescription>
          <DialogBody>{fields}</DialogBody>
          <DialogFooter>
            <Button
              onClick={() => {
                setError(pending ? 'Nicht gespeichert.' : '');
                setPending(!pending);
              }}
            >
              {pending ? 'Ablehnen' : 'Speichern'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

mountFixture(
  <ContractPage>
    <Refusal />
  </ContractPage>,
);
