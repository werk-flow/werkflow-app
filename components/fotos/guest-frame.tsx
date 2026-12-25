'use client';

import { Phone } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';

import { StandaloneScreen, StandaloneTitle } from '@/components/shared/standalone-screen';
import { Button } from '@/components/ui/button';
import { TextLink } from '@/components/ui/text-link';
import type { CustomerBusiness } from '@/lib/photo-cases/customer-client';

/** Opens the phone with the number, under words that name who answers. */
function CallButton({ phone, children }: { phone: string; children: ReactNode }) {
  return (
    <Button variant="outline" asChild>
      <a href={`tel:${phone.replace(/[^\d+]/g, '')}`}>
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
      className="space-y-3 rounded-lg border border-destructive-line bg-destructive-soft p-4 text-sm text-destructive-soft-foreground"
    >
      <p className="text-base font-semibold">Riecht es nach Gas?</p>
      <p>
        Verlassen Sie sofort das Haus. Betätigen Sie keine Schalter und telefonieren Sie erst draußen. Rufen
        Sie dann den Gas-Notdienst Ihres Netzbetreibers oder die 112 an.
      </p>
      <CallButton phone="112">112 anrufen</CallButton>
    </div>
  );
}

/** The frame of every step: its title, its content, and below it whom to call when it cannot wait. */
export function GuestFrame({
  title,
  above,
  business,
  moved = false,
  children,
}: {
  title: string;
  above?: ReactNode;
  /** A press led here: the view starts at the top and the focus in the new step. */
  moved?: boolean;
  /** Unknown until the link opened; without a phone number the office is reached as before. */
  business?: CustomerBusiness | undefined;
  children: ReactNode;
}) {
  const step = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moved) return;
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
            <TextLink href="/fotos/datenschutz">Datenschutz</TextLink>
          </p>
        </footer>
      </div>
    </StandaloneScreen>
  );
}
