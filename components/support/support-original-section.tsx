'use client';

import { useState } from 'react';
import { Download } from 'lucide-react';

import { RecordRow } from '@/components/shared/record-rows';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useServerAction } from '@/hooks/use-server-action';
import { formatFileSize } from '@/lib/documents/format';
import { logError } from '@/lib/logging';
import {
  openProblemReportAttachment,
  openProblemReportOriginal,
} from '@/lib/problem-reports/support-actions';
import { supportFailureMessage } from '@/lib/problem-reports/support-messages';
import type { ProblemReportOriginal, SupportReport } from '@/lib/problem-reports/types';
import { focusLateArrival } from '@/lib/ui/focus-on-mount';

import { ReportContext } from './report-context';
import { REPORT_PAGE } from './report-labels';

// The original evidence of one report. Nothing of it is on the page until
// support presses „Original öffnen“; the server writes each opening into the
// report's history before it answers. The blocks take their distance from the
// record page's section (`stacked`).

const ORIGINALS_DELETED = 'Das Original ist nach seiner Frist gelöscht.';

/** What „Original öffnen“ will show, by the number of attachments. */
function originalSummary(attachmentCount: number): string {
  const base = 'Das Original zeigt den unveränderten Text und wer gemeldet hat';
  if (attachmentCount === 0) return `${base}.`;
  return attachmentCount === 1 ? `${base}, dazu einen Anhang.` : `${base}, dazu ${attachmentCount} Anhänge.`;
}

function OriginalAttachments({
  reportId,
  attachments,
  onOpened,
}: {
  reportId: string;
  attachments: ProblemReportOriginal['attachments'];
  onOpened: () => void;
}) {
  const busy = useBusyIds();
  const [error, setError] = useState<string | null>(null);
  if (attachments.length === 0)
    return (
      <EmptyState
        size="compact"
        title="Keine Anhänge gesendet."
        reason="Die Meldung kam ohne Datei."
        nextStep="Brauchst du einen Screenshot, frag in deiner Antwort danach."
      />
    );

  const open = (fileId: string): void => {
    setError(null);
    void busy.run(fileId, async () => {
      try {
        const result = await openProblemReportAttachment({ reportId, fileId });
        if (!result.success) {
          setError(supportFailureMessage(result.error));
          return;
        }
        onOpened();
        // The address downloads the file; the page stays.
        window.location.assign(result.url);
      } catch (thrown) {
        logError('OriginalAttachments: opening failed', thrown);
        setError(supportFailureMessage('request_failed'));
      }
    });
  };
  return (
    <>
      <ul className="divide-y">
        {attachments.map((file) => (
          <li key={file.id}>
            <RecordRow
              kind="file"
              icon={file.mimeType.startsWith('image/') ? 'photo' : 'document'}
              title={file.fileName}
              meta={formatFileSize(file.sizeBytes)}
              actions={
                <>
                  <InlinePending active={busy.isBusy(file.id)} label="Anhang wird geöffnet" />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy.isBusy(file.id)}
                    aria-label={`„${file.fileName}“ herunterladen`}
                    onClick={() => open(file.id)}
                  >
                    <Download />
                    Herunterladen
                  </Button>
                </>
              }
            />
          </li>
        ))}
      </ul>
      <ErrorText>{error}</ErrorText>
    </>
  );
}

export function SupportOriginalSection({ report }: { report: SupportReport }) {
  const { refresh } = useRouterRefresh();
  const { run, isPending } = useServerAction(openProblemReportOriginal);
  const [opened, setOpened] = useState<{ original: ProblemReportOriginal | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (report.originalsDeleted || (opened && opened.original === null))
    return (
      <p className="text-action text-muted-foreground">
        {ORIGINALS_DELETED}{' '}
        {report.scrubbedDescription === null
          ? 'Es bleibt der Verlauf.'
          : 'Es bleiben die bereinigte Fassung und der Verlauf.'}
      </p>
    );

  const original = opened?.original;
  if (!original) {
    const open = async (): Promise<void> => {
      setError(null);
      try {
        const result = await run(report.id);
        if (!result.success) {
          setError(supportFailureMessage(result.error));
          return;
        }
        setOpened({ original: result.original });
        // The history gained this opening.
        refresh();
      } catch (thrown) {
        logError('SupportOriginalSection: opening failed', thrown);
        setError(supportFailureMessage('request_failed'));
      }
    };
    return (
      <>
        <p className="text-action text-muted-foreground">
          {originalSummary(report.attachmentCount)} Jedes Öffnen steht mit deinem Namen im Verlauf.
        </p>
        <ErrorText>{error}</ErrorText>
        <Button
          type="button"
          variant="outline"
          pending={isPending}
          disabled={isPending}
          onClick={() => void open()}
        >
          {REPORT_PAGE.openOriginal}
        </Button>
      </>
    );
  }
  return (
    <>
      {/* The pressed button is gone: the keyboard goes on at the first line it brought, unless support moved on. */}
      <p ref={focusLateArrival} tabIndex={-1} className="outline-none">
        <span className="text-muted-foreground">Gemeldet von </span>
        {original.reporterName}
      </p>
      <p className="whitespace-pre-wrap">{original.description}</p>
      <ReportContext context={original.context} />
      <OriginalAttachments reportId={report.id} attachments={original.attachments} onOpened={refresh} />
    </>
  );
}
