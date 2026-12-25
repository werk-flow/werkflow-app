import { ShieldCheck } from 'lucide-react';
import { Fragment, type ComponentProps, type ReactElement, type ReactNode } from 'react';

import { SettingsNote } from '@/components/settings/settings-note';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import { SectionTitle } from '@/components/shared/section-title';
import { Badge } from '@/components/ui/badge';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import {
  RESPONSIBILITY_DESCRIPTIONS,
  RESPONSIBILITY_LABELS,
  type OrganizationResponsibility,
} from '@/lib/responsibilities/types';

// Einstellungen → Mitarbeiter: what the page and its loading screen share.

export const TEMPLATE_CREATE = 'Vorlage';
export const TEMPLATES_GROUP = {
  title: 'Onboardingvorlagen',
  note: 'Wiederverwendbare Ausgangspunkte. Es gibt keine automatisch angelegte Standardvorlage.',
} as const;
export const OWN_GROUP = { title: 'Meine Verantwortlichkeiten und Vertretungen' } as const;
export const OWN_NOTE = 'Hier siehst du Freigaben und Vertretungen, die dich betreffen.';
export const RULE_ACTIONS = { delegate: 'Vertretung eintragen', change: 'Verantwortung ändern' } as const;

type Empty = { title: string; reason: string; nextStep: string };
export const noTemplates = (isAdmin: boolean): Empty => ({
  title: 'Noch keine Vorlage eingerichtet.',
  reason: 'WerkFlow legt keine Standardvorlage an.',
  nextStep: isAdmin
    ? `Richte über „${TEMPLATE_CREATE}“ die erste für neue Mitarbeiter ein.`
    : 'Ein Admin richtet die erste für neue Mitarbeiter ein.',
});
export const noDelegations = (canEdit: boolean): Empty => ({
  title: 'Keine Vertretung eingetragen.',
  reason: 'Fällt jemand aus, bleibt die Verantwortung bei den Zuständigen oben.',
  nextStep: canEdit
    ? `Für Urlaub oder Krankheit trägst du über „${RULE_ACTIONS.delegate}“ eine Vertretung ein.`
    : 'Vertretungen trägt der Admin ein.',
});
export const NO_OWN: Empty = {
  title: 'Keine Verantwortlichkeit und keine Vertretung.',
  reason: 'Für dich ist gerade nichts eingetragen.',
  nextStep: 'Beides trägt der Admin ein; dann siehst du es hier.',
};

export function NoDelegations({ canEdit }: { canEdit: boolean }) {
  return <EmptyState {...noDelegations(canEdit)} size="compact" />;
}

/** The place of an empty state while nobody knows yet whether it is one. */
export function EmptyPlaceholder({ empty }: { empty: Empty }) {
  return <SettingsNote loading text={`${empty.title} ${empty.reason} ${empty.nextStep}`} />;
}

type ListPageProps = ComponentProps<typeof ListPage>;

/** The page's frame. `primary` is Admin's „Vorlage“; nobody else publishes a template. */
export function PersonnelPage({
  title,
  nav,
  primary,
  groups,
}: Pick<ListPageProps, 'title' | 'nav'> & {
  primary: { kind: 'create'; dialog: ReactElement } | { kind: 'loading' } | null;
  groups: ComponentProps<typeof PersonnelGroups>['groups'];
}) {
  return (
    <ListPage
      title={title}
      nav={nav}
      {...(primary && { primary: { ...primary, label: TEMPLATE_CREATE, docked: true } })}
    >
      <ListPageContent results={{ kind: 'ready', content: <PersonnelGroups groups={groups} /> }} />
    </ListPage>
  );
}

/** One group below the other, as on every settings page. */
export function PersonnelGroups({
  groups,
}: {
  groups: readonly { id: string; testId?: string; content: ReactElement }[];
}) {
  return groups.map(({ id, testId, content }, index) => (
    <Fragment key={id}>
      {index > 0 && <Separator className="not-first:mt-7.5" />}
      <div data-testid={testId} className="min-w-0 not-first:mt-7.5">
        {content}
      </div>
    </Fragment>
  ));
}

/** Divided rows without a box; a name wraps. */
export function PersonnelRows({ children }: { children: ReactNode }) {
  return <ul className="divide-y wrap-anywhere">{children}</ul>;
}

