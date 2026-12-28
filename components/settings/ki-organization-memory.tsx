'use client';

import { useState } from 'react';

import {
  MEMORY_LIVE_TABLES,
  type Note,
  type NoteCopy,
  NoteEditor,
  NoteVersions,
} from '@/components/ki/ki-memory';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { KNOWLEDGE, REVIEW_FAILED, REVIEW_FAILURES } from '@/components/settings/ki-organization-memory-copy';
import { AreaForm, AreaReadGroup } from '@/components/shared/area-form';
import { AreaTextRow } from '@/components/shared/area-text-row';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorText } from '@/components/ui/error-text';
import { useGroupRead } from '@/hooks/use-group-read';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useDeadlineRefresh } from '@/hooks/use-business-day-refresh';
import { useSettleOnChange, type SettleOnChange } from '@/hooks/use-settle-on-change';
import { describeFailure } from '@werkflow/copy/action-messages';
import {
  type DecideMemoryProposalResult,
  decideOrganizationMemoryProposal,
  saveOrganizationMemory,
} from '@/lib/ai/memory/actions';
import {
  ORGANIZATION_DOCUMENT_LABELS,
  ORGANIZATION_DOCUMENTS,
  ORGANIZATION_MEMORY_CAP_BYTES,
  type OrganizationMemoryDocument,
} from '@/lib/ai/memory/note';
import type { OrganizationMemoryPage, OrganizationMemoryProposal } from '@/lib/ai/memory/organization-memory';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import { formatBerlinDateTime } from '@/lib/utils';

// What WerkFlow KI knows about the organization (werk-flow/werkflow-planning#539),
// for Admin and Büro: the changes WerkFlow KI proposed, each taken over or
// rejected with its diff, and both documents, each edited by hand or taken back
// to a kept version.

const copyOf = (document: OrganizationMemoryDocument): NoteCopy => ({
  id: `ki-wissen-${document}`,
  label: ORGANIZATION_DOCUMENT_LABELS[document],
  cap: ORGANIZATION_MEMORY_CAP_BYTES,
  noun: 'Der Text',
  sources: {
    person: 'Von Hand geschrieben',
    revert: 'Zurückgeholt',
    ki: `Von ${AI_PRODUCT_NAME} vorgeschlagen und übernommen`,
  },
});

function Proposal({
  organizationId,
  proposal,
  settle,
  failure,
  setFailure,
}: {
  organizationId: string;
  proposal: OrganizationMemoryProposal;
  settle: SettleOnChange;
  failure: string | null;
  setFailure: (failure: string | null) => void;
}) {
  const busy = useBusyIds<'accept' | 'decline'>();

  async function decide(approve: boolean): Promise<void> {
    setFailure(null);
    const result = await busy.run(approve ? 'accept' : 'decline', async () => {
      const since = settle.markChange();
      const decided = await decideOrganizationMemoryProposal({
        organizationId,
        proposalId: proposal.id,
        approve,
      }).catch((): DecideMemoryProposalResult => ({ success: false, error: 'update_failed' }));
      if (decided.success) await settle(since);
      return decided;
    });
    if (!result.success) setFailure(describeFailure(result.error, REVIEW_FAILURES, REVIEW_FAILED));
  }

  return (
    <AreaTextRow
      meta={`${ORGANIZATION_DOCUMENT_LABELS[proposal.document]} · wartet bis ${formatBerlinDateTime(proposal.expiresAt)}`}
      error={failure}
      actions={
        <>
          <Button
            variant="outline"
            size="sm"
            pending={busy.isBusy('decline')}
            disabled={busy.anyBusy}
            onClick={() => void decide(false)}
          >
            {KNOWLEDGE.decline}
          </Button>
          <Button
            variant="outline"
            size="sm"
            pending={busy.isBusy('accept')}
            disabled={busy.anyBusy}
            onClick={() => void decide(true)}
          >
            {KNOWLEDGE.accept}
          </Button>
        </>
      }
    >
      {proposal.alt !== null && (
        <p>
          <span className="font-medium">Entfällt: </span>
          {proposal.alt}
        </p>
      )}
      {proposal.neu !== null && (
        <p>
          <span className="font-medium">Neu: </span>
          {proposal.neu}
        </p>
      )}
    </AreaTextRow>
  );
}

