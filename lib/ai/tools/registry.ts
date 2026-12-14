import 'server-only';

import { anfrageAnlegen } from '@/lib/ai/tools/anfrage-anlegen';
import { anfrageLesen } from '@/lib/ai/tools/anfrage-lesen';
import { angebotLesen } from '@/lib/ai/tools/angebot-lesen';
import { artikelFinden } from '@/lib/ai/tools/artikel-finden';
import { auftraegeFinden } from '@/lib/ai/tools/auftraege-finden';
import { auftragLesen } from '@/lib/ai/tools/auftrag-lesen';
import { betriebMerken } from '@/lib/ai/tools/betrieb-merken';
import type { AiTool } from '@/lib/ai/tools/define-tool';
import { frageStellen } from '@/lib/ai/tools/frage-stellen';
import { kundenFinden } from '@/lib/ai/tools/kunden-finden';
import { lieferscheinLesen } from '@/lib/ai/tools/lieferschein-lesen';
import { merken } from '@/lib/ai/tools/merken';
import { planZeigen } from '@/lib/ai/tools/plan-zeigen';
import { positionenEntwerfen } from '@/lib/ai/tools/positionen-entwerfen';
import { preiseLesen } from '@/lib/ai/tools/preise-lesen';
import { wareneingangVorschlagen } from '@/lib/ai/tools/wareneingang-vorschlagen';
import type { OrgRole } from '@/lib/roles';

/** Every tool WerkFlow KI has. A tool ships here only with its boundary cases (B5). */
export const AI_TOOLS = [
  auftraegeFinden,
  auftragLesen,
  kundenFinden,
  artikelFinden,
  lieferscheinLesen,
  wareneingangVorschlagen,
  anfrageAnlegen,
  anfrageLesen,
  angebotLesen,
  preiseLesen,
  positionenEntwerfen,
  frageStellen,
  planZeigen,
  merken,
  betriebMerken,
] as const;

/** The tools a person of `role` may use; the model never sees another (B6). */
export function aiToolsFor(role: OrgRole): readonly AiTool[] {
  return AI_TOOLS.filter((tool) => tool.roles.includes(role));
}
