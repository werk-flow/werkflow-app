'use client';

import { useRouter } from 'next/navigation';

import { Button } from '@/components/ui/button';

/** Back to the step the customer came from, whose address holds the link. */
export function BackToPhotoLinkButton() {
  const router = useRouter();
  return (
    <Button variant="outline" size="form-submit" onClick={() => router.back()}>
      Zurück
    </Button>
  );
}
