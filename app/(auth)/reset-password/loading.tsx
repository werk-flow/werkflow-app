import { RESET_CONFIRM_ACTION, RESET_CONFIRM_LEAD, RESET_TITLE } from '@/components/auth/entry-words';
import { StandaloneFormSkeleton } from '@/components/loading-states/standalone-skeletons';
import { StandaloneActions } from '@/components/shared/standalone-form';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';

/** The confirmation: the link in the email opens it with a full load, and its click leads on from there. */
export default function ResetPasswordLoading() {
  return (
    <StandaloneFormSkeleton title={RESET_TITLE} lead={RESET_CONFIRM_LEAD}>
      <StandaloneActions>
        <ButtonSkeleton size="form-submit" className="w-full">
          {RESET_CONFIRM_ACTION}
        </ButtonSkeleton>
      </StandaloneActions>
    </StandaloneFormSkeleton>
  );
}
