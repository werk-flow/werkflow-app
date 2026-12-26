import { useEffect, useState, type ReactElement } from 'react';

import { SupportReportPageSkeleton } from '@/components/loading-states/support-report-skeleton';
import { SupportReportDetail } from '@/components/support/support-report-detail';
import { TriageDraftProvider } from '@/components/support/support-triage-form';
import { BannerProvider } from '@/components/ui/banner';
import type { ActionResult } from '@/lib/action-result';
import type {
  FileProblemReportForCallerInput,
  TriageProblemReportInput,
} from '@/lib/problem-reports/schemas';
import type {
  ProblemReportFileUploadTicketResult,
  ProblemReportOriginal,
  ProblemReportOriginalResult,
  SubmitProblemReportResult,
  SupportReport,
} from '@/lib/problem-reports/types';
import { holdWrite } from './held-write-boundary';
import { ROUTE_REFRESH_EVENT } from './lifecycle-boundaries';

// Support's report page for its contract: the real triage form and original
// section run against stand-ins of `@/lib/problem-reports/support-actions`.
// The filing form's contract (support-filing-boundaries.tsx) files through
// the same stand-ins.
// A triage stays open until the spec answers it; a route refresh brings the
// report as the accepted writes and openings left it.

export const SUPPORT_CONTRACT_ORIGINAL = 'Bei Familie Beispiel speichert der Auftrag nicht.';

type SupportContractState = {
  /** The report the next route refresh brings. */
  report: SupportReport;
  /** What „Original öffnen“ answers. */
  original: ProblemReportOriginal;
  /** The next route refresh shows the page as it loads. */
  loading: boolean;
  /** The next action call fails as a lost connection does, before any answer. */
  failNextRequest: boolean;
  /** The next route refresh fails its read, and the page shows the retry in place of the report. */
  failNextRead: boolean;
  /** Route refreshes bring nothing while this is set, as a slow read does. */
  holdRefresh: boolean;
};

declare global {
  interface Window {
    uiContractSupport: SupportContractState;
    /** Every report the filing form saved, in order. */
    uiContractSupportFilings: FileProblemReportForCallerInput[];
  }
}

window.uiContractSupportFilings = [];

window.uiContractSupport = {
  failNextRequest: false,
  failNextRead: false,
  holdRefresh: false,
  loading: false,
  original: {
    description: SUPPORT_CONTRACT_ORIGINAL,
    reporterName: 'Rita Melder',
    context: null,
    attachments: [],
  },
  report: {
    id: '33500000-0000-4000-8000-000000000020',
    number: 7,
    organizationName: 'Muster Haustechnik GmbH',
    createdAt: '2026-11-02T08:15:00.000Z',
    status: 'eingegangen',
    bucket: null,
    assigneeName: null,
    scrubState: 'bereinigt',
    scrubbedDescription: 'Bei [Kunde] speichert der Auftrag nicht.',
    filedForCaller: false,
    assigneeId: null,
    response: null,
    responseByAgent: false,
    originalsDeleted: false,
    scrubbedContext: {
      routeTemplate: '/auftraege/[jobNumber]',
      recentActions: [],
      clientErrors: [{ name: null, code: null, digest: '4182', routeTemplate: '/auftraege/[jobNumber]' }],
      appVersion: null,
      device: { platform: 'android', browser: 'chrome', viewport: { width: 412, height: 915 } },
      offline: false,
    },
    screenshotUrl: null,
    attachmentCount: 0,
    assignees: [{ userId: '33500000-0000-4000-8000-000000000003', name: 'Sina Sommer' }],
    history: [],
  },
};

function failIfAsked(): void {
  const state = window.uiContractSupport;
  if (!state.failNextRequest) return;
  state.failNextRequest = false;
  throw new Error('Simulated connection failure.');
}

export async function triageProblemReport(input: TriageProblemReportInput): Promise<ActionResult> {
  failIfAsked();
  const refusal = await holdWrite('triage', input);
  if (refusal) return { success: false, error: refusal };
  const state = window.uiContractSupport;
  const { status, response } = input.changes;
  state.report = {
    ...state.report,
    ...(status === undefined ? {} : { status }),
    ...(response === undefined ? {} : { response: response?.trim() || null }),
  };
  return { success: true };
}

export async function fileProblemReportForCaller(
  input: FileProblemReportForCallerInput,
): Promise<SubmitProblemReportResult> {
  failIfAsked();
  const refusal = await holdWrite('filing', input);
  if (refusal) return { success: false, error: refusal };
  window.uiContractSupportFilings.push(input);
  return { success: true, reportId: input.reportId, number: window.uiContractSupportFilings.length };
}

export async function createSupportReportFileUploadTicket(): Promise<ProblemReportFileUploadTicketResult> {
  failIfAsked();
  return { success: false, error: 'upload_failed' };
}

export async function finalizeSupportReportFileUpload(): Promise<ActionResult> {
  failIfAsked();
  return { success: false, error: 'upload_failed' };
}

export async function openProblemReportOriginal(): Promise<ProblemReportOriginalResult> {
  failIfAsked();
  const state = window.uiContractSupport;
  state.report = {
    ...state.report,
    history: [
      {
        id: `opening-${state.report.history.length + 1}`,
        createdAt: '2026-11-11T09:00:00.000Z',
        actorName: 'Sina Sommer',
        change: { kind: 'original_opened', attachment: false },
      },
      ...state.report.history,
    ],
  };
  return { success: true, original: state.original };
}

export async function openProblemReportAttachment(): Promise<ActionResult<{ url: string }>> {
  failIfAsked();
  return { success: false, error: 'file_not_found' };
}

/** The report page's content, with the report a route refresh brings. */
export function SupportTriageContractFixture(): ReactElement {
  const [report, setReport] = useState(() => window.uiContractSupport.report);
  const [readFailed, setReadFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const adopt = (): void => {
      if (window.uiContractSupport.holdRefresh) return;
      setLoading(window.uiContractSupport.loading);
      setReadFailed(window.uiContractSupport.failNextRead);
      window.uiContractSupport.failNextRead = false;
      setReport(window.uiContractSupport.report);
    };
    window.addEventListener(ROUTE_REFRESH_EVENT, adopt);
    return () => window.removeEventListener(ROUTE_REFRESH_EVENT, adopt);
  }, []);
  // The page's read region: a failed read shows its retry in place of the report, as the route does.
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <TriageDraftProvider>
          {loading ? (
            <SupportReportPageSkeleton />
          ) : readFailed ? (
            <p>Die Meldung konnte nicht geladen werden.</p>
          ) : (
            <SupportReportDetail report={report} />
          )}
        </TriageDraftProvider>
      </main>
    </BannerProvider>
  );
}
