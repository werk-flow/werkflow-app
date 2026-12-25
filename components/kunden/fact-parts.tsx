import { Pencil, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { InlinePending } from '@/components/ui/inline-pending';

// The lines of the customer's facts column: a contact, a site, and what hangs on them.

/** One fact behind its sign. The words wrap beside the sign, never under it. */
export function FactLine({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1 wrap-anywhere">{children}</div>
    </div>
  );
}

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
export function ArchivedFacts({ count, children }: { count: number; children: ReactNode }) {
  // Hidden while empty: an archive nobody filled is not missed.
  if (count === 0) return null;
  return (
    <FormDisclosure className="mt-3" label={`Archiviert (${count})`}>
      <ul className="grid gap-1 text-action text-muted-foreground">{children}</ul>
    </FormDisclosure>
  );
}
