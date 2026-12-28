'use client';

import type { ReactNode } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './tabs';

/** Keep each draft above its DialogTabPanel so a tab change only unmounts its controls. */
export function DialogTabs<Value extends string>({
  items,
  value,
  onChange,
  pending,
  children,
}: {
  items: readonly { value: Value; label: string }[];
  value: NoInfer<Value>;
  onChange: (value: Value) => void;
  pending: boolean;
  children: ReactNode;
}) {
  return (
    <Tabs
      data-pattern="page-tabs"
      value={value}
      onValueChange={(next) => {
        if (pending) return;
        const tab = items.find((item) => item.value === next);
        if (tab) onChange(tab.value);
      }}
      className="min-h-0 flex-1 gap-4"
    >
      <TabsList data-pattern-region="strip">
        {items.map((item) => (
          <TabsTrigger key={item.value} disabled={pending} value={item.value}>
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
      {children}
    </Tabs>
  );
}

export function DialogTabPanel({ value, children }: { value: string; children: ReactNode }) {
  return (
    <TabsContent data-pattern-region="panel" value={value} className="flex min-h-0 flex-1 flex-col">
      {children}
    </TabsContent>
  );
}
