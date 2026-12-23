import Link from 'next/link';
import { StandaloneMessage } from '@/components/shared/standalone-message';
import { StandaloneScreen } from '@/components/shared/standalone-screen';
import { Button } from '@/components/ui/button';

export default function NotFoundPage() {
  return (
    <StandaloneScreen>
      <StandaloneMessage
        kind="missing"
        title="Seite nicht gefunden"
        description="Die angeforderte Seite existiert nicht oder wurde verschoben. Überprüfe die eingegebene Adresse oder kehre zu WerkFlow zurück."
      >
        <Button asChild className="max-md:w-full">
          <Link href="/dashboard">Zurück zu WerkFlow</Link>
        </Button>
      </StandaloneMessage>
    </StandaloneScreen>
  );
}
