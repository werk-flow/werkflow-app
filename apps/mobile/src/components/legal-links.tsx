import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/button';
import { openPage } from '@/components/ways-out';

const IMPRESSUM_URL = 'https://www.werk-flow.app/impressum';
const DATENSCHUTZ_URL = 'https://www.werk-flow.app/datenschutz';

/** The website's legal pages, which open in the browser. */
export function LegalLinks() {
  return (
    <View style={styles.links}>
      <Button variant="link" label="Impressum" onPress={() => openPage(IMPRESSUM_URL)} />
      <Button variant="link" label="Datenschutz" onPress={() => openPage(DATENSCHUTZ_URL)} />
    </View>
  );
}

const styles = StyleSheet.create({
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
});
