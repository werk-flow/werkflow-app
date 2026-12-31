// The lazy sections of the time area under the page's own error view, with downloads that need a signal.
import { Component, useState, type ReactElement, type ReactNode } from 'react';
import AppPageError from '@/app/(app)/error';
import {
  CorrectionTimelineSection,
  EntryHistory,
  PendingApprovals,
  TimeCorrectionRequests,
  VacationApprovals,
} from '@/components/zeiterfassung/zeiterfassung-lazy-sections';

const sections: Record<string, ReactElement> = {
  Urlaubsanträge: <VacationApprovals plansWork />,
  Freigaben: (
    <PendingApprovals organizationId="organization" isAdmin currentUserRole="admin" currentUserId="worker" />
  ),
  Zeitkorrekturen: <TimeCorrectionRequests organizationId="organization" mode="history" />,
  Verlauf: <EntryHistory organizationId="organization" />,
  Zeitachse: (
    <CorrectionTimelineSection
      handleRef={{ current: null }}
      organizationId="organization"
      dateIso={null}
      enabled
      initialTimes={undefined}
      showErrors={false}
      closedPeriods={[]}
      onSpanChange={() => undefined}
    />
  ),
};

/** Next's boundary around a page: it shows `error.tsx`, and its retry mounts the page again. */
class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override render(): ReactNode {
    return this.state.failed ? (
      <AppPageError retry={() => this.setState({ failed: false })} />
    ) : (
      this.props.children
    );
  }
}

export function LazySectionContractFixture(): ReactElement {
  const [shown, setShown] = useState<string | null>(null);
  return (
    <main>
      <h1>Komponentenverträge</h1>
      {Object.keys(sections).map((name) => (
        <button key={name} type="button" onClick={() => setShown(name)}>
          {name}
        </button>
      ))}
      <PageBoundary>{shown && sections[shown]}</PageBoundary>
    </main>
  );
}
