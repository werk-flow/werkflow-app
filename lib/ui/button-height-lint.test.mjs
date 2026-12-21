import { describe, expect, test } from 'bun:test';
import { createProbeLinter } from '../../eslint-rules/probe-linter.mjs';

// eslint-rules/button-height-rules.mjs: a registry Button takes its height
// from its size (werk-flow/werkflow-planning#848, decision 31).
// check:changed scans components/kalender/board/board-parts.tsx
// check:changed scans components/kalender/calendar-parts.tsx

const eslint = createProbeLinter();

async function reports(source) {
  const [result] = await eslint.lintText(
    `import { Button } from '@/components/ui/button';\nimport { ButtonSkeleton } from '@/components/ui/button-skeleton';\nimport { cn } from '@/lib/utils';\n${source}`,
    { filePath: 'components/button-height-probe.tsx' },
  );
  return result.messages.filter(({ ruleId }) => ruleId === 'ui/button-size-owns-height');
}

describe('a registry Button takes its height from its size', () => {
  test('a height or size class beside a Button or ButtonSkeleton fails', async () => {
    for (const source of [
      'export const P = () => <Button size="sm" className="h-8">Speichern</Button>;',
      'export const P = () => <Button size="icon" label="Mehr" className="size-7 text-muted-foreground" />;',
      'export const P = ({ compact }) => <Button className={cn("gap-1", compact ? "h-8 text-xs" : "gap-2")}>Bestellen</Button>;',
      'export const P = () => <Button className="min-h-11 flex-1">Weiter</Button>;',
      'const ROW = "ml-auto h-11 sm:h-9";\nexport const P = () => <Button className={ROW}>Filter</Button>;',
      "export const P = () => <Button className={cn({ 'h-8': true })}>Weiter</Button>;",
      'import { RefreshButton } from "@/components/ui/refresh-button";\nexport const P = () => <RefreshButton label="Neu laden" className="size-11 sm:size-9" />;',
      'const ROW = "h-8" as const;\nexport const P = () => <Button className={ROW}>Weiter</Button>;',
      'const ROW = "h-8" satisfies string;\nexport const P = () => <Button className={ROW}>Weiter</Button>;',
      'export const P = () => <ButtonSkeleton className="max-md:h-13 max-md:w-full">Planen</ButtonSkeleton>;',
      'export const P = () => <Button variant="outline" className="h-auto w-full whitespace-normal">Deine Aufgaben</Button>;',
      "import { BOARD_HORIZON_CLASS } from '@/components/kalender/board/board-parts';\nexport const P = () => <Button className={BOARD_HORIZON_CLASS}>1 Woche</Button>;",
    ]) {
      expect(await reports(source), source).toHaveLength(1);
    }
  });

  test('auto height, widths and other elements pass', async () => {
    for (const source of [
      'export const P = () => <Button size="sm" variant="link" className="h-auto md:h-auto px-0">Mehr</Button>;',
      'export const P = () => <Button className="w-full gap-2 max-md:w-11">Senden</Button>;',
      'export const P = () => <Button size="icon" label="Mehr" className="shrink-0" />;',
      'import { CALENDAR_REFRESH_CLASS } from \'@/components/kalender/calendar-parts\';\nexport const P = () => <Button size="icon" label="Neu laden" className={CALENDAR_REFRESH_CLASS} />;',
      'export const P = () => <div className="h-8 size-4" />;',
    ]) {
      expect(await reports(source), source).toHaveLength(0);
    }
  });
});
