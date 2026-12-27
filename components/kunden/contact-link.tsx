'use client';

import type { MouseEvent, ReactNode } from 'react';

import { useHydrated } from '@/hooks/use-hydrated';
import { contactMailtoHref } from '@/lib/clients/contact-email';
import { contactTelHref } from '@/lib/clients/contact-phone';

export type ContactRequestHandler = (input: {
  /** Null contacts the customer itself, not one of its people. */
  contactId: string | null;
  contactName: string;
  channel: 'phone' | 'email';
  href: string;
}) => void;

const CONTACT_CLASS =
  'inline-flex items-center gap-1 font-medium wrap-anywhere hyphens-none text-primary-text';

/**
 * A stored phone number or e-mail as a link whose press goes through the contact check; other text stays
 * text. The server's HTML holds no link: a press before React listens would contact without the check.
 * The browser's own menu on the link opens and copies without it, by choice.
 */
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
  const hydrated = useHydrated();
  const href = channel === 'phone' ? contactTelHref(value) : contactMailtoHref(value);
  if (!href) return <span>{value}</span>;
  if (!hydrated)
    return (
      <span className={CONTACT_CLASS}>
        {children}
        {value}
      </span>
    );
  const requestContact = (event: MouseEvent) => {
    event.preventDefault();
    onRequestContact({ contactId, contactName, channel, href });
  };
  return (
    <a
      href={href}
      className={`${CONTACT_CLASS} hover:underline`}
      onClick={requestContact}
      onAuxClick={(event) => {
        // The middle button fires no click, and would open the link in a new tab.
        if (event.button === 1) requestContact(event);
      }}
    >
      {children}
      {value}
    </a>
  );
}
