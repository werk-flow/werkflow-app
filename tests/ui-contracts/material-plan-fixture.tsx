import { JobMaterialsSection } from '@/components/inventar/job-materials-section';
import { materialContractItem, materialContractLocation } from './material-boundaries';
import { useRouteProps } from './route-props';

const readMaterialLines = () => structuredClone(window.uiContractMaterial.lines);

const MATERIAL_ITEMS = [materialContractItem];

const MATERIAL_LOCATIONS = [materialContractLocation];

/** The material section; `items` is the loaded catalog page, which may lack a line's article. */
export function MaterialPlanHost({
  items = MATERIAL_ITEMS,
}: {
  items?: typeof MATERIAL_ITEMS;
}): React.JSX.Element {
  const lines = useRouteProps(readMaterialLines);
  return (
    <JobMaterialsSection
      jobId="contract-job"
      initialLines={lines}
      inventoryItems={items}
      locations={MATERIAL_LOCATIONS}
      isAdminOrManager
    />
  );
}
