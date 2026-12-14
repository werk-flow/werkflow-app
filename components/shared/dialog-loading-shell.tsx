'use client';

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';

/** An open download has a dismissible shell from its first render. */
export function DialogLoadingShell({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Formular wird geladen</DialogTitle>
          <DialogDescription>Du kannst das Fenster schließen und es erneut öffnen.</DialogDescription>
        </DialogHeader>
        <DialogBody aria-busy="true">
          <Skeleton className="h-5 w-1/2" />
          <Skeleton className="mt-4 h-10 w-full" />
          <Skeleton className="mt-4 h-10 w-full" />
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
