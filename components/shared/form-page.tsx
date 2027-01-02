'use client';

import type { ComponentProps, ReactNode } from 'react';
import { PageHeader } from '@/components/shared/page-header';
import { AREA_COLUMN, PageBody, PageShell } from '@/components/shared/page-shell';
import { StaleRegion } from '@/components/shared/stale-region';
import { Separator } from '@/components/ui/separator';
import { FormBody, FormGroupBody, type FormGroupProps, type Header } from './form-body';

function FormPage({ header, children }: { header: Header; children: ReactNode }) {
  return (
    <PageShell pattern="form">
      <PageHeader
        // Without a way back the title starts the line, as on a list.
        pattern={header.back ? 'form' : 'list-page'}
        {...(header.back ? { breadcrumbs: [header.back] } : { nav: header.nav })}
        {...(header.eyebrow && { eyebrow: header.eyebrow })}
        title={header.title}
        subtitle={header.description}
      />
      <PageBody className="md:px-8 2xl:px-10">
        {header.back ? (
          <div className="max-w-4xl">{children}</div>
        ) : (
          <div style={AREA_COLUMN}>{children}</div>
        )}
      </PageBody>
    </PageShell>
  );
}

/** Only a page can have a failed refresh. Dialogs import the body directly. */
export function FormLayout(props: ComponentProps<typeof FormBody>) {
  const form = <FormBody {...props} />;
  if (!props.header) return form;
  const read = props.state.kind === 'ready' ? props.state.stale : undefined;
  return (
    <FormPage header={props.header}>
      <StaleRegion stale={false} onRetry={async () => undefined} {...read}>
        {form}
      </StaleRegion>
    </FormPage>
  );
}

/** The page of `FormGroupsLayout` for groups that each hold a state of their own (`FormGroup`). */
export function FormGroupsPage({ header, children }: { header: Header; children: ReactNode }) {
  return (
    <FormPage header={header}>
      <div data-pattern-region="fields">{children}</div>
    </FormPage>
  );
}

/** One group of a page, below its line. `covered`: an earlier group shows the notice of the read they share. */
export function FormGroup({
  first,
  covered = false,
  ...group
}: ComponentProps<typeof FormGroupBody> & { first: boolean; covered?: boolean }) {
  const { stale: read } = group;
  return (
    <>
      {!first && <Separator className="not-first:mt-7.5" />}
      <div id={group.id} data-slot="form-group" className="min-w-0 not-first:mt-7.5">
        {/* Keep the wrapper mounted across failed refreshes so the draft survives. */}
        <StaleRegion
          stale={read?.stale ?? false}
          onRetry={read?.onRetry ?? (async () => undefined)}
          {...(covered && { notice: null })}
          // Below its notice the group keeps a section's distance.
          className="not-first:mt-7.5"
        >
          <FormGroupBody {...group} />
        </StaleRegion>
      </div>
    </>
  );
}

/**
 * A page of forms that save on their own, one below the other. `primary` names the form a visitor comes
 * for: it alone has the filled button, and without it the page has none.
 */
export function FormGroupsLayout<const Id extends string>({
  header,
  groups,
  primary,
  stale,
  children,
}: {
  header: Header;
  groups: readonly FormGroupProps<Id>[];
  primary?: NoInfer<Id>;
  /**
   * The failed refresh of one read behind several groups: one notice holds them all, or with `through` the
   * groups up to that one. Pass it while the read is fine too, so the drafts survive the failure.
   */
  stale?: NonNullable<FormGroupProps['stale']> & { through?: NoInfer<Id> };
  /** What the page shows below its forms and nobody fills in here. It has a read of its own. */
  children?: ReactNode;
}) {
  const last = stale?.through ? groups.findIndex((group) => group.id === stale.through) : groups.length - 1;
  return (
    <FormGroupsPage header={header}>
      {groups.map((group, index) => {
        const shared = stale?.stale && index <= last ? stale : undefined;
        return (
          <FormGroup
            key={group.id}
            {...group}
            first={index === 0}
            stale={shared ?? group.stale}
            // The first group shows the notice for all the shared read holds.
            covered={Boolean(shared) && index > 0}
            primary={group.id === primary}
          />
        );
      })}
      {children && (
        <>
          <Separator className="not-first:mt-7.5" />
          <div className="min-w-0 not-first:mt-7.5">{children}</div>
        </>
      )}
    </FormGroupsPage>
  );
}
