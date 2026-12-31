import { redirect } from 'next/navigation';

import { EquipmentListContent } from '@/components/service/equipment-list-content';
import { getInstalledEquipmentPage } from '@/lib/installed-equipment/list-page-server';
import { parseEquipmentListQuery } from '@/lib/installed-equipment/list-page';

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function InstalledEquipmentPage({
  searchParams = Promise.resolve({}),
}: {
  searchParams?: SearchParams;
}) {
  const query = parseEquipmentListQuery(await searchParams);
  const result = await getInstalledEquipmentPage(query);
  if (!result.success) {
    if (result.error === 'not_authorized') redirect('/auftraege');
    if (
      result.error === 'not_authenticated' ||
      result.error === 'no_active_org' ||
      result.error === 'not_a_member'
    ) {
      redirect('/login');
    }
  }
  return <EquipmentListContent initialPage={result.success ? result.page : null} query={query} />;
}