/** A name with its state, what belongs to it line by line, and the row's own step: beside it, on a phone below. */
export function PersonnelRow({
  title,
  status,
  lines,
  action,
  loading = false,
}: {
  title: string;
  status?: ReactElement | undefined;
  lines: readonly string[];
  action?: ReactElement | null;
  loading?: boolean;
}) {
  return (
    <li className="flex flex-col md:flex-row md:gap-4">
      <ListRow variant="result" className="min-w-0 flex-1" skeleton={loading}>
        <div className="flex items-start gap-3">
          <span className="min-w-0 flex-1 text-sm font-semibold">
            {loading ? <Skeleton className="h-5 w-2/3" /> : title}
          </span>
          {status && (loading ? <Unseen>{status}</Unseen> : status)}
        </div>
        {lines.length > 0 && (
          <div className="mt-0.5 grid min-w-0 gap-0.5 text-xs text-muted-foreground">
            {lines.map((line) => (
              <p key={line} className={loading ? 'flex' : undefined}>
                <Words loading={loading}>{line}</Words>
              </p>
            ))}
          </div>
        )}
      </ListRow>
      {action && (
        // The quiet button's words start where the row's do, and beside the row it is level with the pill.
        <div className="pb-3 md:py-2.5" style={{ marginLeft: 'calc(var(--spacing) * -3)' }}>
          {action}
        </div>
      )}
    </li>
  );
}

/** A pill that keeps its place. */
function Unseen({ children }: { children: ReactElement }) {
  return (
    <Skeleton>
      <span className="invisible flex">{children}</span>
    </Skeleton>
  );
}

/** Words that keep their place without being said. */
function Words({ loading, children }: { loading: boolean; children: string }) {
  if (!loading) return children;
  return (
    <Skeleton className="min-w-0">
      <span className="invisible">{children}</span>
    </Skeleton>
  );
}

/** Opens the rules: what a responsibility is, and what a change leaves alone. */
export function RulesLead({ loading = false }: { loading?: boolean }) {
  return (
    <div className="grid gap-2.5">
      <SectionTitle
        as="h2"
        className="text-foreground"
        icon={<ShieldCheck aria-hidden className="size-5 shrink-0 text-muted-foreground" />}
      >
        <Words loading={loading}>Verantwortlichkeiten und Freigaben</Words>
      </SectionTitle>
      <SettingsNote
        loading={loading}
        text="Feste Rollen bleiben verständlich. Einzelne Freigaben können gezielt übertragen werden, ohne weitere Verwaltungsrechte zu vergeben."
      />
      <SettingsNote
        loading={loading}
        text="Änderungen gelten ab der Speicherung. Vergangene Zuständigkeiten und Vertretungszeiträume bleiben im Verlauf erhalten."
      />
    </div>
  );
}

/** One rule: its meaning and mode, its steps beside them (on a phone below the people), then who it names. */
export function RuleFrame({
  responsibility,
  mode,
  canEdit,
  actions,
  holders,
  delegations,
  loading = false,
}: {
  responsibility: OrganizationResponsibility;
  mode: string;
  canEdit: boolean;
  actions?: ReactElement | false;
  holders: ReactElement;
  delegations: ReactElement;
  loading?: boolean;
}) {
  const label = RESPONSIBILITY_LABELS[responsibility];
  return (
    <section aria-label={label} className="flex flex-col gap-4">
      <div className="contents md:flex md:justify-between md:gap-4">
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <SectionTitle as="h3" className="text-foreground">
              <Words loading={loading}>{label}</Words>
            </SectionTitle>
            {loading ? (
              <Unseen>
                <Badge variant="secondary">{mode}</Badge>
              </Unseen>
            ) : (
              <Badge variant="secondary">{mode}</Badge>
            )}
          </div>
          <SettingsNote loading={loading} text={RESPONSIBILITY_DESCRIPTIONS[responsibility]} />
          <SettingsNote
            loading={loading}
            text={
              canEdit
                ? 'Vor dem Speichern wird die effektive Wirkung angezeigt.'
                : 'Du kannst die Regel einsehen. Nur der Admin kann sie ändern.'
            }
          />
        </div>
        {actions && <div className="order-last grid items-start gap-2 md:flex md:shrink-0">{actions}</div>}
      </div>
      <RulePart title="Aktuell verantwortlich" loading={loading}>
        {holders}
      </RulePart>
      <RulePart title="Vertretungen" loading={loading}>
        {delegations}
      </RulePart>
    </section>
  );
}

export function RuleActionsPlaceholder() {
  return Object.values(RULE_ACTIONS).map((label) => (
    <ButtonSkeleton key={label} variant="outline" className="max-md:w-full">
      {label}
    </ButtonSkeleton>
  ));
}

function RulePart({ title, loading, children }: { title: string; loading: boolean; children: ReactElement }) {
  return (
    <div className="min-w-0">
      <SectionTitle as="h4">
        <Words loading={loading}>{title}</Words>
      </SectionTitle>
      {children}
    </div>
  );
}
