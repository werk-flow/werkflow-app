import { CreateRequestDialog } from '@/components/anfragen/create-request-dialog';
import { REQUEST_LIST } from '@/components/anfragen/request-list-copy';
import { PageActionButton, PageActionProvider } from '@/components/shared/page-action';
import { BannerProvider } from '@/components/ui/banner';
import type { CreateClientRequestInput } from '@/lib/requests/actions';
import type { ClientRequestResult } from '@/lib/requests/types';
import { unexpectedRead } from './background-read-boundaries';
import { contractRequest } from './contract-request';
import { holdWrite } from './held-write-boundary';

declare global {
  interface Window {
    /** Answers the number suggestion the capture dialog reads when it opens. */
    uiContractSuggestNumber?: (requestNumber: string) => void;
  }
}

/** The dialog's only read, the number suggestion, stays open until the spec answers it. */
export function readRequestCaptureContract(kind: string, input: unknown): Promise<unknown> {
  if (kind !== 'next-request-number') return unexpectedRead(kind, input);
  return new Promise((resolve) => {
    window.uiContractSuggestNumber = (requestNumber) => resolve({ success: true, requestNumber });
  });
}

// The capture dialog's save waits at the write gate with its summary, number
// and attempt key. The answer `lost` drops the response as a broken connection
// does: the save may have landed, and the dialog never hears of it.
export async function createClientRequest(
  input: CreateClientRequestInput,
  attemptKey?: string,
): Promise<ClientRequestResult> {
  const refusal = await holdWrite('createClientRequest', {
    summary: input.summary,
    requestNumber: input.requestNumber,
    attemptKey,
  });
  if (refusal === 'lost') throw new Error('The response was lost.');
  if (refusal !== null) return { success: false, error: refusal };
  return {
    success: true,
    request: contractRequest('contract-request-captured', input.summary, 'offen').request,
  };
}

/** A saved capture opens its request; the contract stays on the fixture page. */
export function useRouter(): { push: (path: string) => void; refresh: () => void } {
  return { push: () => undefined, refresh: () => undefined };
}

export function RequestCaptureContractFixture(): React.JSX.Element {
  return (
    <BannerProvider>
      <main>
        <h1>Komponentenverträge</h1>
        <PageActionProvider>
          <PageActionButton>{REQUEST_LIST.create}</PageActionButton>
          <CreateRequestDialog assignees={[]} currentUserId="contract-user" />
        </PageActionProvider>
      </main>
    </BannerProvider>
  );
}
