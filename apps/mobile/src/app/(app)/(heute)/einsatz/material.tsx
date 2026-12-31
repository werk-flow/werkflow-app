import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { STORAGE_FAILED } from '@/clock-messages';
import { RetryBanner } from '@/components/retry-banner';
import { SkeletonLine } from '@/components/ui/skeleton';
import { MaterialForm } from '@/components/material-form';
import { MaterialPicker } from '@/components/material-picker';
import { Button } from '@/components/ui/button';
import { Screen } from '@/components/ui/screen';
import { Heading } from '@/components/ui/text';
import { targetOf, type BookingParams } from '@/material/choices';
import { materialLines } from '@/material/lines';
import { BACK_TO_VISIT, LINE_NOT_FOUND } from '@/material-messages';
import {
  refreshMaterial,
  reloadPack,
  useMaterial,
  useMe,
  usePack,
  useSessionState,
} from '@/session/phone-session';
import { takesWork } from '@/visit-states';
import { jobNumberLabel, PACK_FAILED } from '@/visit-messages';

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
  const { pack, noAnswer, loading } = usePack(jobId);
  const { bookings, read } = useMaterial();
  const session = useSessionState();
  const offline = (session.status === 'signedIn' && session.check === 'offline') || noAnswer === 'offline';
  const lines = materialLines(pack, bookings, jobId);
  // Wait for the first matching line, then keep the form fixed through subsequent refreshes.
  const [target, setTarget] = useState<ReturnType<typeof targetOf>>(null);
  if (!target && pack && read === 'ready') {
    const found = targetOf(params, pack, lines);
    if (found) setTarget(found);
  }
  const back = () => router.dismissTo({ pathname: '/einsatz/[jobId]', params: { jobId } });
  const bookable = pack && takesWork(pack.executionState);
  if (target && bookable)
    return (
      <Page key="form">
        <MaterialForm target={target} offline={offline} onSaved={back} />
      </Page>
    );
  if (read === 'failed')
    return (
      <Page>
        <RetryBanner tone="error" message={STORAGE_FAILED} retry={refreshMaterial} />
      </Page>
    );
  if (read === 'loading' || (!pack && loading))
    return (
      <Page>
        <SkeletonLine share={0.6} />
      </Page>
    );
  if (!pack && noAnswer === 'failed')
    return (
      <Page>
        <RetryBanner tone="error" message={PACK_FAILED} retry={() => reloadPack(jobId)} />
      </Page>
    );
  const picks = params.lineId === undefined && params.replaces === undefined;
  return (
    <Page key="picker">
      {picks && bookable ? (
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
  const params = useLocalSearchParams<BookingParams>();
  const me = useMe();
  return (
    <Booking
      key={`${me?.userId} ${me?.organizationId} ${params.jobId} ${params.lineId} ${params.action} ${params.replaces}`}
      params={params}
    />
  );
}

const styles = StyleSheet.create({ page: { gap: 16, padding: 16 } });
