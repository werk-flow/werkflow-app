import { RegionLoadError } from '@/components/shared/region-load-error';
import type { ActionResult } from '@/lib/action-result';
import { skontoTermText, type SkontoTier } from '@/lib/offers/skonto-tiers';

/**
 * A work's agreed „Skonto für Anzahlung“ as its page read it
 * (readWorkSkontoTerms in lib/offers/reads.ts): the tiers, none included, or
 * orders that agreed different tiers, or a failed read.
 */
export type WorkSkontoTermsState = readonly SkontoTier[] | 'conflict' | 'failed';

/** The state of the reader's answer: its tiers, the conflict of the work's orders, or any other failure. */
export function workSkontoTermsState(result: ActionResult<{ tiers: SkontoTier[] }>): WorkSkontoTermsState {
  if (result.success) return result.tiers;
  return result.error === 'skonto_terms_conflict' ? 'conflict' : 'failed';
}

/** „Skonto für Anzahlung“ in one line, as the offer prints it, or that none was agreed. */
export function SkontoTermsLine({ tiers }: { tiers: readonly SkontoTier[] }) {
  return <p>{tiers.length === 0 ? 'Ohne Skonto für Anzahlung' : skontoTermText(tiers)}</p>;
}

/**
 * The work's agreed „Skonto für Anzahlung“ beside its Auftragsumfang, for
 * Admin and Büro: the tiers the Schlussrechnung reads. When the work's
 * orders disagree, the reader gives it none, so the office learns it here.
 */
export function WorkSkontoTerms({ terms }: { terms: WorkSkontoTermsState }) {
  if (terms === 'failed') {
    return (
      <RegionLoadError title="Das Skonto für Anzahlung konnte nicht geladen werden">
        Versuche es in einem Moment erneut.
      </RegionLoadError>
    );
  }
  if (terms === 'conflict') {
    return (
      <p className="text-sm text-muted-foreground">
        Die angenommenen Angebote nennen unterschiedliches Skonto für Anzahlung. Kläre mit dem Kunden, welches
        gilt.
      </p>
    );
  }
  return (
    <div className="text-sm">
      <SkontoTermsLine tiers={terms} />
    </div>
  );
}
