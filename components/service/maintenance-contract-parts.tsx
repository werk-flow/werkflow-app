import Link from 'next/link';
import { MapPin, Phone, UserRound } from 'lucide-react';

import { FactLine } from '@/components/shared/fact-line';
import { COMPACT_FIELDS } from '@/components/shared/metadata-value-row';
import { RecordBody } from '@/components/shared/record-rows';
import { SectionTitle } from '@/components/shared/section-title';
import { StaleRegion } from '@/components/shared/stale-region';
import { StatusPill } from '@/components/ui/badge';
import { ListRow } from '@/components/ui/list-row';
import { Marker } from '@/components/ui/marker';
import { Skeleton } from '@/components/ui/skeleton';
import { TextLink } from '@/components/ui/text-link';
import {
  groupContractPlans,
  type MaintenanceContractDetail,
  type MaintenanceContractPlanPage,
} from '@/lib/maintenance/contract-page';
import { isMaintenanceDueOverdue } from '@/lib/maintenance/overdue';
import { MAINTENANCE_PLAN_STATUS_LABELS } from '@/lib/maintenance/types';
import { maintenancePlanSearchHref } from '@/lib/maintenance/workspace-page';
import { caseContactLinks } from '@/lib/service-cases/contact-links';
import type { SiteContact } from '@/lib/service-cases/site-contact';
import { formatGermanDate } from '@/lib/utils';

/** The notice and the retry below the header when the contract itself could not be read again. */
export function ContractStaleNotice({ onRetry }: { onRetry: () => Promise<unknown> }) {
  return (
    <div className="mt-3">
      <StaleRegion stale onRetry={onRetry}>
        {null}
      </StaleRegion>
    </div>
  );
}

export function ContractCustomer({ coverage }: Pick<MaintenanceContractDetail, 'coverage'>) {
  return (
    <TextLink href={`/kunden/${coverage.clientId}`} className="font-semibold wrap-anywhere">
      {coverage.clientName}
    </TextLink>
  );
}

/** The one site of the contract, its address and its own contact. Each link hides on its own. */
export function ContractSite({ name, site, stale }: { name: string; site: SiteContact; stale: boolean }) {
  const { phone, route } = caseContactLinks(site, stale);
  return (
    <div className="space-y-1">
      <FactLine icon={MapPin}>
        {name}
        <br />
        {route ? <TextLink href={route}>{site.siteAddress}</TextLink> : site.siteAddress}
      </FactLine>
      {site.contactName && (
        <FactLine icon={UserRound} name="Ansprechpartner">
          {site.contactName}
        </FactLine>
      )}
      {site.contactPhone && (
        <FactLine icon={Phone} name="Telefon">
          {phone ? <TextLink href={phone}>{site.contactPhone}</TextLink> : site.contactPhone}
        </FactLine>
      )}
    </div>
  );
}

/**
 * The contract's numbers and dates. `MetadataFacts` gives a label 96 px, which breaks „Vertragsnummer“ and
 * „Kündigungsfrist“ inside the word.
 */
export function ContractFacts({
  facts,
  loading = false,
}: {
  facts: readonly { label: string; value: string }[];
  loading?: boolean;
}) {
  return (
    <dl className={COMPACT_FIELDS}>
      {facts.map(({ label, value }) => (
        <div
          key={label}
          className="grid min-w-0 gap-3"
          style={{ gridTemplateColumns: '116px minmax(0, 1fr)' }}
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd>{loading ? <Skeleton className="mt-1 h-3 w-3/4" /> : value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Free text as the office wrote it, line breaks included. */
export function ContractText({ children }: { children: string | null }) {
  return <p className="text-sm whitespace-pre-wrap wrap-anywhere">{children || 'Nicht erfasst'}</p>;
}

function ContractPlanRow({
  plan,
  today,
}: {
  plan: MaintenanceContractPlanPage['plans'][number];
  today: string;
}) {
  const overdue =
    plan.nextDueDate && isMaintenanceDueOverdue({ dueDate: plan.nextDueDate, status: 'open' }, today);
  return (
    <ListRow asChild interactive variant="record" className="block">
      <Link href={maintenancePlanSearchHref(plan.planNumber)}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold">{plan.planNumber}</span>
          <StatusPill domain="maintenancePlan" state={plan.archivedAt ? 'archived' : plan.status}>
            {plan.archivedAt ? 'Archiviert' : MAINTENANCE_PLAN_STATUS_LABELS[plan.status]}
          </StatusPill>
        </div>
        <p className="mt-0.5 text-sm wrap-anywhere">
          {plan.equipment.map((item) => `${item.equipmentNumber} · ${item.name}`).join(', ') ||
            'Anlagen nicht erfasst'}
        </p>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="text-muted-foreground">
            {plan.intervalMonths === 1 ? 'Jeden Monat' : `Alle ${plan.intervalMonths} Monate`}
          </span>
          <span className="text-muted-foreground">
            Nächste Fälligkeit: {formatGermanDate(plan.nextDueDate, { empty: 'Nicht festgelegt' })}
          </span>
          {overdue && <Marker name="overdue">Überfällig</Marker>}
        </div>
      </Link>
    </ListRow>
  );
}

export function ContractPlanGroups({ plans, today }: Pick<MaintenanceContractPlanPage, 'plans' | 'today'>) {
  return (
    <RecordBody>
      {groupContractPlans(plans).map((group) => (
        <section key={group.siteId} aria-label={`Einsatzort ${group.siteName}`}>
          <SectionTitle fact>
            {/* The heading font holds 600 alone; this label is medium. */}
            <span style={{ fontFamily: 'var(--font-sans)' }}>{group.siteName}</span>
          </SectionTitle>
          <div className="divide-y">
            {group.plans.map((plan) => (
              <ContractPlanRow key={plan.id} plan={plan} today={today} />
            ))}
          </div>
        </section>
      ))}
    </RecordBody>
  );
}
