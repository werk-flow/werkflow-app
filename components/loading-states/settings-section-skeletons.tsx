import type { ReactElement } from 'react';

import { NO_WHOLESALERS } from '@/components/settings/no-wholesalers';
import {
  WHOLESALER_ACCESS_FLAG_TEXT,
  WholesalerAccessFlagRow,
  WholesalerAccessFlagsFrame,
} from '@/components/settings/wholesaler-connection-flags';
import {
  secretsNote,
  WHOLESALER_CONNECTION_FIELDS,
  WHOLESALER_CONNECTION_STATE,
  WholesalerConnectionBody,
  WholesalerConnectionFrame,
} from '@/components/settings/wholesaler-connection-parts';
import { StatusPill } from '@/components/ui/badge';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { skeletonProps } from '@/components/ui/skeleton';
import { EmptyStateSkeleton } from './empty-state-skeleton';
import { SettingsFieldSkeleton } from './settings-card-skeleton';

// The settings sections while they load. Each is built from its page's own
// layout parts and fixed words, with a placeholder where data or a control
// comes, so a card that changes changes its skeleton with it.

/** A wholesaler's name while it loads: the length of an ordinary one. */
const WHOLESALER_NAME = 'Großhandel Mustermann';

/**
 * The „Großhändler“ section: one card or row per wholesaler this deployment offers
 * (next.config.ts); where it offers none, the page's empty state. A card shows a login not
 * yet set up, in a deployment that can store secrets.
 */
export function WholesalerSettingsSkeleton({ canEdit }: { canEdit: boolean }): ReactElement {
  const passwordFields = [...(process.env.WERKFLOW_WHOLESALER_PASSWORD_FIELDS ?? '')].map(
    (flag) => flag === '1',
  );
  if (passwordFields.length === 0) return <EmptyStateSkeleton {...NO_WHOLESALERS} />;
  if (!canEdit)
    return (
      <WholesalerAccessFlagsFrame>
        {passwordFields.map((_, index) => (
          <WholesalerAccessFlagRow
            key={index}
            name={<InlineTextSkeleton text={WHOLESALER_NAME} />}
            pill={<AccessPillSkeleton text={WHOLESALER_ACCESS_FLAG_TEXT.no} />}
          />
        ))}
      </WholesalerAccessFlagsFrame>
    );
  return (
    <div className="space-y-6">
      {passwordFields.map((passwordNeeded, index) => (
        <WholesalerConnectionFrame
          key={index}
          title={
            <>
              <InlineTextSkeleton text={WHOLESALER_NAME} />
              <AccessPillSkeleton text={WHOLESALER_CONNECTION_STATE.missing} />
            </>
          }
          description={<InlineTextSkeleton text={secretsNote(passwordNeeded)} />}
        >
          {/* In place of the page's form, so the card's gap falls once, as there. */}
          <div>
            <WholesalerConnectionBody
              fields={
                <>
                  <SettingsFieldSkeleton
                    {...WHOLESALER_CONNECTION_FIELDS.supplier}
                    className="sm:col-span-2"
                  />
                  <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.userName} />
                  <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.customerNumber} />
                  {passwordNeeded && <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.password} />}
                  <SettingsFieldSkeleton {...WHOLESALER_CONNECTION_FIELDS.clientSecret} />
                </>
              }
              footer={<ButtonSkeleton>Zugang speichern</ButtonSkeleton>}
            />
          </div>
        </WholesalerConnectionFrame>
      ))}
    </div>
  );
}

/** Words inside a line of text, unseen, so the placeholder breaks as they do. */
function InlineTextSkeleton({ text }: { text: string }): ReactElement {
  return (
    <span {...skeletonProps()}>
      <span className="invisible">{text}</span>
    </span>
  );
}

/** The access pill itself, unseen, so the placeholder has its glyph, weight and padding. */
function AccessPillSkeleton({ text }: { text: string }): ReactElement {
  return (
    <span {...skeletonProps('flex w-fit shrink-0 rounded-sm')}>
      <span className="invisible flex">
        <StatusPill domain="wholesalerAccess" state="missing">
          {text}
        </StatusPill>
      </span>
    </span>
  );
}
