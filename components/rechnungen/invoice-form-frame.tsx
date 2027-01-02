'use client';

import type { ReactElement, ReactNode } from 'react';

import { useKeptRecord } from '@/components/shared/kept-record';
import { RecordFormFrame } from '@/components/shared/record-form-frame';
import { INVOICES_CRUMB } from '@/lib/invoices/types';

/** The page of an invoice before its issue: one form column under the path and the title. */
export function InvoiceFormFrame({
  title,
  badges,
  actions,
  children,
}: {
  title: string;
  badges: ReactElement;
  actions: ReactNode;
  children: ReactNode;
}) {
  const stale = useKeptRecord();
  return (
    <RecordFormFrame
      back={INVOICES_CRUMB}
      title={title}
      badges={badges}
      details={[]}
      actions={actions}
      stale={stale}
    >
      {children}
    </RecordFormFrame>
  );
}
