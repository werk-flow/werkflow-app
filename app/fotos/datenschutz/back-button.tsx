'use client';

import { Button } from '@/components/ui/button';

/**
 * Back to the step the customer came from: the router kept it with everything typed and every photo. A tab that was
 * opened with this page has no such step, so it opens the link's first one.
 */
function goBack(): void {
  if (window.history.length > 1) window.history.back();
  else window.location.replace(`/fotos${window.location.hash}`);
}

export function BackToPhotoLinkButton() {
  return (
    <Button variant="outline" size="form-submit" onClick={goBack}>
      Zurück
    </Button>
  );
}
