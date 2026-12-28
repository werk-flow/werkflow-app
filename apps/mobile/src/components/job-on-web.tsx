import { useState } from 'react';
import { View } from 'react-native';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { openJobOnWeb } from '@/components/web-pages';

/** The way to a job in the browser, which says so when the phone opens none. */
export function JobOnWeb({ label, jobNumber }: { label: string; jobNumber: string | null }) {
  const [error, setError] = useState<string | null>(null);
  return (
    <View style={{ alignItems: 'flex-start', gap: 8 }}>
      {error && <Banner tone="error" message={error} />}
      <Button variant="link" label={label} onPress={() => void openJobOnWeb(jobNumber).then(setError)} />
    </View>
  );
}
