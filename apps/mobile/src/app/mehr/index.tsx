import { useRouter } from 'expo-router';
import { ListRow } from '@/components/ui/list-row';
import { Screen } from '@/components/ui/screen';

export default function MehrScreen() {
  const router = useRouter();
  return (
    <Screen testID="screen-mehr">
      <ListRow label="Über WerkFlow" onPress={() => router.push('/mehr/ueber')} />
    </Screen>
  );
}
