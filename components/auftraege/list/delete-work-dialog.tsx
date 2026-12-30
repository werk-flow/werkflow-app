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

export function DeleteWorkDialog({
  kind,
  name,
  open,
  stale,
  isDeleting,
  error,
  onOpenChange,
  onDelete,
}: {
  kind: 'job' | 'project';
  name: string;
  open: boolean;
  stale: boolean;
  isDeleting: boolean;
  error: string | null;
  onOpenChange: (open: boolean) => void;
  onDelete: () => void;
}) {
  const title = kind === 'job' ? 'Auftrag löschen?' : 'Projekt löschen?';
  const subject = <span className="font-medium">{name}</span>;
  return (
    <AlertDialog open={open} pending={isDeleting} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {kind === 'job' ? (
              <>Bist du sicher, dass du den Auftrag {subject} löschen möchtest?</>
            ) : (
              <>
                Bist du sicher, dass du das Projekt {subject} löschen möchtest? Die zugehörigen Aufträge
                bleiben erhalten, werden aber vom Projekt getrennt.
              </>
            )}{' '}
            Diese Aktion kann nicht rückgängig gemacht werden.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter error={error}>
          <AlertDialogCancel disabled={isDeleting}>Abbrechen</AlertDialogCancel>
          <AlertDialogAction
            disabled={stale}
            onClick={(event) => {
              event.preventDefault();
              onDelete();
            }}
            pending={isDeleting}
            variant="destructive"
          >
            {isDeleting ? 'Wird gelöscht…' : 'Löschen'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
