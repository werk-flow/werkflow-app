import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet';
import { mountFixture } from '../mount-fixture';

// The owner's request as product dialogs run it: pending until the answer,
// then close on success or keep the dialog open with the error on failure.
// The "Antwort" buttons stand in for the server answer.
function usePendingDialogRequest(onSuccess: () => void) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<((succeeded: boolean) => void) | null>(null);
  const start = async (): Promise<void> => {
    setError(null);
    setPending(true);
    const succeeded = await new Promise<boolean>((resolve) => setAnswer(() => resolve));
    setAnswer(null);
    setPending(false);
    if (succeeded) onSuccess();
    else setError('Speichern fehlgeschlagen.');
  };
  const answerControls = answer ? (
    <>
      <Button onClick={() => answer(true)}>Antwort: Erfolg</Button>
      <Button onClick={() => answer(false)}>Antwort: Fehler</Button>
    </>
  ) : null;
  return { pending, error, start, answerControls };
}

// A save whose request disables its button and answers with a warning that
// opens a second, conditionally rendered dialog (the qualification and
// planning warnings): Escape on the warning returns focus to the save button.
function WarningAfterSaveFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [warning, setWarning] = useState(false);
  const save = (): void => {
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      setWarning(true);
    }, 300);
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Zuweisung öffnen</Button>
      <Dialog open={open} onOpenChange={setOpen} pending={saving}>
        <DialogContent>
          <DialogTitle>Zuweisung</DialogTitle>
          <DialogDescription>Speichern antwortet mit einem Hinweis.</DialogDescription>
          <Field label="Notiz">
            <Input />
          </Field>
          <Button pending={saving} disabled={saving} onClick={save}>
            Speichern
          </Button>
        </DialogContent>
      </Dialog>
      {warning ? (
        <Dialog open onOpenChange={(next) => !next && setWarning(false)}>
          <DialogContent>
            <DialogTitle>Zuweisung prüfen</DialogTitle>
            <DialogDescription>Die Auswahl deckt nicht alle Hinweise ab.</DialogDescription>
            <Field label="Kurze Begründung">
              <Input />
            </Field>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}

// A dialog whose request runs refuses the user's dismissal until it settles;
// `pending` on the registry roots owns this for every caller. The owner's own
// close after the answer always works.
function PendingDialogFixture(): React.JSX.Element {
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saved, setSaved] = useState(0);
  const form = usePendingDialogRequest(() => {
    setDialogOpen(false);
    setSaved((count) => count + 1);
  });
  const confirmation = usePendingDialogRequest(() => {
    setConfirmOpen(false);
    setSaved((count) => count + 1);
  });
  return (
    <section aria-label="Laufende Anfrage">
      <Button onClick={() => setDialogOpen(true)}>Formular öffnen</Button>
      <Button onClick={() => setConfirmOpen(true)}>Bestätigung öffnen</Button>
      <Button onClick={() => setSheetOpen(true)}>Filter öffnen</Button>
      <output aria-label="Gespeicherte Anfragen">{saved}</output>
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} pending={form.pending}>
        <DialogContent>
          <DialogTitle>Formular mit Anfrage</DialogTitle>
          <DialogDescription>Die Anfrage läuft, bis der Server antwortet.</DialogDescription>
          {form.error ? <p role="alert">{form.error}</p> : null}
          {form.answerControls}
          <Button disabled={form.pending} onClick={() => setDialogOpen(false)}>
            Abbrechen
          </Button>
          <Button onClick={() => void form.start()}>Speichern</Button>
        </DialogContent>
      </Dialog>
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen} pending={confirmation.pending}>
        <AlertDialogContent>
          <AlertDialogTitle>Bestätigung mit Anfrage</AlertDialogTitle>
          <AlertDialogDescription>Die Anfrage läuft, bis der Server antwortet.</AlertDialogDescription>
          {confirmation.error ? <p role="alert">{confirmation.error}</p> : null}
          {confirmation.answerControls}
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction
              onClick={(event) => {
                event.preventDefault();
                void confirmation.start();
              }}
            >
              Löschen
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <WarningAfterSaveFixture />
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent>
          <SheetTitle>Filter</SheetTitle>
          <SheetDescription>Ein Bereich ohne Auslöser des Primitivs.</SheetDescription>
          <Field label="Suchbegriff">
            <Input />
          </Field>
        </SheetContent>
      </Sheet>
    </section>
  );
}

mountFixture(
  <main>
    <h1>Komponentenverträge</h1>
    <PendingDialogFixture />
  </main>,
);
