import 'server-only';

import { logError } from '@/lib/logging';
import { z } from '@/lib/zod';
import { messageOutbox } from './send-message-outbox';

export const messageChannel = z.enum(['sms', 'whatsapp']);
export type OutgoingMessage = {
  deliveryId: string;
  channel: z.output<typeof messageChannel>;
  from: string;
  to: string;
  text: string;
};
type SendResult =
  | { status: 'accepted'; messageId: string; outcome: 'sent' | 'delivered' | 'failed' }
  | { status: 'refused'; code: 'message_not_configured' | 'message_refused' }
  | { status: 'unknown'; code: 'no_answer' };

// Bundesnetzagentur drama numbers. The database clock finishes a delayed delivery.
function simulate(message: OutgoingMessage): SendResult {
  const messageId = 'simulated-' + message.deliveryId;
  switch (message.to) {
    case '+491713920001':
      return { status: 'accepted', messageId, outcome: 'sent' };
    case '+491713920002':
      return { status: 'refused', code: 'message_refused' };
    case '+491713920003':
      return { status: 'accepted', messageId, outcome: 'failed' };
    case '+491713920004':
      return { status: 'unknown', code: 'no_answer' };
    default:
      return { status: 'accepted', messageId, outcome: 'delivered' };
  }
}

/** Local and CI keep messages in memory. Only preview simulates on a hosted server. */
export function sendMessage(
  message: OutgoingMessage,
  environment: string | undefined = process.env.VERCEL_ENV,
): SendResult {
  if (environment && environment !== 'preview') {
    logError('sendMessage: unavailable', 'message_not_configured');
    return { status: 'refused', code: 'message_not_configured' };
  }
  const result = simulate(environment ? message : messageOutbox.keep(message));
  if (result.status !== 'accepted') logError('sendMessage: no acceptance', result.code);
  else if (result.outcome === 'failed') logError('sendMessage: delivery failed', 'delivery_failed');
  return result;
}
