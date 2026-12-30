import { ListRow } from '@/components/ui/list-row';
import { OMD_FAILURE_REASONS, type OmdPartOutcome, type OmdStop } from '@/lib/inventory/omd-schemas';

import { ImportRowsSection } from './inventory-import-outcomes';

const STOP_MESSAGES: Readonly<Record<OmdStop, string>> = {
  access_denied: OMD_FAILURE_REASONS.access_denied,
  throttled: OMD_FAILURE_REASONS.throttled,
  timeout: 'Der Großhandel hat mehrmals nicht geantwortet.',
};

/** Why a fetch stopped before its last article. */
export function OmdStopNote({ stopped }: { stopped: OmdStop | null }) {
  if (!stopped) return null;
  return (
    <p className="text-sm text-warning-text">
      {STOP_MESSAGES[stopped]} Die weiteren Artikel wurden nicht abgefragt; ihre Preise bleiben unverändert.
    </p>
  );
}

/** The articles a fetch asked for and the wholesaler refused, each with its reason. */
export function OmdRefusedArticles({ refused }: { refused: OmdPartOutcome['refused'] }) {
  // Hidden while empty: the wholesaler answered for every article.
  if (refused.length === 0) return null;
  return (
    <ImportRowsSection
      title="Artikel ohne neuen Preis"
      rows={refused}
      rowKey={(row) => row.articleNumber}
      renderRow={(row) => (
        <ListRow variant="record" rowId={`omd-refused-${row.articleNumber}`}>
          <p className="text-xs text-muted-foreground">Nr. {row.articleNumber}</p>
          <p className="text-sm text-destructive">{row.reason}</p>
        </ListRow>
      )}
    />
  );
}
