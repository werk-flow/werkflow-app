'use client';

import { useState } from 'react';
import { lazyDialog } from '@/components/shared/lazy-dialog';
import { usePdfRead } from '@/components/shared/pdf-frame';
import { casePdfName, type CasePhoto, type PhotoCaseDetail } from '@/lib/photo-cases/case-page';
import { CASE_PDF } from './case-frame';

const lazyPdfDialog = lazyDialog(() => import('./case-pdf-dialog').then((mod) => mod.CasePdfDialog));

/** A check can finish after the PDF was prepared. Only the signed URL changes on every refresh. */
const printedPhoto = ({ documentId, title, gone, note, reading }: CasePhoto) => [
  documentId,
  title,
  gone,
  note,
  reading,
];

/** „Als PDF“ of a sent case and its dialog. A closed dialog keeps the file, so the next press shows it at once. */
export function useCasePdf(data: PhotoCaseDetail, disabled: boolean) {
  const [open, setOpen] = useState(false);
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
          sent.missing?.id ?? null,
          JSON.stringify([
            sent.concern,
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
  if (!sent) return null;
  return {
    action: {
      id: 'pdf',
      ...CASE_PDF,
      disabled,
      preload: lazyPdfDialog.preload,
      onClick: () => {
        setOpen(true);
        setRequested(data.id);
        if (pdf.failure && !pdf.loading) pdf.reload();
      },
    },
    dialog: (
      <lazyPdfDialog.Dialog
        open={open && enabled}
        onOpenChange={setOpen}
        name={casePdfName(sent.request.requestNumber)}
        pdf={pdf}
      />
    ),
  };
}
