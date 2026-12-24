'use client';

import dynamic from 'next/dynamic';

import type { InvoiceRecord } from './invoice-record';
import type { InvoiceWaiting } from './invoice-release';

let loadRecord: () => Promise<typeof InvoiceRecord>;
let loadWaiting: () => Promise<typeof InvoiceWaiting>;

/** The two views to read, each in scripts of its own and loaded ahead like the draft (`open-invoice-draft.ts`). */
export const LazyInvoiceRecord = dynamic(
  (loadRecord = () => import('./invoice-record').then((mod) => mod.InvoiceRecord)),
);
export const LazyInvoiceWaiting = dynamic(
  (loadWaiting = () => import('./invoice-release').then((mod) => mod.InvoiceWaiting)),
);

export const loadInvoiceRecord = () => loadRecord();
export const loadInvoiceWaiting = () => loadWaiting();
