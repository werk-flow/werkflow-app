import { StyleSheet, View } from 'react-native';
import { SkeletonLine } from '@/components/ui/skeleton';
import { VisitSection } from '@/components/visit-section';
import { DAY_LOADING } from '@/messages';
import { DOCUMENTS, EVIDENCE, INSTRUCTIONS, MATERIAL, OWN_TIME } from '@/visit-messages';

/** The top of an Einsatz while nothing of it is known. */
export function HeadSkeleton() {
  return (
    <View accessible accessibilityLabel={DAY_LOADING} style={styles.head}>
      <SkeletonLine share={0.6} />
      <SkeletonLine share={0.9} />
      <SkeletonLine share={0.5} />
      <SkeletonLine share={0.7} />
      <SkeletonLine share={0.4} />
    </View>
  );
}

/** The parts of an Einsatz while its work pack is on its way: their headings, and lines in place of the rows. */
export function DetailsSkeleton() {
  return (
    <>
      {[OWN_TIME, INSTRUCTIONS, EVIDENCE, DOCUMENTS, MATERIAL].map((title) => (
        <VisitSection key={title} title={title}>
          <View accessible accessibilityLabel={DAY_LOADING} style={styles.rows}>
            <SkeletonLine share={0.8} />
            <SkeletonLine share={0.5} size="hint" />
          </View>
        </VisitSection>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  head: { gap: 12 },
  rows: { gap: 4, paddingVertical: 10 },
});
