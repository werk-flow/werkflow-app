import { useEffect, useLayoutEffect, useState } from 'react';
import {
  OrganizationProvider,
  SwitchTargetScope,
  useOrganization,
  type UserOrg,
} from '@/components/organization/organization-context';
import { OrganizationClientScope } from '@/components/organization/organization-client-scope';
import { RoleName } from '@/components/sidebar/role-name';
import { BannerProvider, useBanner } from '@/components/ui/banner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { recordAnsweredSave } from './organization-service-boundaries';

const memberships: UserOrg[] = (
  [
    ['organization-one', 'employee'],
    ['organization-two', 'buero'],
  ] as const
).map(([orgId, role]) => ({
  orgId,
  name: orgId,
  uniqueCode: orgId,
  role,
  joinedAt: '2026-09-01T00:00:00Z',
}));

function Consumer(): React.JSX.Element {
  const { activeOrgId, isSwitchingOrg, setActiveOrg } = useOrganization();
  useEffect(() => {
    if (activeOrgId)
      window.organizationContract.reads.push({
        organizationId: activeOrgId,
        cookie: window.organizationContract.cookie,
      });
  }, [activeOrgId]);
  return (
    <>
      <output aria-label="Aktive Organisation">{activeOrgId}</output>
      <output aria-label="Wechselstatus">{isSwitchingOrg ? 'Wird gewechselt' : 'Bereit'}</output>
      <output aria-label="Startseite">
        <RoleName href="/dashboard" />
      </output>
      <output aria-label="Startseite im Ladebild">
        <SwitchTargetScope>
          <RoleName href="/dashboard" />
        </SwitchTargetScope>
      </output>
      <Button disabled={isSwitchingOrg} onClick={() => void setActiveOrg('organization-two')}>
        Organisation wechseln
      </Button>
    </>
  );
}

/** Page state of one organization: a draft, and a save the spec answers after a switch. */
function ScopedDraft(): React.JSX.Element {
  const { showBanner } = useBanner();
  const [draft, setDraft] = useState('');
  const save = async (withProgress: boolean): Promise<void> => {
    if (withProgress) showBanner({ variant: 'progress', message: `Wird gespeichert: ${draft}` });
    const saved = await new Promise<boolean>((resolve) =>
      window.organizationContract.pendingSaves.push(resolve),
    );
    if (saved) showBanner({ variant: 'success', message: `Gespeichert: ${draft}` });
    else
      showBanner({
        variant: 'error',
        message: `Nicht gespeichert: ${draft}`,
        actionLabel: 'Erneut versuchen',
        onAction: () => undefined,
      });
    recordAnsweredSave();
  };
  return (
    <>
      <Input aria-label="Entwurf" value={draft} onChange={(event) => setDraft(event.target.value)} />
      <Button onClick={() => void save(false)}>Entwurf speichern</Button>
      <Button onClick={() => void save(true)}>Entwurf mit Fortschritt speichern</Button>
    </>
  );
}

/**
 * Reduced from app#382's pre-fix clock: the view resets for a new organization, but an
 * awaited transition still echoes through the same setter. The shared boundary must retire it.
 */
function ClockOffence(): React.JSX.Element {
  const { activeOrgId } = useOrganization();
  const [clock, setData] = useState({ organizationId: activeOrgId, shown: activeOrgId });
  if (clock.organizationId !== activeOrgId) setData({ organizationId: activeOrgId, shown: activeOrgId });
  const transition = async (): Promise<void> => {
    await new Promise<boolean>((resolve) => window.organizationContract.pendingSaves.push(resolve));
    setData((previous) => ({ ...previous, shown: activeOrgId }));
    recordAnsweredSave();
  };
  return (
    <>
      <output aria-label="Uhrorganisation">{clock.shown}</output>
      <Button onClick={() => void transition()}>Zeit wechseln</Button>
    </>
  );
}

/**
 * Answers the held saves in the commit that replaced the page. Their code runs in a microtask,
 * before the passive effects of a commit that was not a discrete event.
 */
function AnswerOnCommit({ serverOrganization }: { serverOrganization: string }): null {
  useLayoutEffect(() => {
    const { answersOnCommit, pendingSaves } = window.organizationContract;
    for (const saved of answersOnCommit.splice(0)) pendingSaves.shift()?.(saved);
  }, [serverOrganization]);
  return null;
}

export function OrganizationContractFixture(): React.JSX.Element {
  const [{ organizationId: serverOrganization }, setServer] = useState({
    organizationId: 'organization-one',
  });
  // Each response supplies new props, even when it resolves the same organization.
  const adoptServer = () => setServer({ organizationId: window.organizationContract.cookie });
  return (
    <BannerProvider>
      <OrganizationProvider
        initialMemberships={memberships}
        initialActiveOrgId={serverOrganization}
        initialActiveOrgCookieNeedsSync={false}
      >
        <OrganizationClientScope organizationId={serverOrganization}>
          <Consumer />
          <ClockOffence />
          <ScopedDraft />
        </OrganizationClientScope>
        <Button onClick={adoptServer}>Serverdaten übernehmen</Button>
        {/* Off the click's discrete lane, so React schedules the passive effects for later. */}
        <Button onClick={() => setTimeout(adoptServer)}>Serverdaten später übernehmen</Button>
        <AnswerOnCommit serverOrganization={serverOrganization} />
      </OrganizationProvider>
    </BannerProvider>
  );
}
