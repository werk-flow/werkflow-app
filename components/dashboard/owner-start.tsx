import Link from 'next/link';

import { SECTION_PRESENTATION } from '@/components/aufgaben/aufgaben-task-section';
import { OfficeStartSkeleton } from '@/components/loading-states/office-start-skeleton';
import { SideGroup, SideGroups, SideRow } from '@/components/shared/list-panes';
import { Section, type RegionState } from '@/components/shared/section';
import { StaleRegion } from '@/components/shared/stale-region';
import { OWNER_EXCEPTION_THRESHOLDS, groupOwnerExceptions } from '@/lib/attention/owner-exceptions';
import {
  attentionSectionHref,
  isPersonnelSection,
  type AttentionTaskSection,
  type AttentionTaskSectionKey,
} from '@/lib/attention/task-sections';
import type { AttentionOverview } from '@/lib/attention/types';
import { StartTaskSection, type OfficeStartRead } from './office-start-sections';

type OwnerAttention = Pick<AttentionOverview, 'tasks' | 'businessDate'>;

/** Why a section's tasks reached the owner, where its title alone does not say. */
const SECTION_NOTES: Partial<Record<AttentionTaskSectionKey, string>> = {
  callback: `Seit mehr als ${OWNER_EXCEPTION_THRESHOLDS.callbackOverdueWorkdays} Werktagen überfällig`,
  parkingReview: 'Wiedervorlage verstrichen',
  handover: `Seit mehr als ${OWNER_EXCEPTION_THRESHOLDS.handoverWaitingWorkdays} Werktagen nach Abschluss offen`,
  dueMaintenance: 'Überfällig und noch ohne Wartungsbesuch',
};

/**
 * What needs the owner's decision, from Admin's Aufgaben (rules in
 * `lib/attention/owner-exceptions.ts`), überfällige Wartung included. It
 * shares the read with the office start below it.
 */
export function OwnerStartView({ attention }: { attention: OfficeStartRead<OwnerAttention> }) {
  return (
    <div data-testid="owner-start">
      <Section title="Braucht deine Entscheidung" state={ownerState(attention)} />
    </div>
  );
}

function ownerState(attention: OfficeStartRead<OwnerAttention>): RegionState {
  if (attention.isLoading) return { kind: 'loading', skeleton: <OfficeStartSkeleton /> };
  if (!attention.data) {
    return {
      kind: 'failed',
      message: 'Was deine Entscheidung braucht, konnte nicht geladen werden',
      retry: attention.replace,
    };
  }
  const sections = groupOwnerExceptions(attention.data.tasks, attention.data.businessDate);
  if (sections.length === 0 && !attention.isStale) {
    return {
      kind: 'empty',
      empty: {
        size: 'compact',
        title: 'Keine offenen Entscheidungen.',
        reason: 'Nichts wartet auf dich; neue Ausnahmen erscheinen hier sofort.',
        done: true,
      },
    };
  }
  return {
    kind: 'ready',
    content: (
      <StaleRegion stale={attention.isStale} onRetry={attention.replace}>
        <SideGroups>
          {sections.map((section) =>
            isPersonnelSection(section.key) ? (
              <ApprovalCountSection key={section.key} section={section} />
            ) : (
              <StartTaskSection
                key={section.key}
                section={section}
                testIdPrefix="owner-start"
                note={SECTION_NOTES[section.key]}
                partOfAufgaben
              />
            ),
          )}
        </SideGroups>
      </StaleRegion>
    ),
  };
}

function approvalCountLabel(key: AttentionTaskSectionKey, count: number): string {
  if (key === 'vacation') {
    return count === 1
      ? '1 Urlaubsantrag wartet auf deine Freigabe'
      : `${count} Urlaubsanträge warten auf deine Freigabe`;
  }
  if (key === 'accountDeletion') {
    return count === 1
      ? '1 Kontolöschung wartet auf deine Entscheidung'
      : `${count} Kontolöschungen warten auf deine Entscheidung`;
  }
  return count === 1
    ? '1 Zeitkorrektur wartet auf deine Freigabe'
    : `${count} Zeitkorrekturen warten auf deine Freigabe`;
}

/** Approvals carry personnel data: the owner start shows only how many wait for Admin and opens them in Aufgaben. */
function ApprovalCountSection({ section }: { section: AttentionTaskSection }) {
  const { icon, title, testId } = SECTION_PRESENTATION[section.key];
  const count = section.tasks.length;
  const label = approvalCountLabel(section.key, count);
  return (
    <SideGroup testId={`owner-start-${testId}`} icon={icon} title={title} count={count}>
      <SideRow>
        <Link href={attentionSectionHref(section.key)} aria-label={`${label}: in Aufgaben öffnen`}>
          <p className="text-sm font-medium tabular-nums">{label}</p>
          <p className="text-xs text-muted-foreground">Du bist zuständig · Namen und Daten in Aufgaben</p>
        </Link>
      </SideRow>
    </SideGroup>
  );
}
