import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Banner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { openJobOnWeb } from '@/components/web-pages';

/** The way to a job in the browser, which says so when the phone opens none. */
export function JobOnWeb({
  label,
  jobNumber,
  flush = false,
}: {
  label: string;
  jobNumber: string | null;
  /** The link's words stand under the edge of what is above, and its touch reaches beyond. */
  flush?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  return (
    <View style={styles.way}>
      {error && <Banner tone="error" message={error} />}
      <View style={[styles.link, flush && styles.flush]}>
        <Button variant="link" label={label} onPress={() => void openJobOnWeb(jobNumber).then(setError)} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  way: { gap: 8 },
  link: { alignItems: 'flex-start' },
  flush: { marginLeft: -8 },
});
