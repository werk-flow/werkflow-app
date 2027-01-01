'use client';

import { Download, ExternalLink } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { DialogLayout } from '@/components/shared/dialog-layout';
import type { usePdfRead } from '@/components/shared/pdf-frame';
import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { CASE_PDF } from './case-frame';

const OPEN = (
  <>
    <ExternalLink />
    PDF öffnen
  </>
);
const SAVE = (
  <>
    <Download />
    Herunterladen
  </>
);

/**
 * The case's PDF from the press to the finished file, above the page, so nothing on it moves. iOS opens a new tab
 * only from a direct tap on a finished link, so the links take the place of buttons of the same size.
 */
export function CasePdfDialog({
  open,
  onOpenChange,
  name,
  pdf: { data, loading, failure },
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  pdf: Pick<ReturnType<typeof usePdfRead>, 'data' | 'loading' | 'failure'>;
}) {
  const link = useRef<HTMLAnchorElement>(null);
  const url = loading ? undefined : data?.url;
  useEffect(() => {
    // Whoever moved on to „Schließen“ meanwhile keeps the focus there.
    const waiting = document.activeElement?.contains(link.current);
    if (url && waiting) link.current?.focus({ preventScroll: true });
  }, [url]);
  return (
    <DialogLayout
      open={open}
      onOpenChange={onOpenChange}
      size="sm"
      title={CASE_PDF.label}
      description={<span role="status">{loading ? 'PDF wird erstellt…' : name}</span>}
      state={{
        kind: 'ready',
        content:
          failure && !loading ? (
            <SectionError failure={failure} />
          ) : (
            <div className="flex flex-wrap gap-2">
              {url ? (
                <>
                  <Button asChild>
                    <a ref={link} href={url} target="_blank" rel="noreferrer">
                      {OPEN}
                    </a>
                  </Button>
                  <Button variant="outline" asChild>
                    <a href={url} download={name}>
                      {SAVE}
                    </a>
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" pending>
                    {OPEN}
                  </Button>
                  <Button type="button" variant="outline" disabled>
                    {SAVE}
                  </Button>
                </>
              )}
            </div>
          ),
      }}
    />
  );
}
