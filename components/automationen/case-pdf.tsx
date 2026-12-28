'use client';

import { Download, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { usePdfRead } from '@/components/shared/pdf-frame';
import { Button, BUTTON_VARIANTS } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { cn } from '@/lib/utils';
import { casePdfName, type CasePhoto, type PhotoCaseDetail } from '@/lib/photo-cases/case-page';
import { CASE_PDF } from './case-frame';

/** A check can finish after the PDF was prepared. Only the signed URL changes on every refresh. */
const printedPhoto = ({ documentId, title, gone, note, reading }: CasePhoto) => [
  documentId,
  title,
  gone,
  note,
  reading,
];

/** Prepare the file in place. Opening a new window still takes a direct tap on the finished link on iOS. */
export function useCasePdf(data: PhotoCaseDetail, disabled: boolean) {
  const [requested, setRequested] = useState<string | null>(null);
  const { sent } = data;
  const enabled = !!sent && requested === data.id;
  const pdf = usePdfRead({
    path: `/api/automationen/${data.id}/pdf`,
    enabled,
    deps: enabled
      ? [
          data.customerName,
          sent.siteAddress ?? sent.request.callerAddress,
          sent.request.callerPhone,
          sent.request.requestNumber,
          sent.concern,
          sent.missing?.id ?? null,
          JSON.stringify([
            sent.checked,
            sent.missingMotifs,
            sent.photos.map(printedPhoto),
            sent.answers.map(({ id, photos }) => [id, photos.map(printedPhoto)]),
          ]),
        ]
      : [],
    failureMessage:
      'Die PDF konnte nicht erstellt werden. Der Fall oder ein Foto konnte nicht geladen werden.',
  });
  if (!sent) return {};
  const name = casePdfName(sent.request.requestNumber);
  const utility = pdf.loading ? (
    <p
      role="status"
      className={cn(
        BUTTON_VARIANTS.size.default,
        'mt-3 flex items-center px-0 text-sm text-muted-foreground',
      )}
    >
      PDF wird erstellt…
    </p>
  ) : pdf.failure ? (
    <SectionError className="mt-3" failure={pdf.failure} />
  ) : pdf.data ? (
    <div className="mt-3 flex flex-wrap gap-2">
      <Button variant="outline" asChild>
        <a href={pdf.data.url} target="_blank" rel="noreferrer">
          <ExternalLink />
          PDF öffnen
        </a>
      </Button>
      <Button variant="outline" asChild>
        <a href={pdf.data.url} download={name}>
          <Download />
          Herunterladen
        </a>
      </Button>
    </div>
  ) : null;
  return {
    action: {
      id: 'pdf',
      ...CASE_PDF,
      disabled,
      pending: pdf.loading,
      onClick: () => (enabled ? pdf.reload() : setRequested(data.id)),
    },
    ...(utility && { utility }),
  };
}
