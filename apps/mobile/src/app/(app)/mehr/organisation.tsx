import { useNavigation } from 'expo-router';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { useOrganizationChoice } from '@/components/organization-choice';
import { askBeforeLeaving } from '@/components/questions';
import { ChoiceRow } from '@/components/ui/list-row';
import { Screen } from '@/components/ui/screen';
import { Text } from '@/components/ui/text';
import { chooseOrganization, mayLeaveOrganization, useMe } from '@/session/phone-session';

/** The person's organizations. A tap moves the app to one, as soon as the server has confirmed it. */
export default function OrganisationScreen() {
  const navigation = useNavigation();
  const me = useMe();
  const { busy, failure, select } = useOrganizationChoice({
    current: me?.organizationId,
    choose: async (organizationId) =>
      (await mayLeaveOrganization(askBeforeLeaving('changeOrganization')))
        ? chooseOrganization(organizationId)
        : 'stayed',
    announce: AccessibilityInfo.announceForAccessibility,
    // The person may have gone back already while the server was asked.
    leave: () => navigation.isFocused() && navigation.goBack(),
  });
  return (
    <Screen testID="screen-organisation">
      {failure && (
        <View style={styles.failure}>
          <Text tone="danger">{failure}</Text>
        </View>
      )}
      {me?.memberships.map(({ organizationId, name }) => (
        <ChoiceRow
          key={organizationId}
          label={name}
          selected={organizationId === me.organizationId}
          busy={busy}
          onPress={() => void select(organizationId)}
        />
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({ failure: { paddingHorizontal: 16, paddingTop: 16 } });
