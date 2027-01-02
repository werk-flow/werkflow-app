import { OfficeMaterialsSection } from '@/components/inventar/office-materials-section';
import { materialContractItem, materialContractLocation } from './material-boundaries';
import { ROUTE_REFRESH_EVENT } from './route-refresh-event';
import { useRouteProps } from './route-props';

const readMaterialLines = () => structuredClone(window.uiContractMaterial.lines);

const MATERIAL_ITEMS = [materialContractItem];

const MATERIAL_LOCATIONS = [materialContractLocation];

/**
 * The material section of a job, or of a cancelled project; `items` is the loaded catalog page, which may
 * lack a line's article.
 */
export function MaterialPlanHost({
  items = MATERIAL_ITEMS,
  cancelledProject = false,
}: {
  items?: typeof MATERIAL_ITEMS;
  cancelledProject?: boolean;
}): React.JSX.Element {
  const lines = useRouteProps(readMaterialLines);
  return (
    <OfficeMaterialsSection
      {...(cancelledProject
        ? { projectId: 'contract-project', workCancelled: true }
        : { jobId: 'contract-job' })}
      initialLines={lines}
      inventoryItems={items}
      catalogFailure={
        window.uiContractMaterial.catalogFailed
          ? {
              message: 'Der Katalog konnte nicht geladen werden.',
              retrying: false,
              retry: () => {
                window.uiContractMaterial.catalogFailed = false;
                window.dispatchEvent(new Event(ROUTE_REFRESH_EVENT));
              },
            }
          : null
      }
      locations={MATERIAL_LOCATIONS}
    />
  );
}
