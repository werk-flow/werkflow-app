import { notFound, redirect } from 'next/navigation';

import { EquipmentDetailContent } from '@/components/service/equipment-detail-content';
import { LiveRouteRefresh } from '@/components/shared/live-route-refresh';
import { RecordPage } from '@/components/shared/record-page';
import { equipmentPath } from '@/components/service/equipment-record';
import { getEquipmentDocuments } from '@/lib/documents/actions';
import { getInstalledEquipmentDetailByNumber } from '@/lib/installed-equipment/actions';
import { getEquipmentOpenFindings } from '@/lib/installed-equipment/open-findings-reads';

type InstalledEquipmentDetailPageProps = {
  params: Promise<{ equipmentNumber: string }>;
};

export default async function InstalledEquipmentDetailPage({ params }: InstalledEquipmentDetailPageProps) {
  const { equipmentNumber } = await params;
  const detailResult = await getInstalledEquipmentDetailByNumber(decodeURIComponent(equipmentNumber));
  if (!detailResult.success) {
    if (detailResult.error === 'not_authorized') redirect('/auftraege');
    if (
      detailResult.error === 'not_authenticated' ||
      detailResult.error === 'no_active_org' ||
      detailResult.error === 'not_a_member'
    ) {
      redirect('/login');
    }
    if (detailResult.error === 'installed_equipment_not_found') notFound();
    // Without a record there is no live detail reader to recover when the site is corrected.
    return (
      <>
        <LiveRouteRefresh tables={['installed_equipment', 'client_contacts', 'client_sites']} />
        <RecordPage
          variant="standard"
          back={equipmentPath.back}
          crumbs={equipmentPath.crumbs}
          number={decodeURIComponent(equipmentNumber)}
          fallback="Anlage"
          state={{
            kind: 'failed',
            message: 'Die Anlage konnte nicht geladen werden',
            detail: 'Versuche es erneut oder geh zurück zu den Anlagen.',
          }}
        />
      </>
    );
  }
  const [documentsResult, openFindingsResult] = await Promise.all([
    getEquipmentDocuments(detailResult.equipment.id),
    getEquipmentOpenFindings({ equipmentId: detailResult.equipment.id }),
  ]);
  return (
    <EquipmentDetailContent
      initial={detailResult.equipment}
      documents={documentsResult.success ? documentsResult.documents : []}
      documentsLoadFailed={!documentsResult.success}
      openFindings={openFindingsResult.success ? openFindingsResult.findings : null}
    />
  );
}
