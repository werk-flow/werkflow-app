import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Field } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';

declare global {
  interface Window {
    /** Refuses the save that is running. */
    uiContractRefuseSave?: () => void;
  }
}

const REFUSED = 'Die Änderung konnte nicht gespeichert werden.';

/** When the dialog's own handler focuses the refused field: never, in its effect, or a frame later. */
type FieldFocus = 'none' | 'effect' | 'frame';

function useRefusedSave() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const save = async () => {
    setPending(true);
    setError(undefined);
    await new Promise<void>((resolve) => {
      window.uiContractRefuseSave = resolve;
    });
    setPending(false);
    setError(REFUSED);
  };
  return { pending, error, save: () => void save() };
}

function RefusedDialog({ fieldFocus, onClose }: { fieldFocus: FieldFocus; onClose: () => void }) {
  const { pending, error, save } = useRefusedSave();
  useEffect(() => {
    if (!error || fieldFocus === 'none') return;
    const focusField = () => focusFirstInvalidField({ 'refused-name': error });
    if (fieldFocus === 'effect') focusField();
    else requestAnimationFrame(focusField);
  }, [error, fieldFocus]);
  return (
    <Dialog open onOpenChange={onClose} pending={pending}>
      <DialogContent>
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <DialogHeader>
            <DialogTitle>Gerät ändern</DialogTitle>
            <DialogDescription>Ändere die Angaben.</DialogDescription>
          </DialogHeader>
          <Field htmlFor="refused-name" label="Bezeichnung" error={error}>
            <Input disabled={pending} />
          </Field>
          <Field htmlFor="refused-note" label="Notiz">
            <Textarea />
          </Field>
          <DialogFooter>
            <Button type="submit" pending={pending}>
              Speichern
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RefusedConfirmation({ onClose }: { onClose: () => void }) {
  const { pending, error, save } = useRefusedSave();
  return (
    <AlertDialog open onOpenChange={onClose} pending={pending}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Gerät löschen?</AlertDialogTitle>
          <AlertDialogDescription>Das Gerät wird gelöscht.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter error={error}>
          <AlertDialogCancel>Abbrechen</AlertDialogCancel>
          <AlertDialogAction
            pending={pending}
            onClick={(event) => {
              event.preventDefault();
              save();
            }}
          >
            Löschen
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const LAYERS = {
  'Dialog öffnen': 'none',
  'Dialog mit Feldfehler öffnen': 'effect',
  'Dialog mit spätem Feldfehler öffnen': 'frame',
} as const satisfies Record<string, FieldFocus>;

/** A dialog and a confirmation whose save the server refuses, for where the focus stands afterwards. */
export function RefusedSaveFixture(): React.JSX.Element {
  const [open, setOpen] = useState<FieldFocus | 'confirmation' | null>(null);
  const close = () => setOpen(null);
  return (
    <section aria-label="Abgelehntes Speichern">
      {Object.entries(LAYERS).map(([label, fieldFocus]) => (
        <Button key={label} variant="outline" onClick={() => setOpen(fieldFocus)}>
          {label}
        </Button>
      ))}
      <Button variant="outline" onClick={() => setOpen('confirmation')}>
        Bestätigung öffnen
      </Button>
      {open === 'confirmation' && <RefusedConfirmation onClose={close} />}
      {open !== null && open !== 'confirmation' && <RefusedDialog fieldFocus={open} onClose={close} />}
    </section>
  );
}
