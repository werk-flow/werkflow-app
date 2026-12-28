'use client';

import { EXPORT_LOCKED } from './time-period-record-frame';
import { Download, FileArchive } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PeriodExportRow } from './time-period-rows';
import { formatGermanDate } from '@/lib/utils';
import { PAYROLL_EXPORT_STATE_LABELS } from '@/lib/time-accounts/presentation';
import type { TimePeriodDetail } from '@/lib/time-accounts/queries';
import { useState } from 'react';

import { useBanner } from '@/components/ui/banner';
import { RecordNextStep } from '@/components/shared/record-groups';
import { ErrorText } from '@/components/ui/error-text';
import { useServerAction } from '@/hooks/use-server-action';
import { loadDocument } from '@/lib/navigation/document-load';
import { downloadPayrollExport, generatePayrollExport } from '@/lib/time-accounts/actions';
import { getTimeAccountFailureMessage } from '@/lib/time-accounts/messages';

/** Builds the payroll ZIP of a closed period; the refusal stays beside the button. */
function useGenerateExport(periodId: string) {
  const { showBanner } = useBanner();
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(generatePayrollExport);

  const handleSubmit = async () => {
    setError(null);
    const formData = new FormData();
    formData.set('periodId', periodId);
    try {
      const result = await run(formData);
      if (!result.success) {
        setError(getTimeAccountFailureMessage('generateExport', result.error));
        return;
      }
      showBanner({ variant: 'success', message: 'Der Lohnexport ist bereit.' });
    } catch {
      setError(getTimeAccountFailureMessage('generateExport', 'export_failed'));
    }
  };

  return { generate: handleSubmit, generating: isPending, generateError: error };
}

/** Downloads one ready export through a signed URL; the refusal stays beside the button. */
function useDownloadExport() {
  const [error, setError] = useState<string | null>(null);
  const { run, isPending } = useServerAction(downloadPayrollExport);

  const handleSubmit = async (exportId: string) => {
    setError(null);
    const formData = new FormData();
    formData.set('exportId', exportId);
    try {
      const result = await run(formData);
      if (!result.success) {
        setError(getTimeAccountFailureMessage('downloadExport', result.error));
        return;
      }
      loadDocument(result.url);
    } catch {
      setError(getTimeAccountFailureMessage('downloadExport', 'download_failed'));
    }
  };

  return { download: handleSubmit, downloading: isPending, downloadError: error };
}
type PayrollFile = Omit<TimePeriodDetail['exports'][number], 'documentId'>;
const DOWNLOAD = 'ZIP herunterladen';
export function TimePeriodExportStep({
  isOffice,
  periodId,
  latestId,
}: {
  isOffice: boolean;
  periodId: string;
  latestId: string | undefined;
}) {
  const { generate, generating, generateError } = useGenerateExport(periodId);
  const { download, downloading, downloadError } = useDownloadExport();
  if (!isOffice) return null;
  const create = {
    id: 'generate',
    label: 'Deterministisches ZIP erzeugen',
    icon: FileArchive,
    onClick: generate,
    pending: generating,
  };
  return (
    <RecordNextStep
      step={{
        title: 'Nächster Schritt: Lohnexport',
        action: latestId
          ? {
              id: 'download',
              label: DOWNLOAD,
              icon: Download,
              onClick: () => download(latestId),
              pending: downloading,
            }
          : create,
        secondary: latestId ? [create] : [],
        feedback: (
          <>
            <ErrorText>{generateError}</ErrorText>
            <ErrorText>{downloadError}</ErrorText>
          </>
        ),
      }}
    />
  );
}
function ExportRow({ item }: { item: PayrollFile }) {
  const { download, downloading, downloadError } = useDownloadExport();
  return (
    <PeriodExportRow>
      <div>
        <p className="text-sm font-semibold">
          Version {item.version} · {PAYROLL_EXPORT_STATE_LABELS[item.state]}
        </p>
        <p className="text-xs text-muted-foreground">{formatGermanDate(item.createdAt)}</p>
      </div>
      {item.state === 'ready' && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          pending={downloading}
          onClick={() => download(item.id)}
        >
          {DOWNLOAD}
        </Button>
      )}
      <ErrorText>{downloadError}</ErrorText>
    </PeriodExportRow>
  );
}
export function TimePeriodExports({
  files,
  closed,
  isOffice,
}: {
  files: PayrollFile[];
  closed: boolean;
  isOffice: boolean;
}) {
  if (!isOffice) return null;
  return (
    <>
      {!closed && <p className="text-sm text-muted-foreground">{EXPORT_LOCKED}</p>}
      {files.map((item) => (
        <ExportRow key={item.id} item={item} />
      ))}
    </>
  );
}
