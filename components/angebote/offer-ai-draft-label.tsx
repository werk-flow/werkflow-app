import { Sparkles } from 'lucide-react';

import { StatusPill } from '@/components/ui/badge';
import { AI_PRODUCT_NAME } from '@/lib/ai/name';
import type { OfferAiDraftNote } from '@/lib/offers/ai-draft';

/**
 * „KI-Entwurf“ above an offer's content (B20 of werk-flow/werkflow-planning#20):
 * until a person saves the content, and while a free Position has no price.
 */
export function OfferAiDraftLabel({ note }: { note: OfferAiDraftNote }) {
  return (
    <div className="space-y-2 rounded-lg border bg-card p-4 text-sm shadow-xs wrap-anywhere">
      <StatusPill domain="aiDraft" state="draft">
        <Sparkles />
        KI-Entwurf
      </StatusPill>
      <p className="text-muted-foreground">
        {`${AI_PRODUCT_NAME} hat Titel und Positionen entworfen. Prüf sie und speichere, um den Entwurf zu übernehmen.`}
      </p>
      {note.unpriced.length > 0 && (
        <p className="font-medium text-warning-text">
          {`Preis fehlt: ${note.unpriced.join(', ')}. Trag die Preise ein, bevor du das Angebot sendest.`}
        </p>
      )}
    </div>
  );
}
