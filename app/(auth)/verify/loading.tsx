import {
  CODE_ACTION,
  CODE_HELP,
  CODE_LABEL,
  CODE_RESEND_QUESTION,
  CODE_TITLE,
  codeLead,
  codeResendWait,
} from '@/components/auth/entry-words';
import { StandaloneFormSkeleton } from '@/components/loading-states/standalone-skeletons';
import { WordsPlaceholder } from '@/components/onboarding/words-placeholder';
import { StandaloneActions, StandaloneFields } from '@/components/shared/standalone-form';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';

export default function VerifyLoading() {
  return (
    <StandaloneFormSkeleton title={CODE_TITLE} lead={codeLead('max***@beispiel.de')}>
      <StandaloneFields>
        <div className="grid gap-1.5">
          <div className="text-action leading-normal">
            <WordsPlaceholder>{CODE_LABEL}</WordsPlaceholder>
          </div>
          <div className="flex min-w-0 gap-1.5 md:gap-2.5">
            {[0, 1, 2, 3, 4, 5].map((slot) => (
              <Skeleton key={slot} className="size-11 md:size-12" />
            ))}
          </div>
          <div className="text-xs leading-normal">
            <WordsPlaceholder>{CODE_HELP}</WordsPlaceholder>
          </div>
        </div>
      </StandaloneFields>
      <StandaloneActions>
        <ButtonSkeleton size="form-submit" className="w-full">
          {CODE_ACTION}
        </ButtonSkeleton>
      </StandaloneActions>
      <div className="mt-4 flex min-h-11 items-center justify-center text-sm md:min-h-9">
        <WordsPlaceholder>{`${CODE_RESEND_QUESTION} ${codeResendWait(60)}`}</WordsPlaceholder>
      </div>
    </StandaloneFormSkeleton>
  );
}
