import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { MaterialForm } from '@/components/material-form';
import { MaterialPicker } from '@/components/material-picker';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Heading } from '@/components/ui/text';
import { targetOf, type BookingParams } from '@/material/choices';
import { materialLines } from '@/material/lines';
import { BACK_TO_VISIT, LINE_NOT_FOUND } from '@/material-messages';
import { useMaterial, usePack, useSessionState } from '@/session/phone-session';
import { jobNumberLabel } from '@/visit-messages';

/** The form starts at its top, wherever the list was scrolled to: each is a page of its own. */
function Page({ children }: { children: ReactNode }) {
  return (
    <Screen testID="screen-material">
      <View style={styles.page}>{children}</View>
    </Screen>
  );
}

function Booking({ params }: { params: BookingParams }) {
  const router = useRouter();
  const { jobId } = params;
  const { pack, noAnswer } = usePack(jobId);
  const { bookings } = useMaterial();
  const session = useSessionState();
  const offline = (session.status === 'signedIn' && session.check === 'offline') || noAnswer === 'offline';
  const lines = materialLines(pack, bookings, jobId);
  // Fixed when the screen opens: an answer that comes meanwhile changes no form somebody fills in.
  const [target, setTarget] = useState(() => targetOf(params, pack, lines));
  const back = () => router.dismissTo({ pathname: '/einsatz/[jobId]', params: { jobId } });
  if (target)
    return (
      <Page key="form">
        <MaterialForm target={target} offline={offline} onSaved={back} />
      </Page>
    );
  const picks = params.lineId === undefined && params.replaces === undefined;
  return (
    <Page key="picker">
      {picks && pack ? (
        <MaterialPicker
          lines={lines}
          offline={offline}
          onPick={(pick) =>
            setTarget({
              ...pick,
              jobId,
              jobLabel: jobNumberLabel(pack.job.jobNumber),
              action: 'take',
              lineId: pick.line?.id ?? null,
              replaces: null,
            })
          }
        />
      ) : (
        <>
          <Heading size="page">{LINE_NOT_FOUND}</Heading>
          <Button variant="outline" label={BACK_TO_VISIT} onPress={back} />
        </>
      )}
    </Page>
  );
}

/** Books material on an Einsatz: a step of a line, a refused booking anew, or a take of a further article. */
export default function MaterialScreen() {
  return <Booking params={useLocalSearchParams<BookingParams>()} />;
}

const styles = StyleSheet.create({ page: { gap: 16, padding: 16 } });