function Proposals({
  organizationId,
  proposals,
}: {
  organizationId: string;
  proposals: OrganizationMemoryProposal[];
}) {
  const settle = useSettleOnChange(proposals);
  // A refusal can arrive after revalidation has already removed its row.
  const [failures, setFailures] = useState(() => new Map<string, string>());
  const present = (id: string) => proposals.some((proposal) => proposal.id === id);
  const removedFailure = [...failures.keys()].some((id) => !present(id));

  function report(id: string, message: string | null) {
    setFailures((current) => {
      if (message) return new Map(current).set(id, message);
      return new Map([...current].filter(([key]) => key !== id && present(key)));
    });
  }

  return (
    <AreaReadGroup title={KNOWLEDGE.proposals}>
      <ErrorText>{removedFailure && REVIEW_FAILURES.proposal_gone}</ErrorText>
      {proposals.length === 0 ? (
        <EmptyState
          size="compact"
          title="Kein Vorschlag wartet."
          reason="Neue Vorschläge erscheinen hier, bis du über sie entscheidest."
          done
        />
      ) : (
        <ol className="divide-y">
          {proposals.map((proposal) => (
            <Proposal
              key={proposal.id}
              organizationId={organizationId}
              proposal={proposal}
              settle={settle}
              failure={failures.get(proposal.id) ?? null}
              setFailure={(message) => report(proposal.id, message)}
            />
          ))}
        </ol>
      )}
    </AreaReadGroup>
  );
}

/** One document: its text to edit and its kept versions to take back. */
function DocumentNote({
  organizationId,
  document,
  note,
}: {
  organizationId: string;
  document: OrganizationMemoryDocument;
  note: Note;
}): React.JSX.Element {
  const copy = copyOf(document);
  // Inline, so the first-frame convention sees each save reach the editor's own pending state.
  return (
    <>
      <NoteEditor
        note={note}
        onSave={(input) => saveOrganizationMemory({ organizationId, document, ...input })}
        copy={copy}
      />
      {note.versions.length > 0 && (
        <NoteVersions
          note={note}
          onSave={(input) => saveOrganizationMemory({ organizationId, document, ...input })}
          copy={copy}
        />
      )}
    </>
  );
}

/**
 * The page's content. `memory` is null when the route's read failed: before
 * any read that is the region's load error; after one, the last content and
 * the drafts stay, marked as possibly outdated, until a read succeeds again.
 */
export function KiOrganizationMemory({
  organizationId,
  memory,
}: {
  organizationId: string;
  memory: OrganizationMemoryPage | null;
}): React.JSX.Element {
  const { shown, stale } = useGroupRead(memory);
  const { refresh } = useRouterRefresh();
  // A proposal, a review and a save each change the document's row, which the page follows. An
  // expiry writes no row: the page reads again when each proposal expires.
  useDeadlineRefresh(
    (shown?.proposals ?? []).map((proposal) => Date.parse(proposal.expiresAt)),
    refresh,
  );
  return (
    <>
      <LiveRouteRefresh tables={MEMORY_LIVE_TABLES} />
      {shown ? (
        <StaleRegion stale={stale.stale} onRetry={stale.onRetry}>
          <AreaForm description={KNOWLEDGE.intro}>
            <Proposals organizationId={organizationId} proposals={shown.proposals} />
            {ORGANIZATION_DOCUMENTS.map((document) => (
              <DocumentNote
                key={document}
                organizationId={organizationId}
                document={document}
                note={shown.documents[document]}
              />
            ))}
          </AreaForm>
        </StaleRegion>
      ) : (
        <RegionLoadError title={KNOWLEDGE.failed} />
      )}
    </>
  );
}
