import { Truck, Warehouse } from 'lucide-react';
import type { ReactNode } from 'react';
import { Marker } from '@/components/ui/marker';

// Apart from the record's rows (`record-rows.tsx`): a page with rows but no material does not load it.
const MATERIAL_SIGNS = {
  reserved: { family: null, glyph: Warehouse },
  ordered: { family: 'waiting', glyph: Truck },
} as const;
export type MaterialState = keyof typeof MATERIAL_SIGNS;

/** Where a material of the record is. The words are the caller's, as in `Marker`. */
export function MaterialMarker({ name, children }: { name: MaterialState; children: ReactNode }) {
  return (
    <Marker {...MATERIAL_SIGNS[name]} wrap>
      {children}
    </Marker>
  );
}
