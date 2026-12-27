'use client';

import { Check, Pencil, Plus, X } from 'lucide-react';
import { Section } from '@/components/shared/section';
import { Marker } from '@/components/ui/marker';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { FormDisclosure } from '@/components/ui/form-disclosure';
import { InlinePending } from '@/components/ui/inline-pending';
import { TextLink } from '@/components/ui/text-link';
import { isFollowUpOverdue } from '@/lib/customer-relationships/resolution';
import type { ClientFollowUp } from '@/lib/customer-relationships/types';
import { FOLLOW_UP_LIST_ID } from './use-follow-up-editor';
import { cn, formatBerlinDateTime } from '@/lib/utils';

interface FollowUpsSectionProps {
  openFollowUps: ClientFollowUp[];
  historicFollowUps: ClientFollowUp[];
  /** The follow-up a task link points at (`?followUp=`), highlighted in the list. */
  focusedFollowUpId: string | null;
  isBusy: (id: string) => boolean;
  onCreateFollowUp: () => void;
  onEditFollowUp: (followUp: ClientFollowUp) => void;
  onTransitionFollowUp: (followUp: ClientFollowUp, status: 'completed' | 'cancelled') => void;
}

/** The customer's follow-ups; the page's next step repeats the earliest open one. */
export function FollowUpsSection(props: FollowUpsSectionProps) {
  const { open, historic } = renderFollowUps(props);
  return (
    <Section
      title="Nachfassaktionen"
      {...(open.length > 0 && { count: open.length })}
      action={{
        label: 'Anlegen',
        name: 'Nachfassaktion anlegen',
        icon: Plus,
        onClick: props.onCreateFollowUp,
        pending: props.isBusy(FOLLOW_UP_LIST_ID),
      }}
      state={{
        kind: 'ready',
        content: (
          <div className="grid gap-3">
            {open.length === 0 ? (
              <EmptyState
                size="compact"
                title="Keine offenen Nachfassaktionen."
                reason="Bei diesem Kunden ist gerade nichts nachzufassen."
                done
              />
            ) : (
              <div className="divide-y border-y" data-testid="customer-follow-ups">
                {open}
              </div>
            )}
            {historic}
          </div>
        ),
      }}
    />
  );
}

/** The signs a follow-up carries wherever it stands: late, or without a person who can do it. */
export function FollowUpMarkers({ followUp }: { followUp: ClientFollowUp }) {
  return (
    <>
      {isFollowUpOverdue(followUp.dueAt, followUp.status) && <Marker name="overdue">Überfällig</Marker>}
      {!followUp.ownerIsActiveManager && <Marker family="waiting">Neu zuweisen</Marker>}
    </>
  );
}

/** „Anna Büro · fällig 10.12.2026, 16:00“ */
export function followUpDueText(followUp: ClientFollowUp): string {
  return `${followUp.ownerName} · fällig ${formatBerlinDateTime(followUp.dueAt)}`;
}

function renderFollowUps({
  openFollowUps,
  historicFollowUps,
  focusedFollowUpId,
  isBusy,
  onEditFollowUp,
  onTransitionFollowUp,
}: FollowUpsSectionProps) {
  return {
    open: openFollowUps.map((followUp) => (
      <OpenFollowUpRow
        key={followUp.id}
        followUp={followUp}
        focusedFollowUpId={focusedFollowUpId}
        isBusy={isBusy}
        onEditFollowUp={onEditFollowUp}
        onTransitionFollowUp={onTransitionFollowUp}
      />
    )),
    historic: historicFollowUps.length > 0 && <HistoricFollowUpList historicFollowUps={historicFollowUps} />,
  };
}

/** One open follow-up with its edit, complete and cancel actions. */
function OpenFollowUpRow({
  followUp,
  focusedFollowUpId,
  isBusy,
  onEditFollowUp,
  onTransitionFollowUp,
}: Pick<FollowUpsSectionProps, 'focusedFollowUpId' | 'isBusy' | 'onEditFollowUp' | 'onTransitionFollowUp'> & {
  followUp: ClientFollowUp;
}) {
  return (
    <article
      className={cn('flex items-start gap-2 py-2.5', focusedFollowUpId === followUp.id && 'bg-accent')}
      data-follow-up-id={followUp.id}
      data-overdue={isFollowUpOverdue(followUp.dueAt, followUp.status) ? 'true' : 'false'}
    >
      <div className="grid min-w-0 flex-1 gap-0.5 text-action wrap-anywhere text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
          <p className="text-sm font-semibold text-foreground">{followUp.title}</p>
          <InlinePending active={isBusy(followUp.id)} />
          <FollowUpMarkers followUp={followUp} />
        </div>
        <p>{followUpDueText(followUp)}</p>
        {followUp.note && <p>{followUp.note}</p>}
        {followUp.sourceLabel && (
          <p>
            {followUp.sourceHref ? (
              <TextLink href={followUp.sourceHref}>Quelle: {followUp.sourceLabel}</TextLink>
            ) : (
              `Quelle: ${followUp.sourceLabel}`
            )}
          </p>
        )}
      </div>
      <OpenFollowUpActions
        followUp={followUp}
        isBusy={isBusy}
        onEditFollowUp={onEditFollowUp}
        onTransitionFollowUp={onTransitionFollowUp}
      />
    </article>
  );
}

/** The edit, complete and cancel buttons of one open follow-up. */
function OpenFollowUpActions({
  followUp,
  isBusy,
  onEditFollowUp,
  onTransitionFollowUp,
}: Pick<FollowUpsSectionProps, 'isBusy' | 'onEditFollowUp' | 'onTransitionFollowUp'> & {
  followUp: ClientFollowUp;
}) {
  return (
    <div className="-my-1 flex shrink-0 text-muted-foreground">
      <Button
        variant="ghost"
        size="icon"
        label={`Nachfassaktion ${followUp.title} bearbeiten`}
        onClick={() => onEditFollowUp(followUp)}
      >
        <Pencil className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        label={`Nachfassaktion ${followUp.title} erledigen`}
        disabled={isBusy(followUp.id)}
        onClick={() => onTransitionFollowUp(followUp, 'completed')}
      >
        <Check className="size-3.5" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        label={`Nachfassaktion ${followUp.title} abbrechen`}
        disabled={isBusy(followUp.id)}
        onClick={() => onTransitionFollowUp(followUp, 'cancelled')}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  );
}

/** The completed and cancelled follow-ups behind a disclosure. */
function HistoricFollowUpList({ historicFollowUps }: { historicFollowUps: ClientFollowUp[] }) {
  return (
    <FormDisclosure label={`Abgeschlossene und abgebrochene Nachfassaktionen (${historicFollowUps.length})`}>
      <div className="divide-y border-y text-action text-muted-foreground">
        {historicFollowUps.map((followUp) => (
          <div key={followUp.id} className="grid gap-0.5 py-2">
            <p className="font-medium text-foreground">{followUp.title}</p>
            <p>
              {followUp.status === 'completed' ? 'Erledigt' : 'Abgebrochen'} ·{' '}
              {formatBerlinDateTime(followUp.completedAt ?? followUp.cancelledAt ?? followUp.updatedAt)}
            </p>
            {followUp.resolutionNote && <p>{followUp.resolutionNote}</p>}
          </div>
        ))}
      </div>
    </FormDisclosure>
  );
}
