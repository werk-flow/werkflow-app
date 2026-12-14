'use client';

import { PRESS_FEEDBACK_CLASS } from '@/components/ui/press-feedback';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { memo } from 'react';

import { useOrganization } from '@/components/organization/organization-context';
import { AreaNav } from '@/components/shared/area-nav';
import { PageHeader } from '@/components/shared/page-header';
import { PageBody, PageShell } from '@/components/shared/page-shell';
import { Separator } from '@/components/ui/separator';
import {
  DEFAULT_SETTINGS_SECTION_SLUG,
  getSettingsHref,
  getSettingsSectionBySlug,
  getSettingsSectionsByGroup,
} from '@/lib/settings/sections';
import { cn } from '@/lib/utils';

const GROUP_LABELS = {
  account: 'Persönlich',
  organization: 'Organisation',
} as const;

type SettingsShellProps = {
  children: React.ReactNode;
};

export function SettingsShell({ children }: SettingsShellProps) {
  const pathname = usePathname();
  const { activeOrg } = useOrganization();

  const currentSection =
    getSettingsSectionBySlug(pathname.split('/').filter(Boolean)[1] ?? '') ??
    getSettingsSectionBySlug(DEFAULT_SETTINGS_SECTION_SLUG);

  // Without an active membership the layout redirects; until then the nav
  // shows only what every role sees.
  const role = activeOrg?.role ?? 'employee';
  const accountSections = getSettingsSectionsByGroup('account', role);
  const organizationSections = getSettingsSectionsByGroup('organization', role);
  const isOrganizationSection = currentSection?.scope === 'organization';
  // Büro reads the organization settings Admin changes. An employee's
  // sections show only their own data, so no notice applies.
  const isReadOnlyForCurrentSection =
    isOrganizationSection && currentSection.adminOnlyWrites && role === 'buero';

  return (
    <PageShell className="bg-background">
      {/* Phones and upright tablets: the section list is route navigation,
          so it is an AreaNav strip that scrolls within itself, not a select
          (ten sections exceed the raw-Select cap and a select hides the
          current place). From lg the sidebar below takes over and the slot
          keeps the header's bottom padding; below lg the app sidebar and a
          second one would leave the content less than a phone's width. */}
      <PageHeader
        title="Einstellungen"
        nav={
          <div className="lg:pb-2">
            <div className="lg:hidden">
              <AreaNav
                ariaLabel="Einstellungsbereiche"
                items={[...accountSections, ...organizationSections].map((section) => ({
                  href: getSettingsHref(section.slug),
                  label: section.label,
                }))}
              />
            </div>
          </div>
        }
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          aria-label="Einstellungsbereiche"
          className="hidden w-72 shrink-0 border-r bg-card/40 lg:block"
        >
          <div className="h-full overflow-y-auto p-4">
            <SettingsNavGroup
              label={GROUP_LABELS.account}
              currentSlug={currentSection?.slug ?? DEFAULT_SETTINGS_SECTION_SLUG}
              slugs={accountSections.map((section) => section.slug)}
            />
            <Separator className="my-4" />
            <SettingsNavGroup
              label={GROUP_LABELS.organization}
              currentSlug={currentSection?.slug ?? DEFAULT_SETTINGS_SECTION_SLUG}
              slugs={organizationSections.map((section) => section.slug)}
            />
          </div>
        </aside>

        <PageBody className="min-w-0">
          <div className="mx-auto w-full max-w-5xl">
            {currentSection ? (
              <div className="mb-6 flex flex-col gap-2 lg:flex-row lg:items-start lg:justify-between">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold">{currentSection.label}</h2>
                  <p className="max-w-3xl text-sm text-muted-foreground">{currentSection.description}</p>
                </div>
                <div className="min-w-0 text-sm text-muted-foreground wrap-anywhere lg:text-right">
                  <p>
                    {currentSection.scope === 'user'
                      ? 'Persönliche Einstellungen'
                      : `Gilt für ${activeOrg?.name ?? 'die aktive Organisation'}`}
                  </p>
                  {isReadOnlyForCurrentSection ? (
                    <p className="text-warning-text">
                      Du kannst diesen Bereich einsehen, aber nur Admins können ihn bearbeiten.
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
            {children}
          </div>
        </PageBody>
      </div>
    </PageShell>
  );
}

function SettingsNavGroup({
  label,
  currentSlug,
  slugs,
}: {
  label: string;
  currentSlug: string;
  slugs: string[];
}) {
  return (
    <div className="space-y-2">
      <p className="px-2 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">{label}</p>
      <nav aria-label={label} className="space-y-1">
        {slugs.map((slug) => (
          <SettingsNavLink key={slug} slug={slug} isActive={currentSlug === slug} />
        ))}
      </nav>
    </div>
  );
}

/**
 * One section of the sidebar. A navigation re-renders the shell, so the link
 * is memoized: only the two sections whose active state changes render again.
 */
const SettingsNavLink = memo(function SettingsNavLink({
  slug,
  isActive,
}: {
  slug: string;
  isActive: boolean;
}) {
  const section = getSettingsSectionBySlug(slug);
  if (!section) return null;
  const Icon = section.icon;
  return (
    <Link
      href={getSettingsHref(section.slug)}
      className={cn(
        'flex items-start gap-3 rounded-lg px-3 py-2.5 text-sm transition-colors',
        PRESS_FEEDBACK_CLASS,
        isActive
          ? 'bg-accent text-accent-foreground'
          : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground',
      )}
    >
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0">
        <p className="font-medium">{section.label}</p>
        <p className="truncate text-xs text-muted-foreground">{section.shortDescription}</p>
      </div>
    </Link>
  );
});
