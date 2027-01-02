import 'server-only';

import type { OutgoingMessage } from './send-message';

const kept = new Map<string, OutgoingMessage>();

/** In local and CI processes the first payload for a delivery wins. */
export const messageOutbox = {
  keep(message: OutgoingMessage): OutgoingMessage {
    const earlier = kept.get(message.deliveryId);
    if (earlier) return earlier;
    kept.set(message.deliveryId, message);
    return message;
  },
  messages(): ReadonlyMap<string, OutgoingMessage> {
    return kept;
  },
};
