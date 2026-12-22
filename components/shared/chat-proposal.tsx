import { SquarePen } from 'lucide-react';
import type { ReactNode } from 'react';

import { SectionTitle } from '@/components/shared/section-title';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Marker } from '@/components/ui/marker';

/**
 * A change an assistant proposes in the chat, not real until the person confirms it: the calendar's dashed
 * proposal frame, „Vorschlag“ as its kicker beside what it still is not, its changes, the notes to read
 * before confirming, and two buttons: what confirming does, and „Ändern“, which hands back to the composer.
 */
export function ChatProposal({
  label,
  status,
  notes,
  action,
  onEdit,
  failure,
  children,
}: {
  /** The region's name: „Vorschlag: Anfrage anlegen“. */
  label: string;
  /** What the proposal still is not: „noch nicht angelegt“. */
  status: string;
  /** What to check before confirming, each a sentence; none hides the list. */
  notes: readonly string[];
  /**
   * Confirming, worded as what it does: „Anfrage anlegen“. `secondary` while another primary action is
   * on offer, such as sending a typed message, so the view keeps one filled button.
   */
  action: { label: string; icon: ReactNode; pending: boolean; secondary?: boolean; onClick: () => void };
  onEdit: () => void;
  failure?: ReactNode;
  /** One `ChatProposalChange` per change. */
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card
      role="region"
      aria-label={label}
      className="gap-0 border-dashed border-info-mid bg-background p-4 max-md:p-3.5"
    >
      <p className="mb-1.5 flex items-center gap-2 text-xs">
        <Marker name="proposal" secondary>
          Vorschlag
        </Marker>
        <span className="text-muted-foreground">{status}</span>
      </p>
      <div className="space-y-3">{children}</div>
      {notes.length > 0 && (
        <ul aria-label="Vor dem Bestätigen" className="mt-3.5 flex flex-col gap-1.5 border-t pt-3">
          {notes.map((note) => (
            <li key={note}>
              <Marker name="review" wrap>
                {note}
              </Marker>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3.5 flex gap-2 max-md:*:flex-1">
        <Button
          variant={action.secondary ? 'outline' : 'default'}
          pending={action.pending}
          onClick={action.onClick}
        >
          {action.icon}
          {action.label}
        </Button>
        <Button variant="outline" disabled={action.pending} onClick={onEdit}>
          <SquarePen aria-hidden="true" />
          Ändern
        </Button>
      </div>
      {failure}
    </Card>
  );
}

/** One change of a proposal: its glyph and title, then its values. */
export function ChatProposalChange({
  icon,
  title,
  children,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className="space-y-3">
      {/* The glyph at the mockup's icon size (`.prop-h`): 18 px on the desktop, 20 px on the phone. */}
      <SectionTitle
        icon={icon}
        className="gap-2 text-foreground break-words whitespace-pre-wrap [&>svg]:size-5 [&>svg]:shrink-0 md:[&>svg]:size-4.5"
      >
        {title}
      </SectionTitle>
      {children}
    </div>
  );
}
