import { RecordPage } from '@/components/shared/record-page';
import { requestBack } from './request-frame';

/** The page of a request that could not be read: its number when known, what failed and the retry. */
export function RequestLoadFailure({
  number,
  detail,
}: {
  number: string | null | undefined;
  detail: string | undefined;
}) {
  return (
    <RecordPage
      variant="standard"
      back={requestBack}
      number={number || 'Anfrage'}
      state={{
        kind: 'failed',
        message: 'Die Anfrage konnte nicht geladen werden',
        ...(detail && { detail }),
      }}
    />
  );
}
