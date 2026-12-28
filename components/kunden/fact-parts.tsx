import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { ArchiveRestore, Pencil } from 'lucide-react';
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

/** Active contacts and sites share a list and a compact group of lines per entry. */
export function FactList({ children }: { children: ReactNode }) {
  return <ul className="grid gap-4">{children}</ul>;
}
export function FactItem({ children, divided }: { children: ReactNode; divided?: boolean }) {
  return <li className={divided ? 'grid justify-items-start gap-1 py-2' : 'grid gap-1'}>{children}</li>;
}

export function ArchivedFact({
  children,
  pending,
  label,
  restore,
}: {
  children: ReactNode;
  pending: boolean;
  label: string;
  restore: () => void;
}) {
  return (
    <li className="flex items-center gap-1.5">
      <span className="min-w-0 wrap-anywhere">{children}</span>
      <InlinePending active={pending} />
      <Button
        variant="ghost"
        size="icon"
        label={label}
        className="ml-auto text-muted-foreground"
        disabled={pending}
        onClick={restore}
      >
        <ArchiveRestore className="size-3.5" />
      </Button>
    </li>
  );
}

/** The check stays with the number it is checking, in a fact or a metadata field. */
export function CheckedContact({
  children,
  checking,
  inline,
}: {
  children: ReactNode;
  checking: boolean;
  inline?: boolean;
}) {
  return (
    <span className={inline ? 'inline-flex flex-wrap items-center gap-1.5' : 'flex items-center gap-1.5'}>
      {children}
      <InlinePending active={checking} label="Kontaktvorgaben werden geprüft" />
    </span>
  );
}

export function FactGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <p className="text-sm font-semibold">{title}</p>
      <ul className="grid gap-2">{children}</ul>
    </div>
  );
}

export function SiteReference({ name, children }: { name?: ReactNode; children: ReactNode }) {
  return name ? (
    <li className="grid gap-0.5">
      <p className="flex flex-wrap gap-x-2">{name}</p>
      <p className="flex flex-wrap gap-x-2 text-muted-foreground">{children}</p>
    </li>
  ) : (
    <li className="flex flex-wrap gap-x-2 text-muted-foreground">{children}</li>
  );
}

/** A name, a role and the lines under it: one contact or one site. */
export const FACT_LINES = (
  <div className="grid gap-2">
    <Skeleton className="h-5 w-2/3" />
    <Skeleton className="h-4 w-1/2" />
    <Skeleton className="h-4 w-3/4" />
    <Skeleton className="h-4 w-3/4" />
  </div>
);

export const SITE = (
  <div className="grid gap-2">
    {FACT_LINES}
    <ButtonSkeleton size="sm" variant="ghost">
      <svg />
      Rollen verwalten
    </ButtonSkeleton>
  </div>
);
