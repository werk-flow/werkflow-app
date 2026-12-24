'use client';

import { Fragment, type ComponentProps, type ReactNode } from 'react';
import { ToolsPlaceholder } from '@/components/shared/record-actions';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { StaleRegion } from '@/components/shared/stale-region';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import { FormBody, FormGroupBody, type FormGroupProps, type FormState, type Header } from './form-body';

/** Two columns share 880 px, as in the form dialog. Inline: a class for this one place would ship to every page. */
const AREA_COLUMN = { maxWidth: 'calc(var(--spacing) * 220)' };

/** The record's state and menu in the header, or their placeholders. */
function headerParts(state: FormState) {
  if (state.kind === 'loading')
    return {
      badges: state.badges && <Skeleton className="h-5 w-20 rounded-full" />,
      actions: state.menu && <ToolsPlaceholder menu />,
    };
  return state.kind === 'ready' ? { badges: state.badges, actions: state.tools } : {};
}

function FormPage({ header, state, children }: { header: Header; state?: FormState; children: ReactNode }) {
  return (
    <PageShell pattern="form">
      <PageHeader
        // Without a way back the title starts the line, as on a list.
        pattern={header.back ? 'form' : 'list-page'}
        {...(header.back ? { breadcrumbs: [header.back] } : { nav: header.nav })}
        title={header.title}
        subtitle={header.description}
        {...(state && headerParts(state))}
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
    <FormPage header={props.header} state={props.state}>
      {read ? <StaleRegion {...read}>{form}</StaleRegion> : form}
    </FormPage>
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
}: {
  header: Header;
  groups: readonly FormGroupProps<Id>[];
  primary?: NoInfer<Id>;
}) {
  return (
    <FormPage header={header}>
      <div data-pattern-region="fields">
        {groups.map((group, index) => (
          <Fragment key={group.id}>
            {index > 0 && <Separator className="not-first:mt-7.5" />}
            <div id={group.id} data-slot="form-group" className="min-w-0 not-first:mt-7.5">
              {/* Keep the wrapper mounted across failed refreshes so the draft survives. */}
              <StaleRegion stale={false} onRetry={async () => undefined} {...group.stale}>
                <FormGroupBody {...group} primary={group.id === primary} />
              </StaleRegion>
            </div>
          </Fragment>
        ))}
      </div>
    </FormPage>
  );
}
