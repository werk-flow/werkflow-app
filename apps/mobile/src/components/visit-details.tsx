import type { FieldWorkPack } from '@werkflow/contracts/work-pack';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Facts } from '@/components/facts';
import { Banner } from '@/components/ui/banner';
import { CheckMark } from '@/components/ui/check-mark';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { StatusPill } from '@/components/ui/status-pill';
import { Text } from '@/components/ui/text';
import { ListCut, VisitList, VisitSection } from '@/components/visit-section';
import { openDocument } from '@/session/phone-session';
import type { DocumentFailure } from '@/store/documents';
import {
  BLOCKERS,
  blockerWords,
  DOCUMENT_FAILURES,
  DOCUMENTS,
  DOCUMENTS_NEED_SIGNAL,
  doneCount,
  EMPTY,
  EVIDENCE,
  evidenceKind,
  evidenceStatus,
  GOAL,
  instructionDetails,
  INSTRUCTIONS,
  instructionState,
  MATERIAL,
  materialFacts,
  NO_PROJECT,
  PROJECT,
  REFERENCE,
  SOURCE_NUMBER,
} from '@/visit-messages';
import { evidenceFamily } from '@/visit-states';

type List<Name extends 'blockers' | 'instructions' | 'evidence' | 'documents' | 'materialLines'> =
  FieldWorkPack[Name];

function Hint({ children }: { children: string }) {
  return (
    <Text size="hint" tone="quiet">
      {children}
    </Text>
  );
}

function BlockerRow({ blocker }: { blocker: List<'blockers'>['items'][number] }) {
  const { title, details, review } = blockerWords(blocker);
  return (
    <View style={styles.lines}>
      <View style={styles.pill}>
        <StatusPill state={blocker.kind === 'parking' ? 'parked' : 'problem'} label={title} />
      </View>
      <Text>{details}</Text>
      <Hint>{review}</Hint>
    </View>
  );
}

function InstructionRow({ item }: { item: List<'instructions'>['items'][number] }) {
  const details = instructionDetails(item);
  const spoken = [instructionState(item.isCompleted), item.content, item.notes, details];
  return (
    // One stop for a screen reader, which cannot see the box.
    <View accessible accessibilityLabel={spoken.filter(Boolean).join(', ')} style={styles.item}>
      <CheckMark checked={item.isCompleted} />
      <View style={styles.words}>
        <Text tone={item.isCompleted ? 'quiet' : 'default'}>{item.content}</Text>
        {item.notes ? <Hint>{item.notes}</Hint> : null}
        {details ? <Hint>{details}</Hint> : null}
      </View>
    </View>
  );
}

function EvidenceRow({ item }: { item: List<'evidence'>['items'][number] }) {
  const kind = evidenceKind(item.kind);
  const status = evidenceStatus(item.status);
  return (
    <View style={styles.lines}>
      <Text>{item.title}</Text>
      {kind ? <Hint>{kind}</Hint> : null}
      {status ? (
        <View style={styles.pill}>
          <StatusPill state={evidenceFamily(item.status)} label={status} />
        </View>
      ) : null}
    </View>
  );
}

function MaterialRow({ line }: { line: List<'materialLines'>['items'][number] }) {
  return (
    <View style={styles.lines}>
      <Text>{line.name}</Text>
      {materialFacts(line).map((fact) => (
        <Hint key={fact}>{fact}</Hint>
      ))}
    </View>
  );
}

/** The job's documents. With signal each one opens in the browser; without, their names say what there is. */
function Documents({
  jobId,
  documents,
  offline,
}: {
  jobId: string;
  documents: List<'documents'>;
  offline: boolean;
}) {
  const [opening, setOpening] = useState<readonly string[]>([]);
  const [failure, setFailure] = useState<DocumentFailure | null>(null);
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    return () => void (shown.current = false);
  }, []);
  const open = async (id: string) => {
    setOpening((ids) => [...ids, id]);
    setFailure(null);
    const failed = await openDocument(jobId, id, () => shown.current);
    // Another document may still be opening, or may have failed meanwhile.
    if (failed) setFailure(failed);
    setOpening((ids) => ids.filter((other) => other !== id));
  };
  if (documents.items.length === 0)
    return (
      <VisitSection title={DOCUMENTS}>
        <EmptyState {...EMPTY.documents} />
      </VisitSection>
    );
  if (offline)
    return (
      <VisitSection title={DOCUMENTS}>
        <Hint>{DOCUMENTS_NEED_SIGNAL}</Hint>
        <VisitList list={documents} row={({ name }) => <Text>{name}</Text>} />
      </VisitSection>
    );
  return (
    <VisitSection title={DOCUMENTS}>
      {failure ? (
        <Banner tone={failure === 'failed' ? 'error' : 'info'} message={DOCUMENT_FAILURES[failure]} />
      ) : null}
      <View style={styles.wholeWidth}>
        {documents.items.map(({ id, name }) => (
          <ListRow key={id} label={name} busy={opening.includes(id)} onPress={() => void open(id)} />
        ))}
      </View>
      <ListCut overflow={documents.overflow} />
    </VisitSection>
  );
}

/** Everything of the work pack below its head, in the order of the web's work pack. */
export function VisitDetails({ pack, offline }: { pack: FieldWorkPack; offline: boolean }) {
  const { job, blockers, instructions, evidence, documents, materialLines } = pack;
  const project: [string, string][] = job.project
    ? [[PROJECT, `${job.project.name} · ${job.project.projectNumber}`]]
    : [];
  const source: [string, string][] = job.sourceNumber ? [[SOURCE_NUMBER, job.sourceNumber]] : [];
  return (
    <>
      {blockers.items.length > 0 ? (
        <VisitSection title={BLOCKERS}>
          <VisitList list={blockers} row={(item) => <BlockerRow blocker={item} />} />
        </VisitSection>
      ) : null}
      <VisitSection
        title={INSTRUCTIONS}
        count={
          instructions.items.length > 0 && !instructions.overflow ? doneCount(instructions.items) : undefined
        }
      >
        {instructions.items.length === 0 ? (
          <EmptyState {...EMPTY.instructions} />
        ) : (
          <VisitList list={instructions} row={(item) => <InstructionRow item={item} />} />
        )}
      </VisitSection>
      <VisitSection title={EVIDENCE}>
        {evidence.items.length === 0 ? (
          <EmptyState {...EMPTY.evidence} />
        ) : (
          <VisitList list={evidence} row={(item) => <EvidenceRow item={item} />} />
        )}
      </VisitSection>
      <Documents jobId={job.id} documents={documents} offline={offline} />
      <VisitSection title={MATERIAL}>
        {materialLines.items.length === 0 ? (
          <EmptyState {...EMPTY.material} />
        ) : (
          <VisitList list={materialLines} row={(line) => <MaterialRow line={line} />} />
        )}
      </VisitSection>
      <VisitSection title={REFERENCE}>
        <Facts rows={[...source, ...project]} />
        {job.project ? null : <Text tone="quiet">{NO_PROJECT}</Text>}
      </VisitSection>
    </>
  );
}

/** What the customer wants done. */
export function VisitGoal({ goal }: { goal: string }) {
  return (
    <VisitSection title={GOAL}>
      <Text selectable>{goal}</Text>
    </VisitSection>
  );
}

const styles = StyleSheet.create({
  lines: { gap: 4 },
  pill: { flexDirection: 'row' },
  item: { flexDirection: 'row', gap: 12 },
  words: { flex: 1, gap: 2 },
  // A row that takes a tap spans the screen, over the page's edges.
  wholeWidth: { marginHorizontal: -16 },
});
