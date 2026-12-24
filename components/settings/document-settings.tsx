'use client';

import { AreaPicker } from '@/components/settings/area-picker';
import { useCompanyProfileGroup } from '@/components/settings/document-company-profile-form';
import { DocumentLetterheadFiles } from '@/components/settings/document-letterhead-files';
import { DETAILS_GROUP, FILES_GROUP, SAMPLE_GROUP } from '@/components/settings/document-parts';
import { DocumentSamplePreview } from '@/components/settings/document-sample-preview';
import { useGroupRead } from '@/components/settings/use-group-read';
import { useSettingsHeader } from '@/components/settings/use-settings-header';
import type { FormGroupProps } from '@/components/shared/form-body';
import { FormGroupsLayout } from '@/components/shared/form-layout';
import type { CompanyDocumentProfile } from '@/lib/company-profile/profile';

type DocumentSettingsProps = {
  organizationId: string;
  /** Null when its read failed. */
  profile: CompanyDocumentProfile | null;
};

/** Einstellungen → Dokumente & Briefpapier, for Admin and Büro. Another organization starts the page anew. */
export function DocumentSettings({ organizationId, profile }: DocumentSettingsProps) {
  return (
    <OrganizationDocumentSettings key={organizationId} organizationId={organizationId} profile={profile} />
  );
}

function OrganizationDocumentSettings({ organizationId, profile }: DocumentSettingsProps) {
  const { shown, stale } = useGroupRead(profile);
  return shown ? (
    <LoadedSettings organizationId={organizationId} profile={shown} stale={stale} />
  ) : (
    <FailedSettings />
  );
}

/** The sample has its own read, so it stays usable whatever happened to the profile's. */
function sampleGroup(profile: CompanyDocumentProfile | null): FormGroupProps<typeof SAMPLE_GROUP.id> {
  const content = <DocumentSamplePreview profileUpdatedAt={profile?.updatedAt ?? null} />;
  return { ...SAMPLE_GROUP, state: { kind: 'read', content } };
}

function LoadedSettings({
  organizationId,
  profile,
  stale,
}: {
  organizationId: string;
  profile: CompanyDocumentProfile;
  stale: ReturnType<typeof useGroupRead>['stale'];
}) {
  const header = useSettingsHeader('dokumente', AreaPicker);
  const { version, details, files } = profile;
  const detailsGroup = useCompanyProfileGroup({
    organizationId,
    version,
    details,
    stationery: { first: files.stationery_first !== null, following: files.stationery_following !== null },
  });
  const content = <DocumentLetterheadFiles organizationId={organizationId} files={files} />;
  return (
    <FormGroupsLayout
      header={header}
      primary={DETAILS_GROUP.id}
      // Details and files come from one read, so a failed refresh holds both.
      stale={{ ...stale, through: FILES_GROUP.id }}
      groups={[detailsGroup, { ...FILES_GROUP, state: { kind: 'read', content } }, sampleGroup(profile)]}
    />
  );
}

function FailedSettings() {
  const header = useSettingsHeader('dokumente', AreaPicker);
  return (
    <FormGroupsLayout
      header={header}
      groups={[
        {
          ...DETAILS_GROUP,
          state: { kind: 'failed', message: 'Die Firmenangaben konnten nicht geladen werden' },
        },
        {
          ...FILES_GROUP,
          state: { kind: 'failed', message: 'Logo und Briefpapier konnten nicht geladen werden' },
        },
        sampleGroup(null),
      ]}
    />
  );
}
