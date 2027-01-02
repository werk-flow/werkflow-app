import { z } from '@/lib/zod';
import { answerReads } from './background-read-boundaries';

// The previews beside the customer and the invoice list: each read waits until the spec answers it.

declare global {
  interface Window {
    previewReadContract: {
      /** The id each read asked for, in order. */
      requests: string[];
      answer: (index: number, result: unknown) => void;
    };
  }
}

const pending: ((result: unknown) => void)[] = [];
window.previewReadContract = {
  requests: [],
  answer(index, result) {
    const settle = pending[index];
    if (!settle) throw new Error(`no pending preview read ${index}`);
    settle(result);
  },
};

function hold(id: string): Promise<unknown> {
  window.previewReadContract.requests.push(id);
  return new Promise((resolve) => pending.push(resolve));
}

answerReads({
  'customer-preview': (input) => hold(z.object({ clientId: z.string() }).parse(input).clientId),
  'invoice-preview': (input) => hold(z.object({ invoiceId: z.string() }).parse(input).invoiceId),
});
