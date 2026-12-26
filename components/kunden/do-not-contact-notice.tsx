import { CircleAlert } from 'lucide-react';

import { Marker } from '@/components/ui/marker';

/** The instruction to check before anybody contacts the customer, with its reason. */
export function DoNotContactNotice({ instruction, className }: { instruction: string; className?: string }) {
  return (
    <div className={className}>
      <Marker family="waiting" glyph={CircleAlert} wrap>
        Nicht kontaktieren ohne Prüfung
      </Marker>
      <p className="mt-0.5 text-action text-muted-foreground wrap-anywhere">{instruction}</p>
    </div>
  );
}
