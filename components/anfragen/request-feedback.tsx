import { RegionLoadError } from '@/components/shared/region-load-error';
import { ErrorText } from '@/components/ui/error-text';
import { InlinePending } from '@/components/ui/inline-pending';
import type { FailedRefresh } from './use-last-request-read';

/** Under the header: a running save, a refused header action, and a refresh that failed. */
export function RequestFeedback({
  failedRefresh,
  isSaving,
  error,
}: {
  failedRefresh: FailedRefresh;
  isSaving: boolean;
  error: string | null;
}) {
  return (
    <>
      <InlinePending active={isSaving} label="Anfrage wird gespeichert" className="mt-2" />
      <ErrorText>{error}</ErrorText>
      {failedRefresh && (
        <RegionLoadError
          className="mt-3"
          title={
            failedRefresh === 'request'
              ? 'Die Anfrage konnte nicht aktualisiert werden'
              : 'Ein Teil der Anfrage konnte nicht aktualisiert werden'
          }
        >
          Du siehst den zuletzt geladenen Stand.
        </RegionLoadError>
      )}
    </>
  );
}
