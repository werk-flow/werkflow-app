import type { Metadata } from 'next';
import Link from 'next/link';

import { StandaloneMessage } from '@/components/shared/standalone-message';
import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { Button } from '@/components/ui/button';

export const metadata: Metadata = {
  title: 'Anmeldung nicht erreichbar',
};

// The auth callback sends a person here when Auth could not answer their
// link. The link may still be valid, so the page asks for a retry and names
// no invalid link. The page is prerendered, so it answers 200: under
// cacheComponents a page serves its build-time status.
export default function AuthUnavailablePage() {
  return (
    <StandaloneScreen>
      <StandaloneMessage
        kind="unavailable"
        title="Anmeldung gerade nicht erreichbar"
        description="Dein Link ist wahrscheinlich noch gültig, aber die Anmeldung antwortet gerade nicht. Warte einen Moment und öffne den Link aus deiner E-Mail dann erneut."
      >
        <Button asChild className="max-md:w-full">
          <Link href="/login">Zur Anmeldung</Link>
        </Button>
      </StandaloneMessage>
    </StandaloneScreen>
  );
}
