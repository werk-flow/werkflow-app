import type { ReactElement } from 'react';

import { ErrorText } from '@/components/ui/error-text';
import { Marker } from '@/components/ui/marker';

/**
 * One key per button group. The busy state and the feedback line are scoped
 * to the operation so only the clicked button spins and the message appears
 * where the click happened, not at the foot of a long page.
 */
export type HandoverOperation = 'draft' | 'preview' | 'release' | 'withdraw' | 'correction' | 'document';
export type HandoverFeedback = {
  operation: HandoverOperation;
  tone: 'success' | 'error';
  message: string;
  /** The call failed without an answer, so only the page's next state tells what the server did. */
  unanswered?: boolean;
};

export function FeedbackText({ feedback }: { feedback: HandoverFeedback | null }): ReactElement | null {
  if (!feedback) return null;
  if (feedback.tone === 'error') return <ErrorText>{feedback.message}</ErrorText>;
  return (
    <p role="status" className="text-sm text-success-text">
      {feedback.message}
    </p>
  );
}

/** Saved contents that changed since: the next save drops them. */
export function StaleSourceNotice({ count }: { count: number }): ReactElement | null {
  // Hidden while empty: every saved content is current.
  if (count === 0) return null;
  return (
    <Marker name="review" wrap>
      {count === 1
        ? 'Eine gespeicherte Quelle ist nicht mehr aktuell und wird beim nächsten Speichern entfernt.'
        : `${count} gespeicherte Quellen sind nicht mehr aktuell und werden beim nächsten Speichern entfernt.`}
    </Marker>
  );
}
