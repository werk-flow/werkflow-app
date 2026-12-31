'use client';

import { Check, Copy, Mail, MessageCircle, MessageSquare } from 'lucide-react';
import { useState, type Ref } from 'react';

import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import type { IssuedPhotoLink } from '@/lib/photo-cases/actions';
import { photoLinkAddresses } from '@/lib/photo-cases/link-message';

/** Four signs at a time, so the office reads the code out without losing its place. */
const spokenCode = (code: string) => code.replace(/(.{4})(?=.)/g, '$1-');

/** Hands a new link on: each button opens the office's own app with the finished message. WerkFlow sends nothing. */
export function PhotoLinkShare({
  link,
  customerPhone,
  whatsAppRef,
}: {
  whatsAppRef: Ref<HTMLAnchorElement>;
  link: IssuedPhotoLink;
  customerPhone: string | null;
}) {
  // The address may break anywhere, so its first line is full; a hyphen in it would end the line early.
  const [before, after] = link.message.split(link.url);
  const [copy, setCopy] = useState<'copied' | 'failed' | null>(null);
  const addresses = photoLinkAddresses(link.message, customerPhone);
  // „Kopiert“ in the press's frame; a refused clipboard takes it back and says so.
  const copyMessage = () => {
    setCopy('copied');
    navigator.clipboard.writeText(link.message).catch(() => setCopy('failed'));
  };
  return (
    <div className="grid gap-6">
      <div className="grid gap-3">
        <p className="rounded-lg bg-panel p-4 text-sm whitespace-pre-line wrap-anywhere">
          {before}
          <span className="break-all">{link.url}</span>
          {after}
        </p>
        <div className="grid grid-cols-2 gap-2 md:flex">
          <Button asChild>
            <a ref={whatsAppRef} href={addresses.whatsApp} target="_blank" rel="noopener noreferrer">
              <MessageCircle aria-hidden="true" />
              WhatsApp
            </a>
          </Button>
          <Button variant="outline" asChild>
            <a href={addresses.mail}>
              <Mail aria-hidden="true" />
              E-Mail
            </a>
          </Button>
          <Button variant="outline" className="md:hidden" asChild>
            <a href={addresses.sms}>
              <MessageSquare aria-hidden="true" />
              SMS
            </a>
          </Button>
          <Button type="button" variant="outline" onClick={copyMessage}>
            {copy === 'copied' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {copy === 'copied' ? 'Kopiert' : 'Kopieren'}
          </Button>
        </div>
        <ErrorText>
          {copy === 'failed' &&
            'Die Nachricht konnte nicht kopiert werden. Markiere den Text oben und kopiere ihn von Hand.'}
        </ErrorText>
      </div>
      <Section
        title="Am Telefon durchgeben"
        note="Der Kunde öffnet die Adresse und gibt den Code ein. Der Code gilt 24 Stunden und nur einmal."
        state={{
          kind: 'ready',
          content: (
            <dl className="grid gap-2 rounded-lg bg-panel p-4">
              <div>
                <dt className="text-xs text-muted-foreground">Adresse</dt>
                <dd className="font-semibold wrap-anywhere">{link.address}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Code</dt>
                <dd className="text-lg font-semibold tracking-wider">{spokenCode(link.code)}</dd>
              </div>
            </dl>
          ),
        }}
      />
    </div>
  );
}
