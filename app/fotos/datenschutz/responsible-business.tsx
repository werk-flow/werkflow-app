'use client';

import { useLinkToken } from '@/components/fotos/use-link-token';
import { Button } from '@/components/ui/button';
import { SectionError } from '@/components/ui/section-error';
import { Skeleton } from '@/components/ui/skeleton';
import { useClientRead } from '@/hooks/use-client-read';
import { customerActions, type CustomerBusiness } from '@/lib/photo-cases/customer-client';
import { describeBusinessFailure } from '@/lib/photo-cases/customer-messages';
import { phoneHref } from '@/lib/ui/contact-links';

/** As high as a name, a street, a city and a phone number, so the text below keeps its place. */
export function ResponsibleBusinessLoading() {
  return (
    <div>
      <div className="flex h-5 items-center">
        <Skeleton className="h-4 w-3/5" />
      </div>
      <div className="flex h-5 items-center">
        <Skeleton className="h-4 w-2/5" />
      </div>
      <div className="flex h-5 items-center">
        <Skeleton className="h-4 w-1/3" />
      </div>
      <div className="flex h-11 items-center">
        <Skeleton className="h-4 w-2/5" />
      </div>
    </div>
  );
}

/** A link that opens nothing says no more than no link at all: nobody learns whether it ever was one. */
const UNKNOWN_BUSINESS = <p>Der Handwerksbetrieb, der Ihnen den Link oder den Code gegeben hat.</p>;

function Business({ name, address, phone }: CustomerBusiness) {
  return (
    <div className="min-h-26">
      <p>{name}</p>
      {address.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {phone && (
        <Button variant="link" size="choice" className="px-0" asChild>
          <a href={phoneHref(phone)}>Telefon {phone}</a>
        </Button>
      )}
    </div>
  );
}

function BusinessOfLink({ token }: { token: string }) {
  const { data, failure } = useClientRead({
    read: (signal) => customerActions.open(token, signal),
    deps: [token],
    failureMessage: describeBusinessFailure,
  });
  if (!data && !failure) return <ResponsibleBusinessLoading />;
  const link = data?.link;
  return (
    <>
      {link && (link.state === 'invalid' ? UNKNOWN_BUSINESS : <Business {...link.business} />)}
      {failure && <SectionError failure={failure} />}
    </>
  );
}

/** Whom the customer deals with: the business behind the link this page was opened with. */
export function ResponsibleBusiness() {
  const token = useLinkToken();
  if (token === null) return <ResponsibleBusinessLoading />;
  return token ? <BusinessOfLink key={token} token={token} /> : UNKNOWN_BUSINESS;
}
