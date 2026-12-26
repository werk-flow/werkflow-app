'use client';

import { Phone } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

import { phoneHref } from '@/components/on-call/on-call-labels';
import { StandaloneScreen, StandaloneTitle } from '@/components/shared/standalone-screen';
import { Button } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TextLink } from '@/components/ui/text-link';
import type { CustomerBusiness } from '@/lib/photo-cases/customer-client';
import { cn } from '@/lib/utils';
import { useLinkToken } from './use-link-token';

/** Opens the phone with the number, under words that name who answers. */
function CallButton({ phone, children }: { phone: string; children: ReactNode }) {
  return (
    <Button variant="outline" asChild>
      <a href={phoneHref(phone)}>
        <Phone aria-hidden="true" />
        {children}
      </a>
    </Button>
  );
}

/** Stands first and needs no answer of the server, so it shows before anything else loads. */
export function GasWarning() {
  return (
    <div
      role="note"
      className="space-y-3 rounded-lg bg-destructive-soft p-4 text-sm text-destructive-soft-foreground"
    >
      <p className="text-base font-semibold">Riecht es nach Gas?</p>
      <p>
        Verlassen Sie sofort das Haus. Betätigen Sie keine Schalter und telefonieren Sie erst draußen. Rufen
        Sie dann den Gas-Notdienst Ihres Netzbetreibers oder die {'112\u00a0an'}.
      </p>
      <CallButton phone="112">112 anrufen</CallButton>
    </div>
  );
}

/** The buttons that end a step: below each other on a phone, in one row from the tablet on. */
export function StepActions({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 md:flex-row md:flex-wrap">{children}</div>;
}

/** Three lines of small text that still load, each as high as the line it stands for. */
export function ThreeLinesSkeleton({ shorterFromTablet = false }: { shorterFromTablet?: boolean }) {
  return (
    <div>
      {['w-full', 'w-11/12', 'w-3/5'].map((width, line) => (
        <div
          key={width}
          className={cn('flex h-5 items-center', shorterFromTablet && line === 0 && 'md:hidden')}
        >
          <Skeleton className={cn('h-4', width)} />
        </div>
      ))}
    </div>
  );
}

/** The frame of every step: its title, its content, and below it whom to call when it cannot wait. */
export function GuestFrame({
  title,
  above,
  business,
  loading = false,
  moved = false,
  children,
}: {
  title: string;
  above?: ReactNode;
  /** The business still loads: the foot keeps the place of its words and its number. */
  loading?: boolean;
  /** A press led here: the view starts at the top and the focus in the new step. */
  moved?: boolean;
  /** Unknown until the link opened; without a phone number the office is reached as before. */
  business?: CustomerBusiness | undefined;
  children: ReactNode;
}) {
  const token = useLinkToken();
  const step = useRef<HTMLDivElement>(null);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    // Coming back from „Datenschutz“ runs this again for the step that was already shown: it stays where it was.
    if (!moved || shown.current === title) return;
    shown.current = title;
    window.scrollTo(0, 0);
    step.current?.focus({ preventScroll: true });
  }, [moved, title]);
  return (
    <StandaloneScreen guest>
      <div className="flex w-full max-w-md flex-1 flex-col gap-6 wrap-anywhere">
        {above}
        <div key={title} ref={step} tabIndex={-1} className="flex flex-col gap-6 outline-none">
          <StandaloneTitle>{title}</StandaloneTitle>
          {children}
        </div>
        <footer className="mt-auto space-y-3 border-t pt-4 text-sm text-muted-foreground">
          {loading && (
            <>
              <ThreeLinesSkeleton shorterFromTablet />
              <ButtonSkeleton variant="outline">
                <Phone />
                0000 0000000
              </ButtonSkeleton>
            </>
          )}
          {business && (
            <>
              <p>
                Diese Seite wird nicht rund um die Uhr gelesen. Wenn es dringend ist, rufen Sie{' '}
                <span className="font-semibold text-foreground">{business.name}</span> bitte an.
              </p>
              {business.phone && <CallButton phone={business.phone}>{business.phone}</CallButton>}
            </>
          )}
          <p>
            {/* The link's secret goes along after the `#`, so no server receives it there either. A failed page change
                writes this address to the browser's own console: before anything collects that, the link has to change. */}
            <TextLink href={token ? `/fotos/datenschutz#${token}` : '/fotos/datenschutz'}>
              Datenschutz
            </TextLink>
          </p>
        </footer>
      </div>
    </StandaloneScreen>
  );
}
