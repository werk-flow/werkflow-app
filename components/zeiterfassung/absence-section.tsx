import { Plus, Thermometer } from 'lucide-react';
import type { ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { InlinePending } from '@/components/ui/inline-pending';
import { Skeleton } from '@/components/ui/skeleton';

// The frame the person's vacation and sickness share, in the page and in its loading view. No `Section`:
// its empty, failed and action parts would load with the task list, which prefetches this page.

/** One absence under its heading. The heading carries the spinner of an entry that has no row yet. */
export function AbsenceSection({
  title,
  pending = false,
  loading = false,
  withRequestPreview = false,
  children,
}: {
  title: string;
  pending?: boolean;
  /** The page still loads, so the heading is a placeholder too. */
  loading?: boolean;
  /** Leave room for the first vacation request and its actions, including when the balance wraps. */
  withRequestPreview?: boolean;
  children: ReactNode;
}) {
  const heading = (
    <SectionTitle as="h2" className="text-foreground">
      {loading ? <span className="invisible">{title}</span> : title}
      <InlinePending active={pending} />
    </SectionTitle>
  );
  return (
    <section aria-label={title}>
      <div className="mb-2.5 flex">{loading ? <Skeleton>{heading}</Skeleton> : heading}</div>
      {withRequestPreview ? (
        <div className="min-h-79 @max-xs/detail:min-h-95 md:pointer-coarse:min-h-80">{children}</div>
      ) : (
        children
      )}
    </section>
  );
}

/** The quiet region with what the absence is about and the step that starts a new one. */
export function AbsencePanel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-start gap-4 rounded-lg bg-panel p-4">
      {icon}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

const NEW_ABSENCE = {
  vacation: { icon: Plus, label: 'Urlaub beantragen' },
  sickness: { icon: Thermometer, label: 'Krank melden' },
} as const;

type AbsenceKind = keyof typeof NEW_ABSENCE;

/** The step that starts a new absence. A person without a personnel record has none to add it to. */
export function NewAbsenceButton({
  kind,
  onClick,
  onIntent,
  disabled,
}: {
  kind: AbsenceKind;
  onClick: () => void;
  /** The person is about to press it, so its dialog can load. */
  onIntent: () => void;
  disabled: boolean;
}) {
  const { icon: Icon, label } = NEW_ABSENCE[kind];
  return (
    <Button
      variant="outline"
      size="sm"
      className="mt-3"
      onClick={onClick}
      onPointerEnter={onIntent}
      onFocus={onIntent}
      disabled={disabled}
    >
      <Icon />
      {label}
    </Button>
  );
}

/** The panel while its read runs, shared by the route and the section itself. */
export function AbsencePanelSkeleton({ kind }: { kind: AbsenceKind }) {
  const { icon: Icon, label } = NEW_ABSENCE[kind];
  const panel = (
    <AbsencePanel icon={<Skeleton className="size-8 shrink-0 rounded-full" />}>
      <Skeleton className="h-5 w-40" />
      {kind === 'vacation' ? (
        <>
          <Skeleton className="mt-2 h-4 w-48 @max-xs/detail:h-8" />
          <Skeleton className="mt-2 h-2 w-full rounded-full" />
          <div className="mt-2 flex flex-wrap justify-between gap-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-4 w-28" />
          </div>
        </>
      ) : (
        <Skeleton className="mt-2 h-11 w-full" />
      )}
      <ButtonSkeleton variant="outline" size="sm" className="mt-3">
        <Icon />
        {label}
      </ButtonSkeleton>
    </AbsencePanel>
  );
  if (kind === 'sickness') return panel;
  return (
    <>
      {panel}
      <Skeleton className="mt-4 h-5 w-40" />
      <Skeleton className="mt-2 h-5 w-full" />
      <Skeleton className="mt-1 h-4 w-28" />
    </>
  );
}
