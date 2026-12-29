import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { RetryBanner } from '@/components/retry-banner';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { StatusPill, type PillState } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { VisitList, VisitSection } from '@/components/visit-section';
import {
  CREATE_REPORT,
  LIST_FAILED,
  OPEN_REPORT,
  reportView,
  titleOf,
  UNREADABLE_TITLE,
} from '@/report-messages';
import { refreshReports, useReports } from '@/session/phone-session';
import { decisionStop, WAITING_HERE } from '@/decision-messages';
import { EMPTY, EVIDENCE, EVIDENCE_NEXT_STEP, evidenceKind, evidenceStatus } from '@/visit-messages';
import { evidenceFamily } from '@/visit-states';

/** One Arbeitsnachweis in a list: its title, what it is about, and where it stands. */
export function ReportRow({
  title,
  about,
  state,
  status,
}: {
  title: string;
  about: string | null;
  state: PillState;
  status: string | null;
}) {
  return (
    <View style={styles.lines}>
      <Text>{title}</Text>
      {about ? (
        <Text size="hint" tone="quiet">
          {about}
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
  const { reports, failed, sending, waiting } = useReports();
  const here = (reports ?? []).filter((report) => report.jobId === jobId);
  const decisions = waiting.filter((row) => row.jobId === jobId);
  const pending = decisions.length > 0;
  const stopped = decisions.map(decisionStop).find(Boolean);
  const listed = evidence !== null && evidence.items.length > 0;
  if (!pending && !evidence && here.length === 0 && !failed) return null;
  return (
    <VisitSection title={EVIDENCE}>
      {failed && <RetryBanner tone="error" message={LIST_FAILED} retry={refreshReports} />}
      {here.length > 0 && (
        <VisitList
          list={{ items: here.map((report) => ({ ...report, id: report.reportId })), overflow: false }}
          row={(report) => {
            const { state, label } = reportView(report, sending);
            return (
              <ReportRow
                title={report.form ? titleOf(report.form.texts.title) : UNREADABLE_TITLE}
                about={report.form && evidenceKind(report.form.kind)}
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
            <ReportRow
              title={title}
              about={evidenceKind(kind)}
              state={evidenceFamily(status)}
              status={evidenceStatus(status)}
            />
          )}
        />
      )}
      {pending && <Text tone={stopped ? 'danger' : 'default'}>{stopped ?? WAITING_HERE}</Text>}
      {reports && !pending && !failed && !listed && here.length === 0 && (
        <EmptyState {...EMPTY.evidence} {...(takesNew && { nextStep: EVIDENCE_NEXT_STEP })} />
      )}
      {(pending || (takesNew && !failed) || here.length > 0) && (
        <View style={styles.pill}>
          <Button
            variant="outline"
            label={pending || here.length > 0 ? OPEN_REPORT : CREATE_REPORT}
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
