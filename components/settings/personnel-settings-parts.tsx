import { ShieldCheck } from 'lucide-react';
import { Fragment, type ReactElement, type ReactNode } from 'react';

import { SettingsNav } from '@/components/settings/settings-nav';
import { useSettingsNavigation } from '@/components/settings/use-settings-header';
import { getSettingsHref, getSettingsRoute } from '@/lib/settings/sections';
import { settingsNote } from '@/components/settings/settings-note';
import { ListPage, ListPageContent } from '@/components/shared/list-page';
import type { FormGroupProps } from '@/components/shared/form-body';
import { StaleRegion } from '@/components/shared/stale-region';
import { sectionTitleProps } from '@/components/shared/section-title';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/ui/empty-state';
import { ListRow } from '@/components/ui/list-row';
import { decorativeSeparator } from '@/components/ui/separator';
import { skeletonProps } from '@/components/ui/skeleton';
import {
  RESPONSIBILITY_DESCRIPTIONS,
  RESPONSIBILITY_LABELS,
  type OrganizationResponsibility,
} from '@/lib/responsibilities/types';

// Einstellungen → Mitarbeiter: what the page and its loading screen share.

const TEMPLATE_CREATE = 'Vorlage';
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
const noDelegations = (canEdit: boolean): Empty => ({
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

export function delegationsEmpty(canEdit: boolean, loading = false) {
  const empty = noDelegations(canEdit);
  return (
    <div className="pt-3.5">
      {loading ? emptyPlaceholder(empty) : <EmptyState {...empty} size="compact" />}
    </div>
  );
}

/** The place of an empty state while nobody knows yet whether it is one. */
export function emptyPlaceholder(empty: Empty) {
  return settingsNote(`${empty.title} ${empty.reason} ${empty.nextStep}`, true);
}

const personnel = getSettingsRoute(getSettingsHref('mitarbeiter')).section;

/** The page's frame. `primary` is Admin's „Vorlage“; nobody else publishes a template. */
export function PersonnelPage({
  primary,
  groups,
}: {
  primary: { kind: 'create'; dialog: ReactElement } | { kind: 'loading' } | null;
  groups: readonly PersonnelGroup[];
}) {
  const nav = useSettingsNavigation();
  return (
    <ListPage
      title={personnel.label}
      nav={<SettingsNav {...nav} />}
      {...(primary && { primary: { ...primary, label: TEMPLATE_CREATE, docked: true } })}
    >
      <ListPageContent results={{ kind: 'ready', content: personnelGroups(groups) }} />
    </ListPage>
  );
}

type PersonnelGroup = { id: string; testId?: string; content: ReactElement };

const GROUP_DIVIDER = decorativeSeparator('not-first:mt-7.5');

/** A single decorative line between groups, with the same space on both sides. */
export function personnelGroups(groups: readonly PersonnelGroup[]) {
  return groups.map(({ id, testId, content }, index) => (
    <Fragment key={id}>
      {index > 0 && GROUP_DIVIDER}
      <div data-testid={testId} className="min-w-0 not-first:mt-7.5">
        {content}
      </div>
    </Fragment>
  ));
}

type PersonnelRow = {
  id: string;
  title: string;
  status?: ReactElement;
  lines: readonly (string | { id: string; text: string })[];
  action?: ReactElement | null;
};

/** Divided rows without a box. A name wraps. */
export function personnelRuleRows(rows: readonly PersonnelRow[], loading = false) {
  return (
    <ul className="divide-y wrap-anywhere">
      {rows.map(({ id, title, status, lines, action }) => (
        <li key={id} className="flex flex-col md:flex-row gap-x-4">
          <ListRow variant="result" className="min-w-0 flex-1" skeleton={loading}>
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1 text-sm font-semibold">
                {loading && !title ? <div {...skeletonProps('h-5 w-2/3')} /> : title}
              </div>
              {status && loading ? pillPlaceholder(status) : status}
            </div>
            {lines.length > 0 && (
              <div className="mt-0.5 grid min-w-0 gap-0.5 text-xs text-muted-foreground">
                {lines.map((line) => {
                  const text = typeof line === 'string' ? line : line.text;
                  return (
                    <div
                      key={typeof line === 'string' ? line : line.id}
                      className={loading ? 'flex' : undefined}
                    >
                      {loading ? (
                        <span {...skeletonProps('min-w-0')}>
                          <span className="invisible">{text}</span>
                        </span>
                      ) : (
                        text
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </ListRow>
          {action && (
            // The quiet button's words start where the row's do, and beside the row it is level with the pill.
            <div className="pb-3 md:py-2.5">{action}</div>
          )}
        </li>
      ))}
    </ul>
  );
}

/** Dialogs open outside the page's stale region. Keep the retry inside the dialog too. */
export function ResponsibilityFields({
  stale,
  children,
}: {
  stale: NonNullable<FormGroupProps['stale']>;
  children: ReactNode;
}) {
  return (
    <StaleRegion {...stale} className="grid min-w-0 grid-cols-1 gap-4 md:gap-4.5">
      {children}
    </StaleRegion>
  );
}

function pillPlaceholder(pill: ReactElement) {
  return (
    <div {...skeletonProps()}>
      <span className="invisible flex">{pill}</span>
    </div>
  );
}

export const RULES_LEAD = (
  <div className="grid gap-2.5">
    <h2 {...sectionTitleProps('text-foreground')}>
      <ShieldCheck aria-hidden className="size-5 shrink-0 text-muted-foreground" />
      Verantwortlichkeiten und Freigaben
    </h2>
    {settingsNote(
      'Feste Rollen bleiben verständlich. Einzelne Freigaben können gezielt übertragen werden, ohne weitere Verwaltungsrechte zu vergeben.',
    )}
    {settingsNote(
      'Änderungen gelten ab der Speicherung. Vergangene Zuständigkeiten und Vertretungszeiträume bleiben im Verlauf erhalten.',
    )}
  </div>
);

/** One rule: its meaning and mode, its steps beside them (on a phone below the people), then who it names. */
export function ruleFrame({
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
  const badge = <Badge variant="secondary">{mode}</Badge>;
  return (
    <section aria-label={label} className="flex flex-col gap-4">
      <div className="contents md:flex md:justify-between gap-x-4">
        <div className="grid min-w-0 gap-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 {...sectionTitleProps('text-foreground')}>{label}</h3>
            {loading ? pillPlaceholder(badge) : badge}
          </div>
          {settingsNote(RESPONSIBILITY_DESCRIPTIONS[responsibility])}
          {settingsNote(
            canEdit
              ? 'Vor dem Speichern wird die effektive Wirkung angezeigt.'
              : 'Du kannst die Regel einsehen. Nur der Admin kann sie ändern.',
          )}
        </div>
        {actions && <div className="order-last grid items-start gap-2 md:flex md:shrink-0">{actions}</div>}
      </div>
      <div className="min-w-0">
        <h4 {...sectionTitleProps()}>Aktuell verantwortlich</h4>
        {holders}
      </div>
      <div className="min-w-0">
        <h4 {...sectionTitleProps()}>Vertretungen</h4>
        {delegations}
      </div>
    </section>
  );
}
