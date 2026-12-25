'use client';

import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useBanner } from '@/components/ui/banner';
import { useOrganization } from '@/components/organization/organization-context';
import { RegionLoadError } from '@/components/shared/region-load-error';
import { Section } from '@/components/shared/section';
import { getRoleLabel } from '@/lib/roles';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

interface OrgInfoCardProps {
  /** Null when the server read failed: the card offers a retry. */
  initialMemberCount: number | null;
}

export function OrgInfoCard({ initialMemberCount }: OrgInfoCardProps) {
  const { activeOrg } = useOrganization();
  const { showBanner } = useBanner();
  const [copied, setCopied] = useState(false);

  const memberCount = initialMemberCount;
  const organizationCode = activeOrg?.uniqueCode.trim();

  const handleCopyCode = async () => {
    if (!organizationCode) return;

    try {
      await navigator.clipboard.writeText(organizationCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showBanner({
        variant: 'error',
        message: 'Der Organisationscode konnte nicht kopiert werden.',
      });
    }
  };

  if (!activeOrg) {
    return null;
  }

  return (
    <Section
      title={activeOrg.name}
      {...(memberCount !== null && {
        count: `${memberCount} ${memberCount === 1 ? 'Mitglied' : 'Mitglieder'}`,
      })}
      note={`Deine Rolle: ${getRoleLabel(activeOrg.role)}`}
      state={{
        kind: 'ready',
        content: (
          <>
            {memberCount === null && (
              <RegionLoadError title="Die Mitgliederzahl konnte nicht geladen werden" />
            )}
            {/* Organization code - visible to admins and managers */}
            {canDoOfficeWork(activeOrg.role) && (
              <div className="rounded-lg bg-panel p-4">
                <p className="text-xs text-muted-foreground">Organisationscode</p>
                <div className="flex items-center justify-between gap-2">
                  <code className="text-lg tabular-nums font-semibold tracking-wider">
                    {organizationCode}
                  </code>
                  <Button variant="ghost" size="icon" label="Code kopieren" onClick={handleCopyCode}>
                    {copied ? <Check className="text-success-text" /> : <Copy />}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  Teile diesen Code mit Mitarbeitern, damit sie deiner Organisation beitreten können.
                </p>
              </div>
            )}
          </>
        ),
      }}
    />
  );
}
