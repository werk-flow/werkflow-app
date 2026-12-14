'use client';

import { Store } from 'lucide-react';
import { useState } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { EmptyState } from '@/components/ui/empty-state';
import { Field } from '@/components/ui/field';
import { SectionError } from '@/components/ui/section-error';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Skeleton } from '@/components/ui/skeleton';
import { TextLink } from '@/components/ui/text-link';
import { useClientRead } from '@/hooks/use-client-read';
import { readInBackground } from '@/lib/data/background-read-client';
import type { PurchaseOrderTarget } from '@/lib/inventory/order-schemas';
import { focusFirstInvalidField } from '@/lib/ui/field-validation';
import { OrderTargetFields, TARGET_REQUIRED } from './order-target-fields';
import { canAdminister } from '@/lib/org/can-administer';

// „Im Shop bestellen“ (werk-flow/werkflow-planning#904, design section 2 on
// #736). A native form posts the wholesaler and the target to /api/ids/shop in
// a new window, which then opens the shop: the window opens in the click's own
// frame, so no popup blocker stops it, and it is the click's feedback. The
// login never reaches this page. Only wholesalers with a stored login are
// offered; with none, the dialog says so and only an Admin gets the way to
// set one up.

type Target = { kind: PurchaseOrderTarget['kind']; id: string };
type Location = { id: string; name: string; isActive: boolean };

const SETTINGS_PATH = '/einstellungen/grosshaendler';
const WHOLESALER_FIELD = 'ids-shop-wholesaler';

export function IdsShopDialog({
  open,
  onOpenChange,
  target,
  locations = [],
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The job or project the basket is for; without, the dialog asks for a job, project or Lager. */
  target?: Target | undefined;
  locations?: readonly Location[] | undefined;
}) {
  const { activeOrgId, activeOrg } = useOrganization();
  const choices = useClientRead({
    read: (signal) => readInBackground('shop-choices', { organizationId: activeOrgId ?? '' }, signal),
    deps: [activeOrgId],
    enabled: open,
    failureMessage: 'Die Großhändler konnten nicht geladen werden.',
  });
  const connected = choices.data?.wholesalers.filter((wholesaler) => wholesaler.connected) ?? null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Im Shop bestellen</DialogTitle>
          <DialogDescription>
            Der Shop deines Großhändlers öffnet sich in einem neuen Fenster. Den Warenkorb schickst du von
            dort an WerkFlow zurück.
          </DialogDescription>
        </DialogHeader>
        {choices.failure ? (
          <DialogBody>
            <SectionError failure={choices.failure} />
          </DialogBody>
        ) : connected === null ? (
          <DialogBody className="space-y-3" aria-busy="true">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-9 w-full" />
          </DialogBody>
        ) : connected.length === 0 ? (
          <NoConnection
            isAdmin={activeOrg ? canAdminister(activeOrg.role) : false}
            onClose={() => onOpenChange(false)}
          />
        ) : (
          <ShopForm
            wholesalers={connected}
            target={target}
            locations={locations}
            onOpened={() => onOpenChange(false)}
            onCancel={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function NoConnection({ isAdmin, onClose }: { isAdmin: boolean; onClose: () => void }) {
  return (
    <>
      <DialogBody>
        <EmptyState
          icon={Store}
          title="Kein Großhandelszugang eingerichtet"
          reason="Ohne gespeicherten Login öffnet sich hier kein Shop."
          // Only an Admin manages wholesaler logins; Büro learns who does.
          {...(isAdmin
            ? { action: <TextLink href={SETTINGS_PATH}>Einstellungen → Großhändler</TextLink> }
            : {
                nextStep:
                  'Ein Admin richtet den Zugang zu deinem Großhändler unter Einstellungen → Großhändler ein.',
              })}
        />
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Schließen
        </Button>
        <Button type="button" disabled>
          Im Shop bestellen
        </Button>
      </DialogFooter>
    </>
  );
}

function WholesalerField({
  wholesalers,
  value,
  onChange,
  error,
}: {
  wholesalers: ReadonlyArray<{ key: string; name: string }>;
  value: string;
  onChange: (key: string) => void;
  error: string | undefined;
}) {
  return (
    <Field label="Großhändler" htmlFor={WHOLESALER_FIELD} required error={error}>
      <SearchableSelect
        id={WHOLESALER_FIELD}
        options={wholesalers.map((wholesaler) => ({ value: wholesaler.key, label: wholesaler.name }))}
        value={value}
        onChange={onChange}
        placeholder="Großhändler wählen"
        searchPlaceholder="Großhändler suchen …"
        emptyMessage="Kein Großhändler gefunden."
      />
    </Field>
  );
}

function ShopForm({
  wholesalers,
  target,
  locations,
  onOpened,
  onCancel,
}: {
  wholesalers: ReadonlyArray<{ key: string; name: string }>;
  target: Target | undefined;
  locations: readonly Location[];
  onOpened: () => void;
  onCancel: () => void;
}) {
  const [wholesalerKey, setWholesalerKey] = useState(() =>
    wholesalers.length === 1 ? (wholesalers[0]?.key ?? '') : '',
  );
  const [targetKind, setTargetKindState] = useState<Target['kind']>(target?.kind ?? 'job');
  const [targetId, setTargetId] = useState(target?.id ?? '');
  const [attempted, setAttempted] = useState(false);
  const errors: Record<string, string | undefined> = {
    [WHOLESALER_FIELD]: wholesalerKey ? undefined : 'Wähle den Großhändler.',
    'ids-shop-target': targetId ? undefined : TARGET_REQUIRED[targetKind],
  };
  const setTargetKind = (kind: Target['kind']) => {
    setTargetKindState(kind);
    setTargetId('');
  };

  // A complete form posts natively into the new window, then the dialog closes.
  // Closing unmounts the form, and a browser drops the submission of a form
  // no longer in the page, so it submits itself first, still inside the click.
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setAttempted(true);
    if (focusFirstInvalidField(errors)) return;
    event.currentTarget.submit();
    onOpened();
  };

  return (
    <form
      method="post"
      action="/api/ids/shop"
      target="_blank"
      onSubmit={submit}
      noValidate
      className="contents"
    >
      <input type="hidden" name="wholesalerKey" value={wholesalerKey} />
      <input type="hidden" name="targetKind" value={targetKind} />
      <input type="hidden" name="targetId" value={targetId} />
      <DialogBody className="space-y-4">
        <WholesalerField
          wholesalers={wholesalers}
          value={wholesalerKey}
          onChange={setWholesalerKey}
          error={attempted ? errors[WHOLESALER_FIELD] : undefined}
        />
        {!target && (
          <OrderTargetFields
            idPrefix="ids-shop"
            label="Bestellen für"
            kind={targetKind}
            onKindChange={setTargetKind}
            targetId={targetId}
            onTargetChange={setTargetId}
            locations={locations}
            disabled={false}
            error={attempted ? errors['ids-shop-target'] : undefined}
          />
        )}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancel}>
          Abbrechen
        </Button>
        <Button type="submit">Shop öffnen</Button>
      </DialogFooter>
    </form>
  );
}
