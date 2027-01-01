'use client';

import dynamic from 'next/dynamic';

import { InvoiceFormSkeleton } from './invoice-draft-skeleton';

/** The draft's editor in scripts of its own: an issued invoice, on the same route, never loads them. */
export const InvoiceEditor = dynamic(() => import('./invoice-editor').then((mod) => mod.InvoiceEditor), {
  loading: InvoiceFormSkeleton,
});
