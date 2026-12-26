'use client';

import { RecordPage } from '@/components/shared/record-page';
import { caseBack } from './case-frame';

/** The case when its first read failed: no column of it is known, only the retry. */
export function CaseFailed() {
  return (
    <RecordPage
      variant="standard"
      back={caseBack}
      fallback="Fotos und Angaben"
      state={{ kind: 'failed', message: 'Die Fotos und Angaben konnten nicht geladen werden' }}
    />
  );
}
