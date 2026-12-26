'use client';

import { describeFailure } from '@werkflow/copy/action-messages';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm, type UseFormReturn } from 'react-hook-form';

import { DeleteOrgDialog } from '@/components/org/delete-org-dialog';
import { AiSettings } from '@/components/settings/ai-settings-card';
import {
  AI_GROUP,
  DANGER_GROUP,
  DETAILS_GROUP,
  DangerZone,
  GENERAL_GROUP,
  GENERAL_READ_GROUP,
  GENERAL_SUBMIT,
  ORGANIZATION_NAME_LENGTH,
  OrganizationAi,
  OrganizationFacts,
  OrganizationFields,
  OrganizationGeneralFacts,
} from '@/components/settings/organization-parts';
import { SETTINGS_CARDS, SETTINGS_FIELDS } from '@/components/settings/settings-card-texts';
import { useGroupRead } from '@/components/settings/use-group-read';
import { useSaveChangesSubmit } from '@/components/settings/use-save-changes-submit';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { useBanner } from '@/components/ui/banner';
import { Field } from '@/components/ui/field';
import { FormField } from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import { useServerAction } from '@/hooks/use-server-action';
import type { AiOrganizationSwitch } from '@/lib/ai/settings';
import { canAdminister } from '@/lib/org/can-administer';
import {
  ORGANIZATION_CODE_LENGTH,
  organizationSettingsSchema,
  type OrganizationSettingsValues,
} from '@/lib/org/schemas';
import { updateOrganizationSettings } from '@/lib/org/settings-actions';
import type { OrganizationDeletionScope } from '@/lib/org/types';
import { getRoleLabel, type OrgRole } from '@/lib/roles';
import { NOTHING_TO_SAVE } from '@/lib/settings/save-answers';

const ERROR_MESSAGES = {
  org_not_found: 'Die Organisation konnte nicht gefunden werden.',
  not_authorized: 'Nur Admins können diese Organisationsdaten bearbeiten.',
  name_required: 'Bitte gib einen Namen ein.',
  name_too_short: 'Der Name muss mindestens 2 Zeichen lang sein.',
  name_too_long: 'Der Name darf maximal 100 Zeichen lang sein.',
  name_taken: 'Du hast bereits eine Organisation mit diesem Namen.',
  code_required: 'Bitte gib einen Organisationscode ein.',
  code_invalid:
    'Der Organisationscode muss genau 6 Zeichen lang sein und darf nur Großbuchstaben sowie Zahlen enthalten.',
  code_taken: 'Dieser Organisationscode ist bereits vergeben.',
  update_failed: 'Die Organisation konnte nicht gespeichert werden.',
} satisfies Record<string, string>;

/** The refusals a field answers for. Every other one shows above the button. */
const REFUSED_FIELD: Partial<Record<string, keyof OrganizationSettingsValues>> = {
  name_required: 'name',
  name_too_short: 'name',
  name_too_long: 'name',
  name_taken: 'name',
  code_required: 'uniqueCode',
  code_invalid: 'uniqueCode',
  code_taken: 'uniqueCode',
};

type Organization = {
  name: string;
  uniqueCode: string;
  createdAtLabel: string;
  /** Null when the read failed. */
  memberCount: number | null;
};
type Around = {
  organizationId: string;
  role: OrgRole;
  /** What a deletion removes, read for Admins only; null for other roles. */
  deletionScope: OrganizationDeletionScope | 'load_failed' | null;
  /** The WerkFlow KI switch, read for Admins only; null for other roles. */
  aiSwitch: AiOrganizationSwitch | 'load_failed' | null;
  /** The page with what WerkFlow KI knows; null where WerkFlow KI is not released. */
  aiMemoryHref: string | null;
};

function OrganizationInputs({
  form,
  saving,
}: {
  form: UseFormReturn<OrganizationSettingsValues>;
  /** Read-only and not disabled, so a refused field can take the focus. */
  saving: boolean;
}) {
  return (
    <OrganizationFields
      name={
        <FormField
          control={form.control}
          name="name"
          render={({ field, fieldState }) => (
            <Field
              density="form"
              label={SETTINGS_FIELDS.organizationName.label}
              description={SETTINGS_FIELDS.organizationName.description}
              required
              error={fieldState.error?.message}
            >
              <Input
                ref={field.ref}
                name={field.name}
                value={field.value}
                onBlur={field.onBlur}
                onChange={field.onChange}
                autoComplete="organization"
                readOnly={saving}
                maxLength={ORGANIZATION_NAME_LENGTH}
                placeholder="z.B. WerkFlow Nord"
              />
            </Field>
          )}
        />
      }
      code={
        <FormField
          control={form.control}
          name="uniqueCode"
          render={({ field, fieldState }) => (
            <Field
              density="form"
              label={SETTINGS_FIELDS.organizationCode.label}
              description={SETTINGS_FIELDS.organizationCode.description}
              required
              error={fieldState.error?.message}
            >
              <Input
                ref={field.ref}
                name={field.name}
                value={field.value}
                onBlur={field.onBlur}
                autoCapitalize="characters"
                autoComplete="off"
                className="tabular-nums uppercase"
                readOnly={saving}
                maxLength={ORGANIZATION_CODE_LENGTH}
                onChange={(event) => field.onChange(event.target.value.toUpperCase().replace(/\s+/g, ''))}
                placeholder="ABC234"
                spellCheck={false}
              />
            </Field>
          )}
        />
      }
    />
  );
}

