import { KeyRound, MapPin, Phone } from 'lucide-react';
import type { ReactElement, ReactNode } from 'react';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { FIELD_RECORD } from './detail-columns';

// These slots render on the server. Keep the two lines together even when
// the access action needs a line of its own.
export function fieldVisitPlace({
  address,
  copy,
  access,
}: {
  address: ReactNode;
  copy: ReactNode;
  access: { description: ReactNode; action: ReactNode } | null;
}) {
  return (
    <div className="text-sm leading-normal md:text-action">
      <div className="flex items-center gap-2">
        <div className={cn('flex min-w-0 flex-1 items-center gap-2', access && 'self-end')}>
          <MapPin aria-hidden className="size-3.75 shrink-0 text-muted-foreground" />
          <div className="min-w-0 wrap-anywhere">{address}</div>
        </div>
        {copy}
      </div>
      {access && (
        <div className="flex flex-wrap gap-x-2">
          <div className="flex min-w-0 grow basis-48 items-center gap-2 self-start pt-0.5 md:mt-1">
            <KeyRound aria-hidden className="size-3.75 shrink-0 text-muted-foreground" />
            <div className="min-w-0 whitespace-pre-wrap wrap-anywhere">{access.description}</div>
          </div>
          {access.action && (
            <div className="ml-auto flex min-h-11 items-center md:min-h-9">{access.action}</div>
          )}
        </div>
      )}
    </div>
  );
}

export function fieldVisitQuickLink(link: ReactElement) {
  return (
    <Button asChild variant="outline" className="min-w-0 flex-1">
      {link}
    </Button>
  );
}

type VisitFact = { label: string } & (
  | {
      kind: 'contact';
      name: string;
      details: ReactNode;
      phone: { href: string; number: string; accessibleName: string } | null;
    }
  | { kind: 'reference'; link: ReactElement }
);

// At the widest breakpoint material occupies the grid row between these
// facts. On phones the reference already lives in its own tab.
export function fieldVisitFact(fact: VisitFact) {
  return (
    <div className={cn(fact.kind === 'reference' && 'order-last hidden md:block', FIELD_RECORD.factRow)}>
      <div
        data-testid={fact.kind === 'contact' ? 'field-work-pack-contact' : undefined}
        className="border-t pt-4 min-[72rem]:pt-5"
      >
        <p className="text-xs font-medium text-muted-foreground">{fact.label}</p>
        {fact.kind === 'reference' ? (
          <Button variant="link" size="choice" className="px-3" flushStart asChild>
            {fact.link}
          </Button>
        ) : (
          <>
            <p className="mt-1 text-base font-semibold">{fact.name}</p>
            {fact.details}
            {fact.phone && (
              <Button
                variant="link"
                size="sm"
                flushStart
                asChild
                className="mt-1 h-auto max-w-full gap-2 py-1.25 text-left whitespace-normal wrap-anywhere md:h-auto"
              >
                <a href={fact.phone.href} aria-label={fact.phone.accessibleName}>
                  <Phone aria-hidden className="size-3.75 text-muted-foreground" />
                  {fact.phone.number}
                </a>
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function fieldVisitPlanning({ schedule, details }: { schedule: ReactNode; details: ReactNode }) {
  return (
    <div className="space-y-2 text-sm">
      <p className="flex flex-wrap gap-2">{schedule}</p>
      {details}
    </div>
  );
}
