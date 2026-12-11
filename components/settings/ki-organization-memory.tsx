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
import { SectionTitle } from '@/components/shared/section-title';
import { StaleRegion } from '@/components/shared/stale-region';
import { Button } from '@/components/ui/button';
import { ErrorText } from '@/components/ui/error-text';
import { useRouterRefresh } from '@/components/ui/refresh-button';
import { useBusyIds } from '@/hooks/use-busy-id';
import { useDeadlineRefresh } from '@/hooks/use-business-day-refresh';
import { useSettleOnChange } from '@/hooks/use-settle-on-change';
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
// to a kept version. Plain registry parts only; its UI is redone in the overhaul.

const REVIEW_FAILED = 'Der Vorschlag konnte nicht entschieden werden. Versuch es noch einmal.';
const REVIEW_FAILURES = {
  proposal_gone: 'Dieser Vorschlag ist schon entschieden oder abgelaufen.',
  ai_disabled: `${AI_PRODUCT_NAME} ist ausgeschaltet. Schalte sie ein, um den Vorschlag zu übernehmen, oder lehne ihn ab.`,
  memory_changed: 'Diese Zeile steht nicht mehr im Text. Lehne den Vorschlag ab.',
  memory_too_large: 'Der Text würde zu lang. Entferne zuerst eine Zeile oder lehne den Vorschlag ab.',
  not_authorized: 'Nur Admin und Büro entscheiden über Vorschläge.',
  update_failed: REVIEW_FAILED,
};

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

/** The waiting proposals, soonest expiry first, each with its diff and the two decisions. */
function Proposals({
  organizationId,
  proposals,
}: {
  organizationId: string;
  proposals: OrganizationMemoryProposal[];
}): React.JSX.Element {
  const settle = useSettleOnChange(proposals);
  const busy = useBusyIds<string>();
  const [failure, setFailure] = useState<string | null>(null);

  async function decide(proposalId: string, approve: boolean): Promise<void> {
    const result = await busy.run(`${proposalId}:${approve}`, async () => {
      const since = settle.markChange();
      const decided = await decideOrganizationMemoryProposal({ organizationId, proposalId, approve }).catch(
        (): DecideMemoryProposalResult => ({ success: false, error: 'update_failed' }),
      );
      if (decided.success) await settle(since);
      return decided;
    });
    setFailure(result.success ? null : describeFailure(result.error, REVIEW_FAILURES, REVIEW_FAILED));
  }

  return (
    <section aria-labelledby="ki-wissen-vorschlaege" className="space-y-3">
      <SectionTitle as="h2" id="ki-wissen-vorschlaege">
        Vorschläge von {AI_PRODUCT_NAME}
      </SectionTitle>
      {proposals.length === 0 ? (
        <p className="text-sm text-muted-foreground">Gerade wartet kein Vorschlag.</p>
      ) : (
        <ol className="space-y-3">
          {proposals.map((proposal) => (
            <li key={proposal.id} className="space-y-2 rounded-lg border bg-card p-3">
              <p className="text-sm text-muted-foreground">
                {ORGANIZATION_DOCUMENT_LABELS[proposal.document]} · wartet bis{' '}
                {formatBerlinDateTime(proposal.expiresAt)}
              </p>
              {proposal.alt !== null && (
                <p className="text-sm break-words whitespace-pre-wrap">
                  <span className="font-medium">Entfällt: </span>
                  {proposal.alt}
                </p>
              )}
              {proposal.neu !== null && (
                <p className="text-sm break-words whitespace-pre-wrap">
                  <span className="font-medium">Neu: </span>
                  {proposal.neu}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  pending={busy.isBusy(`${proposal.id}:false`)}
                  onClick={() => void decide(proposal.id, false)}
                >
                  Ablehnen
                </Button>
                <Button
                  size="sm"
                  pending={busy.isBusy(`${proposal.id}:true`)}
                  onClick={() => void decide(proposal.id, true)}
                >
                  Übernehmen
                </Button>
              </div>
            </li>
          ))}
        </ol>
      )}
      <ErrorText>{failure}</ErrorText>
    </section>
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
    <section className="space-y-6">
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
    </section>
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
  const [shown, setShown] = useState(memory);
  if (memory && memory !== shown) setShown(memory);
  const { refresh } = useRouterRefresh();
  // A proposal, a review and a save each change the document's row, which the page follows. An
  // expiry writes no row: the page reads again when the soonest proposal expires.
  const expiries = (shown?.proposals ?? []).map((proposal) => Date.parse(proposal.expiresAt));
  useDeadlineRefresh(expiries.length > 0 ? Math.min(...expiries) : null, refresh);
  return (
    <div className="space-y-8">
      <LiveRouteRefresh tables={MEMORY_LIVE_TABLES} />
      {shown ? (
        <StaleRegion stale={memory === null} onRetry={async () => refresh()} className="space-y-8">
          <p className="text-sm text-muted-foreground">
            Das weiß {AI_PRODUCT_NAME} über euren Betrieb, in jedem Chat und für alle. Nur Admin und Büro
            sehen und ändern es. Ein Vorschlag von {AI_PRODUCT_NAME} gilt erst, wenn ihn jemand von euch
            übernimmt.
          </p>
          <Proposals organizationId={organizationId} proposals={shown.proposals} />
          {ORGANIZATION_DOCUMENTS.map((document) => (
            <DocumentNote
              key={document}
              organizationId={organizationId}
              document={document}
              note={shown.documents[document]}
            />
          ))}
        </StaleRegion>
      ) : (
        <RegionLoadError title="Das Wissen des Betriebs konnte nicht geladen werden">
          Es ist gerade nicht erreichbar. Versuch es in einem Moment noch einmal.
        </RegionLoadError>
      )}
    </div>
  );
}
