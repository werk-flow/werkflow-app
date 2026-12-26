import { Pencil } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { InlinePending } from '@/components/ui/inline-pending';

// The lines of the customer's facts column: a contact, a site, and what hangs on them.

/** The name of a contact or a site, with its one-press edit at the end of the line. */
export function FactName({
  name,
  pending,
  editLabel,
  onEdit,
  children,
}: {
  name: string;
  pending: boolean;
  editLabel: string;
  onEdit: () => void;
  /** A sign beside the name. */
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-1.5">
      <p className="min-w-0 text-base font-semibold wrap-anywhere">{name}</p>
      <InlinePending active={pending} />
      {children}
      <Button
        variant="ghost"
        size="icon"
        label={editLabel}
        className="-my-2.5 ml-auto md:-my-1.5 text-muted-foreground"
        disabled={pending}
        onClick={onEdit}
      >
        <Pencil className="size-3.5" />
      </Button>
    </div>
  );
}

/** Short facts in one quiet line, such as „Hauptkontakt · Hausmeister“. Absent facts leave no gap. */
export function FactWords({ words }: { words: readonly (string | null | undefined | false)[] }) {
  const known = words.filter(Boolean);
  // Hidden while empty: these facts are optional, and their editor offers them.
  if (known.length === 0) return null;
  return <p className="text-action text-muted-foreground wrap-anywhere">{known.join(' · ')}</p>;
}

/** The archived rows of a group behind a closed line, each with its restore. */
export function ArchivedFacts({
  count,
  pending,
  children,
}: {
  count: number;
  /** One of the rows is still being saved: the closed line says so for it. */
  pending: boolean;
  children: ReactNode;
}) {
  // Hidden while empty: an archive nobody filled is not missed.
  if (count === 0) return null;
  return (
    <div className="relative mt-3">
      <FormDisclosure label={`Archiviert (${count})`}>
        <ul className="grid gap-1 text-action text-muted-foreground">{children}</ul>
      </FormDisclosure>
      <InlinePending active={pending} className="absolute top-0.5 right-2.5" />
    </div>
  );
}
