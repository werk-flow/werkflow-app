'use client';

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

/** Asks before another field's editor replaces one with unsaved changes. */
export function DiscardQuestion({
  open,
  onOpenChange,
  onDiscard,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
  onCloseAutoFocus: ((event: Event) => void) | undefined;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle>Ungespeicherte Änderungen verwerfen?</AlertDialogTitle>
          <AlertDialogDescription>
            Deine aktuellen Änderungen wurden noch nicht gespeichert. Wenn du ein anderes Feld bearbeitest,
            gehen diese Änderungen verloren.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Zurück</AlertDialogCancel>
          {/* eslint-disable-next-line ui/confirm-action-stays-open -- discarding the draft only changes local state and cannot fail */}
          <AlertDialogAction onClick={onDiscard}>Verwerfen und wechseln</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
