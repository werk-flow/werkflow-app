import { VERSION } from '@/decision-messages';
import { View } from 'react-native';
import { Heading, Text } from '@/components/ui/text';
import type { Review } from '@/customer-decisions/decisions';
import { reportFacts } from '@/customer-decisions/facts';
import { ATTACHMENTS, ATTACHMENT_ROLE, versionNumber } from '@/comparison-messages';
import { ReportAttachment } from '@/components/report-photos';
import { LINES, PHOTOS } from '@/report-messages';

export function CustomerReport({ draft }: { draft: Review['draft'] }) {
  const facts = reportFacts(draft);
  const kind = facts.get('kind')?.value;
  facts.delete('kind');
  facts.delete('title');
  return (
    <>
      <Heading size="page">{draft.title}</Heading>
      <Text weight="medium">
        {kind} · {'revisionNumber' in draft ? versionNumber(draft.revisionNumber) : VERSION}
      </Text>
      {Array.from(facts, ([key, { label, value }]) => (
        <View key={key}>
          {key.startsWith('line') ? (
            key === 'line0' && <Heading size="section">{LINES}</Heading>
          ) : (
            <Text size="hint" tone="quiet">
              {label}
            </Text>
          )}
          <Text>{value}</Text>
        </View>
      ))}
      {'photos' in draft
        ? draft.photos.length > 0 && (
            <>
              <Heading size="section">{PHOTOS}</Heading>
              {draft.photos.map(({ documentId, linkId }, index) => (
                <ReportAttachment key={linkId} id={documentId} position={index + 1} />
              ))}
            </>
          )
        : draft.attachments.length > 0 && (
            <>
              <Heading size="section">{ATTACHMENTS}</Heading>
              {draft.attachments.map(({ documentId, name, kind }) => (
                <Text key={documentId + kind}>
                  {name} · {ATTACHMENT_ROLE[kind]}
                </Text>
              ))}
            </>
          )}
    </>
  );
}
