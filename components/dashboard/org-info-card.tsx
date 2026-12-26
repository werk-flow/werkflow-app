'use client';

import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useBanner } from '@/components/ui/banner';
import { useOrganization } from '@/components/organization/organization-context';
import { RegionContent, Section } from '@/components/shared/section';
import { getRoleLabel } from '@/lib/roles';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';

interface OrgInfoCardProps {
  /** Null when the server read failed: the card offers a retry. */
  initialMemberCount: number | null;
}

export function OrgInfoCard({ initialMemberCount: memberCount }: OrgInfoCardProps) {
  const { activeOrg } = useOrganization();
  const { showBanner } = useBanner();
  const [copied, setCopied] = useState(false);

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
              <RegionContent
                state={{ kind: 'failed', message: 'Die Mitgliederzahl konnte nicht geladen werden' }}
              />
            )}
            {canDoOfficeWork(activeOrg.role) && (
              <div>
                <div className="flex flex-wrap items-center gap-x-3">
                  <span className="text-action text-muted-foreground">Organisationscode</span>
                  <div className="flex min-w-0 items-center gap-1">
                    <code className="text-sm font-semibold tabular-nums wrap-anywhere">
                      {organizationCode}
                    </code>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      label="Code kopieren"
                      onClick={handleCopyCode}
                    >
                      {copied ? <Check className="text-success-text" /> : <Copy />}
                    </Button>
                  </div>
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
