import { expect, spyOn, test } from 'bun:test';
import type { FC, PropsWithChildren } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoardToolbar } from '@/components/kalender/board/board-toolbar';
import { ShortcutsHelp } from '@/components/kalender/board/shortcuts-help';
import * as dialog from '@/components/ui/dialog';
import { DEFAULT_CALENDAR_PREFERENCES } from '@/lib/calendar/preferences';
import { canDoOfficeWork } from '@/lib/org/can-do-office-work';
import type { OrgRole } from '@/lib/roles';

function shortcutHelp(role: OrgRole) {
  // Render the actual help inline because a server render has no portal target.
  const shell: { DialogContent: FC<PropsWithChildren> } = dialog;
  const content = spyOn(shell, 'DialogContent').mockImplementation(({ children }) => <>{children}</>);
  try {
    return renderToStaticMarkup(
      <ShortcutsHelp open onOpenChange={() => {}} canEditPlanning={canDoOfficeWork(role)} />,
    );
  } finally {
    content.mockRestore();
  }
}

test('the personal desktop calendar counts hidden visits as an active filter', () => {
  const toolbar = renderToStaticMarkup(
    <BoardToolbar
      board={false}
      phone={false}
      preferences={{ ...DEFAULT_CALENDAR_PREFERENCES, showJobs: false }}
      members={[]}
      teams={[]}
      showWorkingHours={false}
      showActualTime={false}
      onShowWorkingHoursChange={() => {}}
      onChange={() => {}}
      onHelp={() => {}}
    />,
  );
  expect(toolbar).toContain('aria-label="Filter, 1 aktiv"');
});

test('personal calendar help keeps navigation and Escape without advertising planning commands', () => {
  const help = shortcutHelp('employee');
  expect(help).toContain('Tag / Woche / Monat');
  expect(help).toContain('Übersicht oder Dialog schließen');
  expect(help).not.toMatch(/>c<|>z<|Ziehen|Parkplatz|Ablage|kopieren|anlegen/);
  for (const keys of ['t', 'j / k', 'd / w / m', 'Tab, Enter', 'Esc', '?', '+ / -', 'Pfeiltasten, Enter'])
    expect(help).toContain(`>${keys}<`);
});

for (const role of ['admin', 'buero'] as const) {
  test(`${role} calendar help retains creation, undo, parking, copying and override`, () => {
    const help = shortcutHelp(role);
    for (const keys of ['c', 'z', 'Alt + Ziehen', 'Shift + Ziehen']) expect(help).toContain(`>${keys}<`);
    expect(help).toContain('Parkplatz schließen');
    expect(help).toContain('Termin kopieren');
    expect(help).toContain('Ablage trotz Hinweis');
  });
}
