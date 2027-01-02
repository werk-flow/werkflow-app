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

/** Keep the editor mounted until the user explicitly discards the changes. */
export function DiscardQuestion({
  open,
  onOpenChange,
  onDiscard,
  onCloseAutoFocus,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDiscard: () => void;
  onCloseAutoFocus?: ((event: Event) => void) | undefined;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus} onOverlayClick={() => onOpenChange(false)}>
        <AlertDialogHeader>
          <AlertDialogTitle>Ungespeicherte Änderungen verwerfen?</AlertDialogTitle>
          <AlertDialogDescription>
            Du kannst deine Änderungen danach nicht wiederherstellen.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Zurück</AlertDialogCancel>
          {/* eslint-disable-next-line ui/confirm-action-stays-open -- discarding the draft only changes local state and cannot fail */}
          <AlertDialogAction onClick={onDiscard}>Verwerfen</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
