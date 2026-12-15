'use client';

import { useState } from 'react';
import { Building2, Users, Copy, Check } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useBanner } from '@/components/ui/banner';
import { useOrganization } from '@/components/organization/organization-context';
import { RegionLoadError } from '@/components/shared/region-load-error';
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
    <Card>
      <CardHeader className="pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
            <Building2 className="size-5 text-muted-foreground" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <CardTitle className="break-words text-lg">{activeOrg.name}</CardTitle>
            <CardDescription>Deine Rolle: {getRoleLabel(activeOrg.role)}</CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {memberCount === null ? (
          <RegionLoadError>Die Mitgliederzahl konnte nicht geladen werden.</RegionLoadError>
        ) : (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Users className="size-4" />
            <span>{`${memberCount} ${memberCount === 1 ? 'Mitglied' : 'Mitglieder'}`}</span>
          </div>
        )}

        {/* Organization code - visible to admins and managers */}
        {canDoOfficeWork(activeOrg.role) && (
          <div className="rounded-lg border bg-panel/50 p-3">
            <p className="mb-1 text-xs text-muted-foreground">Organisationscode</p>
            <div className="flex items-center justify-between gap-2">
              <code className="text-lg tabular-nums font-semibold tracking-wider">{organizationCode}</code>
              <Button variant="ghost" size="sm" className="h-8 px-2" onClick={handleCopyCode}>
                {copied ? <Check className="size-4 text-success-text" /> : <Copy className="size-4" />}
                <span className="sr-only">Code kopieren</span>
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              Teile diesen Code mit Mitarbeitern, damit sie deiner Organisation beitreten können.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
