import type { ReactNode } from 'react';

/** A list row's customer, and the Rechnungsempfänger below it when another party receives the bill. */
export function ClientRecipientLine({
  clientName,
  recipientName,
}: {
  /** A control in place of the words shortens itself, so its focus ring is not cut off. */
  clientName: ReactNode;
  recipientName: string | null;
}) {
  return (
    <>
      <p className={typeof clientName === 'string' ? 'truncate' : undefined}>{clientName}</p>
      {recipientName && <p className="truncate text-xs text-muted-foreground">Rechnung an {recipientName}</p>}
    </>
  );
}
