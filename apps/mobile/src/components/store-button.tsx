import { useState } from 'react';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { openStorePage } from '@/components/web-pages';
import { UPDATE_APP } from '@/messages';

/** The way to the update: `page` is the app's page in the phone's store. */
export function StoreButton({ page }: { page: string }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <Banner tone="error" message={error} />}
      <Button label={UPDATE_APP} onPress={() => void openStorePage(page).then(setError)} />
    </>
  );
}
