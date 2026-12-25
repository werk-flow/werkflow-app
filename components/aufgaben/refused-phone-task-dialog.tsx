'use client';

import Link from 'next/link';

import { DialogLayout } from '@/components/shared/dialog-layout';
import { Button } from '@/components/ui/button';
import { refusedPhoneOrigin } from './refused-phone-task-text';
import type { RefusedPhoneTask } from './use-refused-phone-settlement';

/** One open entry: why the work is missing, where to check and add it, and the step that takes the entry off the list. */
export function RefusedPhoneTaskDialog({
  open,
  onOpenChange,
  task,
  onSettle,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  task: RefusedPhoneTask;
  onSettle: () => void;
}) {
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      title={`${task.workName} von ${task.personName}`}
      description={refusedPhoneOrigin(task)}
      state={{
        kind: 'ready',
        content: (
          <div className="space-y-4 text-sm">
            <p>{task.reason}</p>
            {task.links.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {task.links.map((link) => (
                  <Button key={link.href} asChild variant="outline">
                    <Link href={link.href}>{link.label}</Link>
                  </Button>
                ))}
              </div>
            )}
            <p className="text-muted-foreground">
              WerkFlow kennt den Inhalt der Eingabe nicht. Frag bei der Person nach und ergänze, was fehlt,
              bevor du den Eintrag als erledigt markierst. Auf dem Handy löscht die Person die Eingabe selbst.
            </p>
          </div>
        ),
        action: { label: 'Als erledigt markieren', onClick: onSettle },
      }}
    />
  );
}
