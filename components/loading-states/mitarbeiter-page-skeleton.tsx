'use client';
import { useSearchParams } from 'next/navigation';
import { ListPageSkeleton } from '@/components/shared/list-page-frame';
import { IconButtonSkeleton } from '@/components/ui/button-skeleton';
import { directoryTab, hasInvitation, INVITATION, REFRESH } from '@/components/mitarbeiter/directory-frame';
import { MitarbeiterContentSkeleton } from './mitarbeiter-content-skeleton';

export function MitarbeiterPageSkeleton() {
  const tab = directoryTab(useSearchParams().getAll('tab'));
  const menu = <IconButtonSkeleton />;
  const content = <MitarbeiterContentSkeleton tab={tab} />;
  const phoneRefresh = { label: REFRESH };
  if (hasInvitation(tab))
    return (
      <ListPageSkeleton
        title="Mitarbeiter"
        summary={null}
        menu={menu}
        phoneRefresh={phoneRefresh}
        primary={INVITATION}
      >
        {content}
      </ListPageSkeleton>
    );
  return tab === 'teams' ? (
    <ListPageSkeleton title="Mitarbeiter" summary={null} menu={menu}>
      {content}
    </ListPageSkeleton>
  ) : (
    <ListPageSkeleton title="Mitarbeiter" summary={null} menu={menu} phoneRefresh={phoneRefresh}>
      {content}
    </ListPageSkeleton>
  );
}
