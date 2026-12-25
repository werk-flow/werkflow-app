'use client';

import type { ReactElement } from 'react';
import { RegionContent, type RegionState } from '@/components/shared/section';
import { PageTabLabel, type PageTabLabelProps } from '@/components/ui/page-tab-label';
import { TabStripSkeleton } from '@/components/ui/tab-strip-skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

type PageTab<Value extends string> = PageTabLabelProps & { value: Value };

export type PageTabsProps<Value extends string> = {
  label: string;
  viewSwitch?: boolean;
  /** Leave a view out of both the strip and its arrow-key order when it lives elsewhere. */
  omit?: NoInfer<Value>;
  items: readonly PageTab<Value>[];
  /** Counts that change while the page is open, beside the fixed list of views. */
  counts?: Readonly<Partial<Record<NoInfer<Value>, number>>>;
} & (
  | { loading: true }
  | {
      loading?: false;
      value: NoInfer<Value>;
      onChange: (value: Value) => void;
      /** Omit for a filter that changes the list outside the strip. */
      panel?: RegionState;
    }
);

/** Filter a list or switch a panel, keeping the active tab and keyboard focus in view. */
export function PageTabs<Value extends string>(props: PageTabsProps<Value>): ReactElement {
  const { label, omit, counts } = props;
  const items = props.items
    .filter((item) => item.value !== omit)
    .map((item) => {
      const count = counts?.[item.value];
      return count === undefined ? item : { ...item, count };
    });
  if (props.loading) {
    return (
      <div data-pattern="page-tabs" aria-busy="true">
        <TabStripSkeleton items={items} viewSwitch={Boolean(props.viewSwitch)} />
      </div>
    );
  }
  const { panel } = props;
  return (
    <Tabs
      data-pattern="page-tabs"
      className="min-w-0 gap-4"
      panels={panel !== undefined}
      value={props.value}
      onValueChange={(value) => {
        const tab = items.find((item) => item.value === value);
        if (tab) props.onChange(tab.value);
      }}
    >
      <TabsList viewSwitch={Boolean(props.viewSwitch)} data-pattern-region="strip" aria-label={label}>
        {items.map((item) => (
          <TabsTrigger key={item.value} value={item.value}>
            <PageTabLabel {...item} />
          </TabsTrigger>
        ))}
      </TabsList>
      {panel &&
        items.map(({ value }) => (
          <TabsContent
            key={value}
            data-pattern-region={value === props.value ? 'panel' : undefined}
            value={value}
          >
            {value === props.value && <RegionContent state={panel} />}
          </TabsContent>
        ))}
    </Tabs>
  );
}
