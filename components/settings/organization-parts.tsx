import { Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';

import {
  AI_NOT_RELEASED,
  ORGANIZATION_MEMORY_LINK,
  SETTINGS_CARDS,
  SETTINGS_FIELDS,
} from '@/components/settings/settings-card-texts';
import { SettingsNote } from '@/components/settings/settings-note';
import { BUTTON_WIDTH } from '@/components/ui/button';
import { ButtonSkeleton } from '@/components/ui/button-skeleton';
import { Skeleton } from '@/components/ui/skeleton';
import { TextLink } from '@/components/ui/text-link';

// Einstellungen → Organisation: what the page and its loading screen share.

export const DETAILS_GROUP = { id: 'details', ...SETTINGS_CARDS.organizationDetails } as const;
export const GENERAL_GROUP = { id: 'angaben', ...SETTINGS_CARDS.organizationGeneral } as const;
/** Büro reads the name and the code as facts. */
export const GENERAL_READ_GROUP = {
  ...GENERAL_GROUP,
  description: 'Du kannst diese Daten einsehen, aber nur der Admin kann sie ändern.',
} as const;
export const ORGANIZATION_NAME_LENGTH = 100;
export const GENERAL_SUBMIT = { label: 'Organisation speichern' } as const;
/** Büro sees only the link in here, so the switch's description belongs to the Admin. */
export const AI_GROUP = { id: 'ki', title: SETTINGS_CARDS.ai.title } as const;
/** For the Admin alone. */
export const DANGER_GROUP = { id: 'gefahrenzone', ...SETTINGS_CARDS.dangerZone } as const;

const DELETE_WARNING =
  'Diese Aktion sollte nur genutzt werden, wenn die Organisation wirklich nicht mehr benötigt wird.';
const SAVE_NOTE = 'Änderungen wirken sich direkt auf alle Mitglieder dieser Organisation aus.';

function OrganizationFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <dt className="text-action font-medium">{label}</dt>
      <dd className="text-action tabular-nums wrap-anywhere">
        {typeof children === 'string' || typeof children === 'number' ? (
          <span className="text-muted-foreground">{children}</span>
        ) : (
          (children ?? <Skeleton className="h-5 w-32" />)
        )}
      </dd>
    </div>
  );
}

/** The organization at a glance. A fact without its value is still loading. */
export function OrganizationFacts({
  role,
  createdAt,
  members,
}: Partial<Record<'role' | 'createdAt' | 'members', ReactNode>>) {
  return (
    <dl className="grid grid-cols-1 gap-4 sm:gap-x-6 md:grid-cols-2">
      <OrganizationFact label="Deine Rolle">{role}</OrganizationFact>
      <OrganizationFact label="Erstellt am">{createdAt}</OrganizationFact>
      <OrganizationFact label="Mitglieder">{members}</OrganizationFact>
    </dl>
  );
}

/** The name and the code to read, with the words of the Admin's fields. */
export function OrganizationGeneralFacts({ name, code }: Partial<Record<'name' | 'code', ReactNode>>) {
  return (
    <dl className="grid grid-cols-1 gap-4 sm:gap-x-6 md:grid-cols-2">
      <OrganizationFact label={SETTINGS_FIELDS.organizationName.label}>{name}</OrganizationFact>
      <OrganizationFact label={SETTINGS_FIELDS.organizationCode.label}>{code}</OrganizationFact>
    </dl>
  );
}

/** A fact the loading screen knows already keeps the lines it needs, so a long one moves nothing. */
export function OrganizationFactPlaceholder({ text }: { text: string }) {
  return (
    <Skeleton className="w-fit max-w-full">
      <span className="invisible">{text}</span>
    </Skeleton>
  );
}

/** The Admin's fields for the name and the code, then what a save means. */
export function OrganizationFields({ name, code }: { name: ReactNode; code: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:gap-4.5">
      {name}
      {code}
      <SettingsNote text={SAVE_NOTE} />
    </div>
  );
}

/** The Admin's switch, and where WerkFlow KI is released the link to what it knows, for Büro as well. */
export function OrganizationAi({
  children,
  link,
}: {
  children?: ReactNode;
  link: { href: string } | 'loading' | null;
}) {
  return (
    <div className="grid grid-cols-1 gap-4">
      {children}
      {link === 'loading' ? (
        <Skeleton className="w-fit text-action">
          <span className="invisible">{ORGANIZATION_MEMORY_LINK}</span>
        </Skeleton>
      ) : (
        link && (
          <p className="text-action">
            <TextLink href={link.href}>{ORGANIZATION_MEMORY_LINK}</TextLink>
          </p>
        )
      )}
    </div>
  );
}

export function AiNotReleased({ loading = false }: { loading?: boolean }) {
  return <SettingsNote text={AI_NOT_RELEASED} loading={loading} />;
}

/** The trigger of the deletion's dialog (components/org/delete-org-dialog.tsx) while the page loads. */
export const DELETE_PLACEHOLDER = (
  <ButtonSkeleton variant="outline" size="default" className={BUTTON_WIDTH['form-submit']}>
    <Trash2 className="size-4" />
    Organisation löschen
  </ButtonSkeleton>
);

export function DangerZone({ button }: { button: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4">
      <SettingsNote text={DELETE_WARNING} />
      <div>{button}</div>
    </div>
  );
}
