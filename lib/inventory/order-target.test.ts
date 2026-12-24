import { expect, test } from 'bun:test';

import { orderTargetKindWord } from './order-target';

test('a place whose name already says „Lager“ carries no second „Lager“', () => {
  const word = (kind: 'job' | 'project' | 'location', label: string) => orderTargetKindWord({ kind, label });
  expect(word('location', 'Lager Werkstraße')).toBeNull();
  expect(word('location', 'Lagerhalle Nord')).toBeNull();
  expect(word('location', 'Anhänger 3')).toBe('Lager');
  expect(word('location', 'Hauptlager')).toBe('Lager');
  // Only a place is named this way: a job keeps its kind whatever its title says.
  expect(word('job', 'Auftrag ohne Nummer')).toBe('Auftrag');
  expect(word('project', 'PRJ-2026-002 · Lager umbauen')).toBe('Projekt');
});
