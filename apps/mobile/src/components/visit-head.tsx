import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { contactCustomerLine } from '@werkflow/domain/contact-customer-line';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Icon, type SymbolName } from '@/components/ui/icon';
import { StatusPill } from '@/components/ui/status-pill';
import { Heading, Text } from '@/components/ui/text';
import { VisitWays } from '@/components/visit-ways';
import { ACCESS, executionWord, HIGH_PRIORITY, jobNumberLabel, NO_ADDRESS } from '@/visit-messages';
import { executionFamily } from '@/visit-states';

/** What both the day and the work pack say about a job. */
export type VisitJob = Pick<
  FieldWorkPack['job'],
  | 'jobNumber'
  | 'title'
  | 'customerName'
  | 'customerPhone'
  | 'siteName'
  | 'siteAddress'
  | 'accessNotes'
  | 'contactName'
  | 'contactRole'
  | 'contactPhone'
>;

function Fact({ symbol, children }: { symbol: SymbolName; children: ReactNode }) {
  return (
    <View style={styles.fact}>
      <Icon symbol={symbol} size={18} role="muted-foreground" />
      <View style={styles.words}>{children}</View>
    </View>
  );
}

/** Where the job is, how to get in and whom to ask for. */
function Facts({ job }: { job: VisitJob }) {
  const { siteName, siteAddress, accessNotes, contactName, contactRole, customerName } = job;
  // A private customer is usually their own contact, and stands under the title already.
  const namesAnother = contactName && (!customerName || contactCustomerLine(contactName, customerName));
  return (
    <View style={styles.facts}>
      <Fact symbol="map-pin">
        {siteName ? <Text selectable>{siteName}</Text> : null}
        <Text selectable tone={siteAddress ? 'default' : 'quiet'}>
          {siteAddress ?? NO_ADDRESS}
        </Text>
      </Fact>
      {accessNotes ? (
        <Fact symbol="key-round">
          <Text selectable>{`${ACCESS} ${accessNotes}`}</Text>
        </Fact>
      ) : null}
      {contactName && (namesAnother || contactRole) ? (
        <Fact symbol="user-round">
          <Text selectable>{contactName}</Text>
          {contactRole ? (
            <Text size="hint" tone="quiet">
              {contactRole}
            </Text>
          ) : null}
        </Fact>
      ) : null}
    </View>
  );
}

/** The top of an Einsatz: its state and time, what it is, for whom, and how to get there. */
export function VisitHead({
  job,
  when,
  executionState,
  highPriority,
}: {
  job: VisitJob;
  when: string;
  /** Null while only the day is known, which does not say it. */
  executionState: string | null;
  highPriority: boolean;
}) {
  return (
    <>
      <View style={styles.state}>
        {executionState !== null ? (
          <StatusPill state={executionFamily(executionState)} label={executionWord(executionState)} />
        ) : null}
        <Text>{when}</Text>
        {highPriority ? (
          <View style={styles.priority}>
            <Icon symbol="chevrons-up" size={16} role="foreground" />
            <Text size="hint" weight="semibold">
              {HIGH_PRIORITY}
            </Text>
          </View>
        ) : null}
      </View>
      <View style={styles.title}>
        <Heading size="page">{job.title}</Heading>
        <Text tone="quiet">
          {[job.customerName, jobNumberLabel(job.jobNumber)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Facts job={job} />
      <VisitWays visit={job} />
    </>
  );
}

const styles = StyleSheet.create({
  state: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  priority: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  title: { gap: 4 },
  facts: { gap: 8 },
  fact: { flexDirection: 'row', gap: 8 },
  words: { flex: 1 },
});
