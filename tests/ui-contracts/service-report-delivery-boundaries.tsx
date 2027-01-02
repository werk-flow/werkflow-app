// „Versand“ of a Servicebericht: the real dialog over a report with no sends
// yet, its read answered at once, its email and manual record held until the
// spec answers (held-write-boundary.ts). The refusal `lost_answer` throws, as
// when the request reached the server but its answer did not come back. The
// spec can let the reads fail, or give the report an email without an answer.
import { useState } from 'react';

import { ServiceReportDeliveryDialog } from '@/components/service/service-report-delivery-dialog';
import { BannerProvider } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { holdWrite, unexpectedWrite } from './held-write-boundary';
import { answerReads } from './background-read-boundaries';

const REPORT_ID = '98300000-0000-4000-8000-000000000001';

declare global {
  interface Window {
    /** The reads of the sends fail while this is set. */
    uiContractDeliveryReadFails?: boolean;
    /** The report's label is long, and its last email has no answer yet, while this is set. */
    uiContractDeliveryLong?: boolean;
  }
}

const UNANSWERED_EMAIL = {
  id: '98300000-0000-4000-8000-000000000601',
  channel: 'email',
  state: 'sending',
  // Near the 254 characters an address may have.
  recipient: `rechnungen.und.berichte@${'wohnungseigentuemergemeinschaft-lindenhofsiedlung.'.repeat(4)}example`,
  subject: 'Servicebericht zur Wartung vom 12.11.2037 – Haustechnik Sonnenberg GmbH',
  note: '',
  attempts: 1,
  failureCode: null,
  outcomeUnknown: false,
  createdAt: '2037-11-12T09:30:00.000Z',
  sentAt: null,
  createdBy: 'Erika Musterfrau',
  retryFrom: null,
  retryUntil: null,
};

function readServiceReportDeliveryContract(): unknown {
  if (window.uiContractDeliveryReadFails) return { success: false, error: 'load_failed' };
  return {
    success: true,
    delivery: {
      list: window.uiContractDeliveryLong
        ? { total: 1, attempts: 1, entries: [UNANSWERED_EMAIL] }
        : { total: 0, attempts: 0, entries: [] },
      defaults: {
        recipient: 'hausmeister@lindenhof.example',
        subject: 'Servicebericht zur Wartung vom 12.11.2037 – Haustechnik Sonnenberg GmbH',
        text: 'Guten Tag,\n\nanbei der Servicebericht zur Wartung vom 12.11.2037.',
      },
    },
  };
}

async function heldAnswer<Accepted>(kind: string, input: unknown, accepted: Accepted) {
  const refusal = await holdWrite(kind, input);
  if (refusal === 'lost_answer') throw new Error('The answer was lost.');
  return refusal ? { success: false as const, error: refusal } : accepted;
}

export const sendServiceReportEmail = (input: unknown) =>
  heldAnswer('sendServiceReportEmail', input, {
    success: true as const,
    state: 'sent' as const,
    failureCode: null,
  });

export const markServiceReportSentManually = (input: unknown) =>
  heldAnswer('markServiceReportSentManually', input, { success: true as const });

export const retryServiceReportDelivery = unexpectedWrite;

/** The report list's „Versand“ button and the dialog it opens. */
export function ServiceReportDeliveryContractFixture(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <Button type="button" onClick={() => setOpen(true)}>
          Versand
        </Button>
        {open && (
          <ServiceReportDeliveryDialog
            reportId={REPORT_ID}
            visitLabel={
              window.uiContractDeliveryLong
                ? '12.11.2037 · WP-0004 · Wohnungseigentümergemeinschaft Lindenhofsiedlung Haus 12 bis 18'
                : '12.11.2037 · WP-0004'
            }
            onClose={() => setOpen(false)}
          />
        )}
      </main>
    </BannerProvider>
  );
}

answerReads({
  'service-report-delivery': () => readServiceReportDeliveryContract(),
});

/** The list of completed visits files and opens no report in a contract. */
export const createServiceReport = unexpectedWrite;
export const getDocumentSignedUrl = unexpectedWrite;
