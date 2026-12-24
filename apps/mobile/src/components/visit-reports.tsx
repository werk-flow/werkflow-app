import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusPill, type PillState } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { VisitList, VisitSection } from '@/components/visit-section';
import { CREATE_REPORT, OPEN_REPORT, reportView, titleOf, UNREADABLE_TITLE } from '@/report-messages';
import { useReports } from '@/session/phone-session';
import { EMPTY, EVIDENCE, EVIDENCE_NEXT_STEP, evidenceKind, evidenceStatus } from '@/visit-messages';
import { evidenceFamily } from '@/visit-states';

function Row({
  title,
  kind,
  state,
  status,
}: {
  title: string;
  kind: string | null;
  state: PillState;
  status: string | null;
}) {
  return (
    <View style={styles.lines}>
      <Text>{title}</Text>
      {kind ? (
        <Text size="hint" tone="quiet">
          {kind}
        </Text>
      ) : null}
      {status ? (
        <View style={styles.pill}>
          <StatusPill state={state} label={status} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * The Arbeitsnachweise of an Einsatz: what still lies on this phone, then what the server has. While
 * one of this job lies here the button leads to it, so nobody writes a second one by mistake.
 */
export function VisitReports({
  jobId,
  evidence,
  takesNew = false,
}: {
  jobId: string;
  /** The server's list; null without a work pack. Then the section stands only for what lies here. */
  evidence: FieldWorkPack['evidence'] | null;
  takesNew?: boolean;
}) {
  const router = useRouter();
  const { reports, failed, sending } = useReports();
  const here = (reports ?? []).filter((report) => report.jobId === jobId);
  const listed = evidence !== null && evidence.items.length > 0;
  if (!evidence && here.length === 0) return null;
  return (
    <VisitSection title={EVIDENCE}>
      {here.length > 0 && (
        <VisitList
          list={{ items: here.map((report) => ({ ...report, id: report.reportId })), overflow: false }}
          row={(report) => {
            const { state, label } = reportView(report, sending);
            return (
              <Row
                title={report.form ? titleOf(report.form.texts.title) : UNREADABLE_TITLE}
                kind={report.form && evidenceKind(report.form.kind)}
                state={state}
                status={label}
              />
            );
          }}
        />
      )}
      {listed && (
        <VisitList
          list={evidence}
          row={({ title, kind, status }) => (
            <Row
              title={title}
              kind={evidenceKind(kind)}
              state={evidenceFamily(status)}
              status={evidenceStatus(status)}
            />
          )}
        />
      )}
      {!listed && here.length === 0 && (
        <EmptyState {...EMPTY.evidence} {...(takesNew && { nextStep: EVIDENCE_NEXT_STEP })} />
      )}
      {(takesNew || here.length > 0) && (
        <View style={styles.pill}>
          <Button
            variant="outline"
            label={here.length > 0 ? OPEN_REPORT : CREATE_REPORT}
            // Until the phone's store answered, nobody knows which of the two it is.
            busy={!reports && !failed}
            onPress={() => router.navigate(`/einsatz/arbeitsnachweis/${jobId}`)}
          />
        </View>
      )}
    </VisitSection>
  );
}

const styles = StyleSheet.create({
  lines: { gap: 4 },
  pill: { flexDirection: 'row' },
});
