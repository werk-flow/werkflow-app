import { Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';

import { PersonnelOwnActionsSkeleton } from '@/components/loading-states/personnel-own-actions-skeleton';
import { OnboardingColumn } from '@/components/onboarding/onboarding-column';
import { START_CHOICES, START_HEAD, START_HINT } from '@/components/onboarding/onboarding-words';
import { PrestartColumn } from '@/components/onboarding/prestart-column';
import { WordsPlaceholder } from '@/components/onboarding/words-placeholder';
import {
  StandaloneActions,
  StandaloneFields,
  StandaloneForm,
  StandaloneFormFooter,
} from '@/components/shared/standalone-form';
import { StandaloneTitle } from '@/components/shared/standalone-screen';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

function EntryFieldSkeleton() {
  return (
    <div className="grid gap-1.5">
      <Skeleton className="w-20 text-action leading-normal">&nbsp;</Skeleton>
      <Skeleton className="h-11 md:h-9" />
    </div>
  );
}

function PasswordGuidanceSkeleton() {
  return (
    <>
      <div className="space-y-1">
        <Skeleton className="h-4 w-28" />
        <Skeleton className="h-1.5" />
      </div>
      <div className="space-y-1">
        {[0, 1, 2, 3].map((line) => (
          <Skeleton key={line} className="h-5 w-2/3" />
        ))}
      </div>
    </>
  );
}

const entrySubmit = { login: 'Anmelden', signup: 'Registrieren', 'forgot-password': 'Link senden' };

export function EntryFormSkeleton({ page }: { page: keyof typeof entrySubmit }) {
  const signup = page === 'signup';
  const password = page !== 'forgot-password';
  return (
    <StandaloneForm
      title={<Skeleton className="h-8 w-56 max-w-full" />}
      description={
        <div className="space-y-1 py-0.5">
          <Skeleton className="h-4" />
          {!signup && <Skeleton className="h-4 md:hidden" />}
          <Skeleton className="h-4 w-2/3" />
        </div>
      }
    >
      <StandaloneFields
        firstPair={
          signup ? [<EntryFieldSkeleton key="firstName" />, <EntryFieldSkeleton key="lastName" />] : undefined
        }
      >
        <EntryFieldSkeleton />
        {password && (
          <div className="grid grid-cols-1 gap-1.5">
            <EntryFieldSkeleton />
            {signup ? (
              <PasswordGuidanceSkeleton />
            ) : (
              <div className="justify-self-end">
                <ButtonSkeleton variant="link" className="px-0">
                  Passwort vergessen?
                </ButtonSkeleton>
              </div>
            )}
          </div>
        )}
      </StandaloneFields>
      <StandaloneActions>
        <ButtonSkeleton size="form-submit" className="w-full">
          {entrySubmit[page]}
        </ButtonSkeleton>
      </StandaloneActions>
      {password && (
        <StandaloneFormFooter>
          <Skeleton className="mx-auto h-5 w-48" />
        </StandaloneFormFooter>
      )}
    </StandaloneForm>
  );
}

/** A standalone form that still loads: its title and its lead hold their own words unseen, so they wrap alike. */
export function StandaloneFormSkeleton({
  title,
  lead,
  children,
}: {
  title: string;
  lead: string;
  children: ReactNode;
}) {
  return (
    <StandaloneForm
      title={
        <div aria-hidden="true">
          <StandaloneTitle>
            <WordsPlaceholder>{title}</WordsPlaceholder>
          </StandaloneTitle>
        </div>
      }
      description={<WordsPlaceholder>{lead}</WordsPlaceholder>}
    >
      {children}
    </StandaloneForm>
  );
}

/** The onboarding start: the head, the two choices, the hint and the way to delete the account. */
export function OnboardingChoiceSkeleton() {
  return (
    <OnboardingColumn head={START_HEAD} loading>
      <div className="grid gap-4 md:grid-cols-2">
        {[START_CHOICES.create, START_CHOICES.join].map(({ title, text, action }) => (
          <div key={title} className="flex flex-col gap-4 rounded-lg bg-panel p-4">
            <div className="flex-1 space-y-2">
              <Skeleton className="h-5 w-48" />
              <p className="text-sm">
                <WordsPlaceholder>{text}</WordsPlaceholder>
              </p>
            </div>
            <ButtonSkeleton className="w-full">{action}</ButtonSkeleton>
          </div>
        ))}
      </div>
      <div className="flex flex-col items-center gap-8 pt-2 text-center text-sm">
        <p>
          <WordsPlaceholder>{START_HINT}</WordsPlaceholder>
        </p>
        <ButtonSkeleton variant="ghost" size="sm">
          <Trash2 />
          Konto löschen
        </ButtonSkeleton>
      </div>
    </OnboardingColumn>
  );
}

/** The prestart page: the head and the section with the person's own onboarding tasks. */
export function PrestartTasksSkeleton() {
  return (
    <PrestartColumn loading>
      <PersonnelOwnActionsSkeleton />
    </PrestartColumn>
  );
}
