import { Download } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useServerAction } from '@/hooks/use-server-action';
import { downloadFailure } from '@/lib/accounting/download-failure';
import type { HandoverRead } from '@/lib/accounting/handover-read';

// The stored ZIP ends in a directory record for the two files, without a comment.
async function downloadHandover(batch: HandoverRead, signal: AbortSignal): Promise<string | null> {
  const response = await fetch('/api/buchhaltung?stapel=' + batch.id, { cache: 'no-store', signal });
  if (response.status !== 200) return downloadFailure(await response.json());
  const name = `DATEV_${batch.number}_${batch.period_from}_${batch.period_to}.zip`;
  if (
    response.headers.get('Content-Type') !== 'application/zip' ||
    response.headers.get('Content-Disposition') !== `attachment; filename="${name}"`
  )
    return downloadFailure(null);
  const blob = await response.blob();
  const end = new DataView(await blob.slice(-22).arrayBuffer());
  if (
    end.byteLength !== 22 ||
    end.getUint32(0, true) !== 0x06054b50 ||
    end.getUint16(10, true) !== 2 ||
    end.getUint32(12, true) + end.getUint32(16, true) + 22 !== blob.size
  )
    return downloadFailure(null);
  if (signal.aborted) return null;
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    URL.revokeObjectURL(url);
  }
  return null;
}

export function useHandoverDownload(batch: HandoverRead) {
  const task = useServerAction(downloadHandover);
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const active = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      active.current?.abort();
      setDownloaded(false);
    };
  }, []);
  async function download() {
    if (task.isPending) return;
    setError(null);
    const request = new AbortController();
    active.current = request;
    const failure = await task.run(batch, request.signal).catch(() => downloadFailure(null));
    if (request.signal.aborted) return;
    setError(failure);
    if (!failure) setDownloaded(true);
  }
  return {
    downloaded,
    error: batch.canDownload ? error : downloadFailure({ error: 'accounting_export_kind_not_supported' }),
    action: {
      id: 'download',
      label: 'Dateien herunterladen',
      icon: Download,
      pending: task.isPending,
      onClick: download,
    },
  };
}
