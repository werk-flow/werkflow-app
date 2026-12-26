import { Suspense, type ReactElement } from 'react';
import Link from 'next/link';
import { Building2, Users } from 'lucide-react';

import { DeleteAccountButton } from '@/components/onboarding/delete-account-button';
import { OnboardingColumn } from '@/components/onboarding/onboarding-column';
import { START_CHOICES, START_HEAD, START_HINT } from '@/components/onboarding/onboarding-words';
import { SectionTitle } from '@/components/shared/section-title';
import { UrlFlashBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';
import { cn } from '@/lib/utils';

const CHOICES = [
  {
    href: '/upgrade',
    icon: Building2,
    words: START_CHOICES.create,
    variant: 'default',
  },
  {
    href: '/onboarding/join-organization',
    icon: Users,
    words: START_CHOICES.join,
    variant: 'outline',
  },
] as const;

/** The page's content without its guards, so the component contracts mount it. */
export function OnboardingChoices(): ReactElement {
  return (
    <OnboardingColumn head={START_HEAD}>
      <Suspense fallback={null}>
        <UrlFlashBanner
          paramKey="org_deleted"
          messageTemplate="Die Organisation wurde erfolgreich gelöscht."
        />
      </Suspense>
      <div className="grid gap-4 md:grid-cols-2">
        {CHOICES.map(({ href, icon: Icon, words, variant }) => (
          <Link
            key={href}
            href={href}
            aria-label={words.title}
            className={cn(
              'flex flex-col gap-4 rounded-lg bg-panel p-4 transition-colors hover:bg-hover-ghost focus-surface',
              PRESS_FEEDBACK_CLASS,
            )}
          >
            <div className="flex-1 space-y-2">
              <SectionTitle
                as="h2"
                icon={<Icon className="size-4 text-muted-foreground" aria-hidden="true" />}
                className="text-foreground"
              >
                {words.title}
              </SectionTitle>
              <p className="text-sm text-muted-foreground">{words.text}</p>
            </div>
            <Button className="w-full" variant={variant} asChild>
              <span>{words.action}</span>
            </Button>
          </Link>
        ))}
      </div>
      <div className="flex flex-col items-center gap-8 pt-2 text-center text-sm text-muted-foreground">
        <p>{START_HINT}</p>
        <DeleteAccountButton />
      </div>
    </OnboardingColumn>
  );
}
