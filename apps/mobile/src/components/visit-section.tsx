import type { ReactNode, Ref } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { Heading, Text } from '@/components/ui/text';
import { LIST_CUT } from '@/visit-messages';

/** One part of an Einsatz under its heading, which may count what the part holds. */
export function VisitSection({
  ref,
  title,
  count,
  children,
}: {
  ref?: Ref<ViewInstance>;
  title: string;
  count?: string | undefined;
  children: ReactNode;
}) {
  return (
    <View ref={ref} collapsable={!ref} style={styles.section}>
      <View style={styles.heading}>
        <Heading size="section">{title}</Heading>
        {count ? (
          <Text size="hint" tone="quiet">
            {count}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

/** Under a list the server cut. */
export function ListCut({ overflow }: { overflow: boolean }) {
  if (!overflow) return null;
  return (
    <Text size="hint" tone="quiet">
      {LIST_CUT}
    </Text>
  );
}

/** The rows of a list with a line between them. */
export function VisitList<Item extends { id: string }>({
  list: { items, overflow },
  row,
}: {
  list: { items: Item[]; overflow: boolean };
  row: (item: Item) => ReactNode;
}) {
  return (
    <View>
      {items.map((item, index) => (
        <View key={item.id} className={index > 0 ? 'border-t border-border' : ''} style={styles.row}>
          {row(item)}
        </View>
      ))}
      <ListCut overflow={overflow} />
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  row: { paddingVertical: 10 },
});