/** The Admin's form for the organization's name and code. */
function useGeneralGroup({ name, uniqueCode }: Organization): FormGroupProps<typeof GENERAL_GROUP.id> {
  const router = useRouter();
  const { showBanner } = useBanner();
  const { run: runSave, isPending } = useServerAction(updateOrganizationSettings);
  const [saveError, setSaveError] = useState<string | null>(null);
  const form = useForm<OrganizationSettingsValues>({
    resolver: zodResolver(organizationSettingsSchema),
    // Not an effect with a reset: it would run again when the page comes back into view and drop the draft.
    values: { name, uniqueCode },
  });

  const onSubmit = useSaveChangesSubmit(form, async (values) => {
    try {
      const result = await runSave(values);
      if (result.success) {
        form.reset({ name: result.name, uniqueCode: result.uniqueCode });
        router.refresh();
        showBanner({ message: 'Die Organisation wurde gespeichert.', variant: 'success' });
        return;
      }
      // The normalized values equal the saved ones, such as a name that differs only in spaces.
      if (result.error === 'no_changes') {
        showBanner(NOTHING_TO_SAVE);
        return;
      }
      const message = describeFailure(result.error, ERROR_MESSAGES, ERROR_MESSAGES.update_failed);
      const field = REFUSED_FIELD[result.error];
      if (field) form.setError(field, { message }, { shouldFocus: true });
      else setSaveError(message);
    } catch {
      setSaveError(ERROR_MESSAGES.update_failed);
    }
  });

  return {
    ...GENERAL_GROUP,
    state: {
      kind: 'ready',
      sections: [{ fields: <OrganizationInputs form={form} saving={isPending} /> }],
      submit: { ...GENERAL_SUBMIT, pending: isPending, pendingLabel: 'Speichert…' },
      error: saveError,
      onSubmit: (event) => {
        setSaveError(null);
        void onSubmit(event);
      },
    },
  };
}

function detailsGroup(organization: Organization, role: OrgRole): FormGroupProps<typeof DETAILS_GROUP.id> {
  const { createdAtLabel, memberCount } = organization;
  const members = memberCount ?? <RegionLoadError title="Die Mitgliederzahl konnte nicht geladen werden" />;
  return {
    ...DETAILS_GROUP,
    state: {
      kind: 'read',
      content: <OrganizationFacts role={getRoleLabel(role)} createdAt={createdAtLabel} members={members} />,
    },
  };
}

/** Nothing for Büro where WerkFlow KI is not released: there is neither a switch nor a link. */
function aiGroups({ organizationId, aiSwitch, aiMemoryHref }: Around): FormGroupProps<typeof AI_GROUP.id>[] {
  if (!aiSwitch && !aiMemoryHref) return [];
  const content = (
    <OrganizationAi link={aiMemoryHref ? { href: aiMemoryHref } : null}>
      {aiSwitch && <AiSettings organizationId={organizationId} state={aiSwitch} />}
    </OrganizationAi>
  );
  const group = { ...AI_GROUP, state: { kind: 'read', content } } as const;
  return [aiSwitch ? { ...group, description: SETTINGS_CARDS.ai.description } : group];
}

function dangerGroup(
  name: string | null,
  deletionScope: Around['deletionScope'],
): FormGroupProps<typeof DANGER_GROUP.id> {
  if (name === null || deletionScope === 'load_failed')
    return {
      ...DANGER_GROUP,
      state: {
        kind: 'failed',
        message:
          name === null
            ? 'Der Organisationsname konnte nicht geladen werden'
            : 'Der Umfang der Löschung konnte nicht geladen werden',
      },
    };
  const button = <DeleteOrgDialog orgName={name} scope={deletionScope} />;
  return { ...DANGER_GROUP, state: { kind: 'read', content: <DangerZone button={button} /> } };
}

/** Einstellungen → Organisation, for Admin and Büro. `organization` is null when its read failed. */
export function OrganizationSettings({
  organization,
  ...around
}: Around & { organization: Organization | null }) {
  const header = useSettingsHeader('organisation');
  const { shown, stale } = useGroupRead(organization);
  if (!shown)
    return (
      <FormGroupsLayout
        header={header}
        groups={[
          {
            ...DETAILS_GROUP,
            state: { kind: 'failed', message: 'Die Organisation konnte nicht geladen werden' },
          },
        ]}
      />
    );
  return canAdminister(around.role) ? (
    <EditedOrganization header={header} organization={shown} stale={stale} around={around} />
  ) : (
    <ReadOrganization header={header} organization={shown} stale={stale} around={around} />
  );
}

type LoadedProps = {
  header: ReturnType<typeof useSettingsHeader>;
  organization: Organization;
  stale: FormGroupProps['stale'];
  around: Around;
};

function EditedOrganization({ header, organization, stale, around }: LoadedProps) {
  const general = useGeneralGroup(organization);
  return (
    <FormGroupsLayout
      header={header}
      primary={GENERAL_GROUP.id}
      groups={[
        detailsGroup(organization, around.role),
        { ...general, stale },
        ...aiGroups(around),
        dangerGroup(stale?.stale ? null : organization.name, around.deletionScope),
      ]}
    />
  );
}

/** Büro is offered no field, no switch and no deletion. */
function ReadOrganization({ header, organization, stale, around }: LoadedProps) {
  const facts = <OrganizationGeneralFacts name={organization.name} code={organization.uniqueCode} />;
  return (
    <FormGroupsLayout
      header={header}
      groups={[
        detailsGroup(organization, around.role),
        { ...GENERAL_READ_GROUP, state: { kind: 'read', content: facts }, stale },
        ...aiGroups(around),
      ]}
    />
  );
}
