'use client';

import type { ReactNode } from 'react';

import { contactMailtoHref } from '@/lib/clients/contact-email';

export type ContactRequestHandler = (input: {
  /** Null contacts the customer itself, not one of its people. */
  contactId: string | null;
  contactName: string;
  channel: 'phone' | 'email';
  href: string;
}) => void;

/** tel: links work most reliably with digits and a leading + only. Null for a text without a digit. */
export function dialableHref(phone: string): string | null {
  const number = phone.replace(/(?!^\+)[^\d]/g, '');
  return /\d/.test(number) ? `tel:${number}` : null;
}

/** A stored phone number or e-mail as a link whose press goes through the contact check. */
export function ContactLink({
  contactId,
  contactName,
  channel,
  value,
  onRequestContact,
  children,
}: {
  contactId: string | null;
  contactName: string;
  channel: 'phone' | 'email';
  value: string;
  onRequestContact: ContactRequestHandler;
  /** A sign before the number. */
  children?: ReactNode;
}) {
  const href = channel === 'phone' ? dialableHref(value) : contactMailtoHref(value);
  if (!href) return <span>{value}</span>;
  return (
    <a
      href={href}
      className="inline-flex items-center gap-1 wrap-anywhere hyphens-none text-primary-text hover:underline"
      onClick={(event) => {
        event.preventDefault();
        onRequestContact({ contactId, contactName, channel, href });
      }}
    >
      {children}
      {value}
    </a>
  );
}
